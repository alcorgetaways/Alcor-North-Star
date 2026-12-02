import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchSourceMonth, type SourceCredentials } from "@/lib/kpi-source.server";
import { BACKFILL_CAP, historyPlan, refetchRawData, runQueue } from "@/lib/kpi-sync-plan";
import { fetchCommunicationHistory } from "@/lib/communication-source.server";
import { isStorableMonth } from "@/lib/kpi-sync-plan";

/** Pause before a Localo fetch that follows another one in the same scheduled run: Localo rate-limits. */
export const LOCALO_PAUSE_MS = 20_000;
/** Longer pause after Localo answered with a rate-limit error. */
export const LOCALO_COOLDOWN_MS = 60_000;

export async function runMappedHistory(
  c: SourceCredentials,
  only?: string,
  now = new Date(),
  options: { pause?: (ms: number) => Promise<void> } = {},
) {
  if (process.env["KPI_DAILY_MONTHLY_MATERIALIZATION"] === "true") {
    return { fetched: 0, refetched: 0, failures: 0, skipped: "daily_sync_owns_monthly_collection" };
  }
  let query = supabaseAdmin.from("kpi_source_mappings").select("*").eq("active",true);
  if (only) query=query.eq("id",only);
  const {data:mappings,error}=await query; if(error)throw error;
  let fetched=0, refetched=0, failures=0;
  const pause =
    options.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  type Mapping = NonNullable<typeof mappings>[number];
  type Stored = {
    id: string;
    month: string;
    status: string;
    is_partial: boolean;
    fetched_values: unknown;
    fetched_at: string;
    raw_data: unknown;
  };
  // Monthly sources (Metricool, Localo): load every mapping first, then fetch in the order below.
  const monthly: Array<{
    mapping: Mapping;
    startDate: string;
    byMonth: Map<string, Stored>;
  }> = [];
  for(const mapping of mappings??[]) {
    if (!mapping.confirmed_by) continue;
    // Google and Meta are daily-only sources. Do not send their new mappings
    // through this legacy monthly worker alongside the daily stability collector.
    if (mapping.source === "google_ads" || mapping.source === "meta_ads") continue;
    if (mapping.source === "mailchimp" || mapping.source === "outreachable") {
      try {
        const { data: scopes, error: scopeError } = await supabaseAdmin.from("kpi_source_mappings")
          .select("external_id").eq("source", mapping.source).eq("active", true).not("confirmed_by", "is", null);
        if (scopeError) throw scopeError;
        const rows = await fetchCommunicationHistory(mapping.source, mapping.external_id,
          mapping.source === "mailchimp" ? c.mailchimpKey ?? "" : c.outreachableKey ?? "", now,
          (scopes ?? []).map(({ external_id }) => external_id));
        const { data: stored, error: storedError } = await supabaseAdmin.from("kpi_fetched_values").select("id,month,status,fetched_values,fetched_at,raw_data").eq("mapping_id",mapping.id);
        if (storedError) throw storedError;
        const byMonth = new Map((stored ?? []).map((r) => [r.month,r]));
        for (const row of rows) {
          if (!isStorableMonth(row.month,now)) continue;
          const existing = byMonth.get(row.month);
          // Only repair the old unmatched zero fetches, never reviewed/approved data.
          const raw = existing?.raw_data as Record<string, unknown> | null | undefined;
          const badZeroFetch = existing?.status === "fetched" && mapping.source === "mailchimp" && raw?.['coverage'] !== 'complete_account_campaign_report_listing' && Array.isArray(raw?.['campaigns']) && raw['campaigns'].length === 0 && Object.values(existing.fetched_values as Record<string, unknown>).every((v) => v === 0 || v === null);
          if (existing && !badZeroFetch) continue;
          // The existing provenance guard permits an atomic unreviewed re-fetch only
          // when the original values and fetch timestamp are retained in previous_fetch.
          const rawData = { ...row.raw, ...(existing ? { previous_fetch: { values: existing.fetched_values, fetched_at: existing.fetched_at, earlier: existing.raw_data } } : {}) };
          const { error: saveError } = existing
            ? await supabaseAdmin.from("kpi_fetched_values").update({ fetched_values:row.values,fetched_at:new Date().toISOString(),raw_data:rawData as never,is_partial:false }).eq("id",existing.id).eq("status","fetched")
            : await supabaseAdmin.from("kpi_fetched_values").insert({ mapping_id:mapping.id,client_pipeline_id:mapping.client_pipeline_id,month:row.month,source:mapping.source,fetched_values:row.values,raw_data:rawData as never });
          if (saveError) throw saveError;
          await supabaseAdmin.from("kpi_sync_runs").insert({mapping_id:mapping.id,source:mapping.source,month:row.month,status:"fetched",detail:existing ? "Corrected unmatched fetch; original retained; awaiting head review" : "Available source history; awaiting head review"});
          if (existing) refetched++; else fetched++;
        }
      } catch (e) {
        await supabaseAdmin.from("kpi_sync_runs").insert({mapping_id:mapping.id,source:mapping.source,status:"error",detail:e instanceof Error ? e.message : "Source history unavailable"});
        failures++;
      }
      continue;
    }
    const {data:cp}=await supabaseAdmin.from("client_pipelines").select("start_date").eq("id",mapping.client_pipeline_id).single();
    if(!cp?.start_date) {await supabaseAdmin.from("kpi_sync_runs").insert({mapping_id:mapping.id,source:mapping.source,status:"error",detail:"Missing onboarding date — review required"});failures++;continue;}
    const {data:stored}=await supabaseAdmin.from("kpi_fetched_values").select("id, month, status, is_partial, fetched_values, fetched_at, raw_data").eq("mapping_id",mapping.id);
    monthly.push({
      mapping,
      startDate: cp.start_date,
      byMonth: new Map((stored ?? []).map((r) => [r.month, r as Stored])),
    });
  }

  // One month of one mapping. A failure is recorded in the sync history and reported to the caller.
  const attempt = async (
    entry: (typeof monthly)[number],
    key: string,
  ): Promise<{ ok: true } | { ok: false; detail: string }> => {
    const { mapping, byMonth } = entry;
    const existing = byMonth.get(key);
    try {
      const result = await fetchSourceMonth(mapping.source, mapping.external_id, key, c);
      if (existing) {
        const raw = refetchRawData(
          existing as never,
          (result.raw ?? {}) as Record<string, unknown>,
          key,
          now,
        );
        const { error: upError } = await supabaseAdmin
          .from("kpi_fetched_values")
          .update({
            fetched_values: result.values,
            fetched_at: now.toISOString(),
            raw_data: raw as never,
            is_partial: false,
          })
          .eq("id", existing.id)
          .eq("status", "fetched");
        if (upError) throw upError;
        await supabaseAdmin.from("kpi_sync_runs").insert({
          mapping_id: mapping.id,
          source: mapping.source,
          month: key,
          status: "fetched",
          detail: "Re-fetched after month end — previous values kept",
        });
        refetched++;
      } else {
        const { error: saveError } = await supabaseAdmin.from("kpi_fetched_values").insert({
          mapping_id: mapping.id,
          client_pipeline_id: mapping.client_pipeline_id,
          month: key,
          source: mapping.source,
          fetched_values: result.values,
          raw_data: result.raw as never,
        });
        if (saveError) throw saveError;
        await supabaseAdmin.from("kpi_sync_runs").insert({
          mapping_id: mapping.id,
          source: mapping.source,
          month: key,
          status: "fetched",
          detail: "Awaiting pipeline head review",
        });
        fetched++;
      }
      return { ok: true };
    } catch (e) {
      const detail = e instanceof Error ? e.message : "Source read failed";
      await supabaseAdmin.from("kpi_sync_runs").insert({
        mapping_id: mapping.id,
        source: mapping.source,
        month: key,
        status: "error",
        detail,
      });
      failures++;
      return { ok: false, detail };
    }
  };

  if (only) {
    // The per-mapping button on Data Sync. historyPlan is the single source of its month list
    // (oldest first, at most 12), so the "n/N months" pill there matches what this run does.
    for (const entry of monthly) {
      const months = historyPlan({
        startDate: entry.startDate,
        source: entry.mapping.source,
        now,
        existing: entry.byMonth as never,
      });
      for (const key of months) {
        if (!(await attempt(entry, key)).ok) break;
      }
    }
    return { fetched, refetched, failures };
  }

  // Scheduled run. First the last complete month of every mapping, so one failing or backfilling
  // mapping cannot hold that month back for the others (heads can confirm it only on the 1st to 3rd).
  // Then older months in mapping order, at most BACKFILL_CAP attempts. After a failure the rest of
  // that mapping waits for the next run.
  const byId = new Map(monthly.map((entry) => [entry.mapping.id, entry]));
  const queue = runQueue(
    monthly.map((entry) => ({
      id: entry.mapping.id,
      source: entry.mapping.source,
      startDate: entry.startDate,
      existing: entry.byMonth as never,
    })),
    now,
  );
  const failed = new Set<string>();
  let localoWait = 0;
  const run = async (mappingId: string, month: string) => {
    const entry = byId.get(mappingId);
    if (!entry) return;
    const localo = entry.mapping.source === "localo";
    if (localo && localoWait) await pause(localoWait);
    const result = await attempt(entry, month);
    if (localo)
      localoWait =
        !result.ok && /rate.?limit|\b429\b/i.test(result.detail)
          ? LOCALO_COOLDOWN_MS
          : LOCALO_PAUSE_MS;
    if (!result.ok) failed.add(mappingId);
  };
  for (const { mappingId, month } of queue.current) await run(mappingId, month);
  let older = 0;
  for (const { mappingId, months } of queue.backfill) {
    for (const month of months) {
      if (older >= BACKFILL_CAP) return { fetched, refetched, failures };
      if (failed.has(mappingId)) break;
      older++;
      await run(mappingId, month);
    }
  }
  return { fetched, refetched, failures };
}

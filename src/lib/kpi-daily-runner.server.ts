import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fetchAll } from "@/lib/fetch-all";
import { ratio } from "@/lib/communication-growth";
import type { CommunicationPollCache } from "@/lib/communication-source.server";
import { fetchSourceDay, fetchSourceMonth, type SourceCredentials } from "@/lib/kpi-source.server";

type DailyRow = {
  id: string;
  day: string;
  values: Record<string, number | null>;
  status: "open" | "locked" | "not_settled";
  fetch_count: number;
  same_answer_count: number;
};
type Mapping = {
  id: string;
  source: string;
  external_id: string;
  client_pipeline_id: string;
  start_date: string | null;
  source_config: Record<string, unknown>;
};

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const SLOT_MS = 8 * 60 * 60_000;
const SCHEDULE_OFFSET_MS = 2 * 60 * 60_000;
const SOURCES = ["localo", "metricool", "google_ads", "meta_ads", "mailchimp", "outreachable"] as const;
type Source = (typeof SOURCES)[number];
function credentialChecks(c: SourceCredentials): Record<Source, string[]> {
  const present: Record<string, boolean> = {
    LOCALO_MCP_TOKEN: Boolean(c.localoToken),
    LOCALO_ORG_ID: Boolean(c.localoOrg),
    METRICOOL_API_TOKEN: Boolean(c.metricoolToken),
    METRICOOL_USER_ID: Boolean(c.metricoolUser),
    MAILCHIMP_API_KEY: Boolean(c.mailchimpKey),
    OUTREACHABLE_API_KEY: Boolean(c.outreachableKey),
  };
  const envKeys = (...keys: string[]) => keys.filter((key) => !(present[key] ?? Boolean(process.env[key]?.trim())));
  return {
    localo: envKeys("LOCALO_MCP_TOKEN", "LOCALO_ORG_ID"),
    metricool: envKeys("METRICOOL_API_TOKEN", "METRICOOL_USER_ID"),
    google_ads: envKeys("GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"),
    meta_ads: envKeys("META_ADS_ACCESS_TOKEN"),
    mailchimp: envKeys("MAILCHIMP_API_KEY"),
    outreachable: envKeys("OUTREACHABLE_API_KEY"),
  };
}

function activeMappings() {
  return fetchAll((from, to) => supabaseAdmin
    .from("kpi_source_mappings")
    .select("id,source,external_id,client_pipeline_id,source_config,client_pipelines!inner(start_date,status)")
    .eq("active", true)
    .eq("client_pipelines.status", "active")
    .not("confirmed_by", "is", null)
    .order("id").range(from, to));
}

export async function dailyKpiReadiness(credentials: SourceCredentials, probe = false, now = new Date()) {
  const missing = credentialChecks(credentials);
  const [mappings, dailyTables, slots] = await Promise.all([
    activeMappings(),
    supabaseAdmin.from("kpi_daily_values").select("id").limit(1),
    supabaseAdmin.from("kpi_daily_sync_slots").select("slot").limit(1),
  ]);
  if (dailyTables.error) throw dailyTables.error;
  if (slots.error) throw slots.error;
  return {
    monthlyHandoff: process.env["KPI_DAILY_MONTHLY_MATERIALIZATION"] === "true",
    sources: await Promise.all(SOURCES.map(async (source) => {
      const confirmed = mappings.filter((mapping) => mapping.source === source);
      const entry = { source, missing: missing[source], confirmedMappings: confirmed.length };
      if (!probe || entry.missing.length) return entry;
      const day = addDay(dayAtIST(now), source === "localo" ? -3 : -1);
      const mapping = confirmed.find(({ client_pipelines }) =>
        client_pipelines?.start_date && client_pipelines.start_date <= day,
      );
      if (!mapping) return { ...entry, sample: "no_confirmed_mapping_for_date", day };
      try {
        const config = {
          ...(mapping.source_config as Record<string, unknown> | null),
          ...(source === "mailchimp" || source === "outreachable"
            ? { confirmed_communication_scopes: confirmed.map((item) => item.external_id) }
            : {}),
        };
        const result = await fetchSourceDay(source, mapping.external_id, day, credentials, config);
        return { ...entry, sample: Object.values(result.values).some((v) => typeof v === "number") ? "ok" : "no_known_values", day };
      } catch (error) {
        console.error(`[kpi-daily-probe] ${source}`, error instanceof Error ? error.name : "Unknown error");
        return { ...entry, sample: "provider_read_failed", day };
      }
    })),
  };
}
const dayAtIST = (date: Date) => new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
const addDay = (day: string, amount: number) => new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY_MS).toISOString().slice(0, 10);
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const isSnapshot = (key: string) => /(^|\.)(followers|subscribers)$/.test(key);
const isSource = (source: string): source is Source => SOURCES.some((candidate) => candidate === source);
const MONTHLY_RATES: Record<string, [string, string]> = {
  open_rate: ["unique_opens", "emails_sent"],
  click_rate: ["unique_clicks", "emails_sent"],
  delivery_rate: ["messages_delivered", "messages_sent"],
  read_rate: ["messages_read", "messages_delivered"],
  cost_per_conversion: ["spend", "conversions"],
  cost_per_lead: ["lead_spend", "leads"],
};

function aggregateDaily(rows: DailyRow[]) {
  const keys = new Set(rows.flatMap((row) => Object.keys(row.values ?? {})));
  for (const [key, [numerator, denominator]] of Object.entries(MONTHLY_RATES)) {
    if (keys.has(numerator) && keys.has(denominator)) keys.add(key);
  }
  const result: Record<string, number | null> = {};
  for (const key of keys) {
    const found = rows.map((row) => row.values?.[key]);
    const rateInput = MONTHLY_RATES[key];
    if (rateInput) {
      const [numerator, denominator] = rateInput;
      const n = rows.map((row) => row.values?.[numerator]);
      const d = rows.map((row) => row.values?.[denominator]);
      const denominatorTotal = d.reduce<number>((sum, value) => sum + (typeof value === "number" ? value : 0), 0);
      const numeratorTotal = n.every((value) => typeof value === "number")
        ? n.reduce<number>((sum, value) => sum + Number(value), 0)
        : null;
      result[key] = denominatorTotal > 0 && d.every((value) => typeof value === "number") && numeratorTotal != null
        ? key === "cost_per_conversion" || key === "cost_per_lead"
          ? numeratorTotal / denominatorTotal
          : ratio(numeratorTotal, denominatorTotal)
        : null;
      continue;
    }
    if (isSnapshot(key)) {
      const lastKnown = [...rows].reverse().map((row) => row.values?.[key]).find((value) => value != null);
      result[key] = lastKnown ?? null;
    } else if (found.length && found.every((value) => typeof value === "number" && Number.isFinite(value))) {
      result[key] = found.reduce<number>((sum, value) => sum + Number(value), 0);
    } else {
      result[key] = null;
    }
  }
  return result;
}

async function materializeClosedMonths(mapping: Mapping, allRows: DailyRow[], now: Date, credentials: SourceCredentials) {
  if (!mapping.start_date) return 0;
  let inserted = 0;
  const firstMonth = monthStart(mapping.start_date);
  const currentMonth = monthStart(dayAtIST(now));
  const byDay = new Map(allRows.map((row) => [row.day, row]));
  for (let month = firstMonth; month < currentMonth; month = monthStart(addDay(month, 32))) {
    const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const from = mapping.start_date > month ? mapping.start_date : month;
    const to = monthEnd;
    const requiredDays: string[] = [];
    for (let day = from; day <= to; day = addDay(day, 1)) requiredDays.push(day);
    if (!requiredDays.length) continue;
    const selected = requiredDays.map((day) => byDay.get(day));
    if (selected.some((row) => !row || row.status !== "locked")) continue;
    const rows = selected as DailyRow[];
    const dailyValues = aggregateDaily(rows);
    const rawData: Record<string, unknown> = {
      aggregation: "daily_stability_lock_v1",
      coverage: { from, to, days: rows.length, locked_at: rows.map((row) => row.day) },
    };
    const { data: existing, error: existingError } = await supabaseAdmin.from("kpi_fetched_values")
      .select("id,status,fetched_values,fetched_at,raw_data")
      .eq("mapping_id", mapping.id)
      .eq("month", month)
      .maybeSingle();
    if (existingError) throw existingError;
    let handoffError: { code?: string; message: string } | null = null;
    const previousRaw = existing?.raw_data as Record<string, unknown> | null;
    const previousValues = (existing?.fetched_values ?? {}) as Record<string, number | null>;
    let supplementalValues = previousValues;
    if ((!existing || existing.status === "fetched") &&
      (mapping.source === "localo" || mapping.source === "metricool") &&
      previousRaw?.["aggregation"] !== "daily_stability_lock_v1") {
      try {
        // Capture monthly-only fields such as GBP reviews and social format breakdowns.
        const supplemental = await fetchSourceMonth(mapping.source, mapping.external_id, month, credentials, true);
        supplementalValues = { ...previousValues, ...supplemental.values };
        rawData["monthly_supplement"] = supplemental.raw;
      } catch (error) {
        await supabaseAdmin.from("kpi_sync_runs").insert({
          mapping_id: mapping.id, source: mapping.source, month, status: "error",
          detail: error instanceof Error ? error.message : "Monthly source supplement unavailable",
        });
        continue;
      }
    }
    const fetchedValues = { ...supplementalValues };
    for (const [key, value] of Object.entries(dailyValues)) {
      if (mapping.source === "metricool" && key.endsWith(".content_views")) {
        // Period activity and the lifetime views of content published this month have different scopes.
        const platform = key.split(".")[0];
        fetchedValues[`${platform}.period_content_views`] = value;
        continue;
      }
      if (value != null || !(key in fetchedValues)) fetchedValues[key] = value;
    }
    if (existing) {
      const sameValues = new Set([...Object.keys(previousValues ?? {}), ...Object.keys(fetchedValues)])
        .size === Object.keys(fetchedValues).length
        && Object.entries(fetchedValues).every(([key, value]) => previousValues?.[key] === value);
      const alreadyMaterialized = previousRaw?.["aggregation"] === "daily_stability_lock_v1"
        && sameValues;
      if (alreadyMaterialized) continue;
      if (existing.status === "fetched") {
        const replacementRaw = {
          ...rawData,
          previous_fetch: {
            values: existing.fetched_values,
            fetched_at: existing.fetched_at,
            earlier: existing.raw_data,
          },
        };
        const { error } = await supabaseAdmin.from("kpi_fetched_values").update({
          fetched_values: fetchedValues,
          fetched_at: now.toISOString(),
          raw_data: replacementRaw as never,
          is_partial: false,
        }).eq("id", existing.id).eq("status", "fetched");
        handoffError = error;
      } else {
        handoffError = { code: "reviewed_row", message: "An existing confirmed or approved month was left unchanged; the new daily total needs management reconciliation." };
      }
    } else {
      const { error } = await supabaseAdmin.from("kpi_fetched_values").insert({
        mapping_id: mapping.id,
        client_pipeline_id: mapping.client_pipeline_id,
        month,
        source: mapping.source,
        fetched_values: fetchedValues,
        raw_data: rawData as never,
      });
      handoffError = error;
    }
    if (!handoffError) {
      inserted++;
      await supabaseAdmin.from("kpi_sync_runs").insert({
        mapping_id: mapping.id,
        source: mapping.source,
        month,
        status: "fetched",
        detail: existing
          ? `Daily totals materialized for ${from}–${to}; prior fetched values retained in provenance; awaiting pipeline head review`
          : `Daily totals materialized for ${from}–${to}; awaiting pipeline head review`,
      });
    } else {
      const detail = `Daily total could not replace the existing monthly row: ${handoffError.message}`;
      const { data: priorWarnings } = await supabaseAdmin.from("kpi_sync_runs").select("id")
        .eq("mapping_id", mapping.id).eq("month", month).eq("status", "error").eq("detail", detail).limit(1);
      if (!priorWarnings?.length) {
        await supabaseAdmin.from("kpi_sync_runs").insert({
          mapping_id: mapping.id,
          source: mapping.source,
          month,
          status: "error",
          detail,
        });
      }
    }
  }
  return inserted;
}

/** Called by the private Hostinger cron hook 2–3 times each day (every 8 hours for 3 runs). */
export async function runDailyKpiSync(credentials: SourceCredentials, now = new Date()) {
  const slotOffset = IST_OFFSET_MS - SCHEDULE_OFFSET_MS;
  const slot = new Date(Math.floor((now.getTime() + slotOffset) / SLOT_MS) * SLOT_MS - slotOffset);
  const { error: slotError } = await supabaseAdmin.from("kpi_daily_sync_slots").insert({ slot: slot.toISOString() });
  if (slotError?.code === "23505") return { skipped: "slot_already_started" as const };
  if (slotError) throw slotError;

  const mappings = await activeMappings();
  const missingBySource = credentialChecks(credentials);
  const communicationCache: CommunicationPollCache = new Map();
  const communicationScopes = {
    mailchimp: mappings.filter((mapping) => mapping.source === "mailchimp").map((mapping) => mapping.external_id),
    outreachable: mappings.filter((mapping) => mapping.source === "outreachable").map((mapping) => mapping.external_id),
  };

  const lastCompleteDay = addDay(dayAtIST(now), -1);
  let observations = 0;
  let locked = 0;
  let notSettled = 0;
  let failures = 0;
  let monthlyRows = 0;

  for (const rawMapping of mappings ?? []) {
    const nested = rawMapping.client_pipelines as unknown as { start_date: string | null } | { start_date: string | null }[] | null;
    const cp = Array.isArray(nested) ? nested[0] : nested;
    const mapping: Mapping = {
      id: rawMapping.id,
      source: rawMapping.source,
      external_id: rawMapping.external_id,
      client_pipeline_id: rawMapping.client_pipeline_id,
      start_date: cp?.start_date ?? null,
      source_config: (rawMapping.source_config ?? {}) as Record<string, unknown>,
    };
    if (!mapping.start_date || !isSource(mapping.source)) continue;
    if (mapping.source === "mailchimp" || mapping.source === "outreachable") {
      mapping.source_config["confirmed_communication_scopes"] = communicationScopes[mapping.source];
    }
    const missing = missingBySource[mapping.source];
    const currency = String(mapping.source_config["currency_code"] ?? "");
    const timezone = String(mapping.source_config["time_zone"] ?? "");
    const accountScopeError = (mapping.source === "google_ads" || mapping.source === "meta_ads")
      ? currency !== "INR" ? `Ad account currency is ${currency || "unknown"}; North Star rupee totals require INR`
        : timezone !== "Asia/Kolkata" && timezone !== "Asia/Calcutta" ? `Ad account time zone is ${timezone || "unknown"}; daily reporting requires Asia/Kolkata` : null
      : null;
    if (missing.length || accountScopeError) {
      failures++;
      await supabaseAdmin.from("kpi_sync_runs").insert({
        mapping_id: mapping.id,
        source: mapping.source,
        status: "error",
        detail: missing.length ? `Missing server credentials: ${missing.join(", ")}` : accountScopeError,
      });
      continue;
    }

    // Localo aggregates are delayed by three days. The other integrations begin
    // after the source's calendar day has completed and are rechecked until stable.
    const delayDays = mapping.source === "localo" ? 3 : 1;
    const eligibleLastDay = addDay(lastCompleteDay, -(delayDays - 1));
    const rowsForMapping = () => fetchAll((from, to) => supabaseAdmin
      .from("kpi_daily_values")
      .select("id,day,values,status,fetch_count,same_answer_count")
      .eq("mapping_id", mapping.id)
      .lte("day", eligibleLastDay)
      .order("day").range(from, to));
    const existingRows = await rowsForMapping();
    const byDay = new Map(existingRows.map((row) => [row.day, row]));
    // Work newest-to-oldest in bounded batches. New dates get checked promptly
    // while older dates use the same three-observation rule.
    const jobs: string[] = [];
    for (let day = eligibleLastDay; day >= mapping.start_date && jobs.length < 8; day = addDay(day, -1)) {
      const row = byDay.get(day);
      if (!row || row.status === "open") jobs.push(day);
    }
    for (const day of jobs) {
      try {
        const result = await fetchSourceDay(mapping.source, mapping.external_id, day, credentials, mapping.source_config, communicationCache);
        const { data: outcome, error: saveError } = await supabaseAdmin.rpc("record_kpi_daily_observation", {
          _mapping_id: mapping.id,
          _day: day,
          _values: result.values as never,
          _raw_data: result.raw as never,
          _fetched_at: now.toISOString(),
        });
        if (saveError) throw saveError;
        const state = outcome as { status?: string } | null;
        observations++;
        if (state?.status === "locked") locked++;
        if (state?.status === "not_settled") notSettled++;
      } catch (e) {
        failures++;
        await supabaseAdmin.from("kpi_sync_runs").insert({
          mapping_id: mapping.id,
          source: mapping.source,
          detail: `Daily fetch ${day} failed: ${e instanceof Error ? e.message : "Source unavailable"}`,
          status: "error",
        });
      }
    }

    // Keep existing monthly synchronization and approval behavior intact while the
    // daily collector is being reviewed. The database owner enables materialization
    // only after switching off the old monthly source cron.
    if (process.env["KPI_DAILY_MONTHLY_MATERIALIZATION"] === "true") {
      monthlyRows += await materializeClosedMonths(mapping, await rowsForMapping() as DailyRow[], now, credentials);
    }
  }
  return { mappings: mappings.length, observations, locked, notSettled, monthlyRows, failures };
}

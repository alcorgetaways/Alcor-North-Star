import { ConfirmButton } from "@/components/ConfirmButton";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Check } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { sourceProfiles, syncSourceMonth, syncMappedHistory } from "@/lib/kpi-sync.functions";
import { suggestedMatch } from "@/lib/kpi-review";
import { latestCompleteMonth } from "@/lib/form-rules";
import { historyPlan } from "@/lib/kpi-sync-plan";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/data-sync")({
  head: () => ({
    meta: [
      { title: "Data sync — Alcor North Star" },
      { name: "description", content: "Manage Localo, Metricool, Google Ads, Meta Ads, Mailchimp, and Outreachable source mappings and sync history." },
      { property: "og:title", content: "Data sync — Alcor North Star" },
      { property: "og:description", content: "Manage marketing data source mappings and sync history." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DataSync,
});

type SourceType = "metricool" | "localo" | "google_ads" | "meta_ads" | "mailchimp" | "outreachable";

function getPipelineCode(s: SourceType) {
  switch (s) {
    case "metricool":
      return "social_media";
    case "localo":
      return "gbp";
    case "google_ads":
    case "meta_ads":
      return "performance_marketing";
    case "mailchimp":
      return "email_marketing";
    case "outreachable":
      return "whatsapp";
  }
}

function getSourceLabel(s: string) {
  switch (s) {
    case "metricool":
      return "Metricool";
    case "localo":
      return "Localo";
    case "google_ads":
      return "Google Ads";
    case "meta_ads":
      return "Meta Ads";
    case "mailchimp":
      return "Mailchimp";
    case "outreachable":
      return "Outreachable";
    default:
      return s;
  }
}

function DataSync() {
  const load = useServerFn(sourceProfiles);
  const sync = useServerFn(syncSourceMonth);
  const history = useServerFn(syncMappedHistory);
  const qc = useQueryClient();

  const [source, setSource] = useState<SourceType>("metricool");
  const [profiles, setProfiles] = useState<Array<{ id: string; name: string; config?: Record<string, string | string[]> }>>([]);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [leadCampaigns, setLeadCampaigns] = useState<Record<string, string>>({});
  const [month, setMonth] = useState(() => latestCompleteMonth());
  const maxMonth = latestCompleteMonth();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const pipeCode = getPipelineCode(source);

  const { data: pipes = [] } = useQuery({
    queryKey: ["sync-pipelines", source],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_pipelines")
        .select("id,client_id,clients(hotel_name),pipelines!inner(code)")
        .eq("pipelines.code", pipeCode)
        .eq("status", "active");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: mappings = [] } = useQuery({
    queryKey: ["sync-mappings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("kpi_source_mappings").select("*").eq("active", true);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: runs = [] } = useQuery({
    queryKey: ["sync-runs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("kpi_sync_runs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  async function refresh() {
    setBusy(true);
    try {
      const r = await load({ data: { source } });
      setProfiles(r.profiles);
      setFailure(r.error);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Source unavailable");
    } finally {
      setBusy(false);
    }
  }

  function leadCampaignText(id: string) {
    if (leadCampaigns[id] !== undefined) return leadCampaigns[id];
    const config = mappings.find((mapping) => mapping.source === "meta_ads" && mapping.external_id === id)?.source_config;
    const ids = config && typeof config === "object" && !Array.isArray(config) ? config["lead_campaign_ids"] : null;
    return Array.isArray(ids) ? ids.join(", ") : "";
  }

  async function confirm(p: { id: string; name: string; config?: Record<string, string | string[]> }) {
    const cp =
      choices[p.id] ??
      suggestedMatch(
        p.name,
        pipes.map((v) => ({ id: v.id, name: v.clients?.hotel_name ?? "" }))
      );
    if (!cp) throw new Error("Choose the hotel for this profile first");
    setConfirming(p.id);
    try {
      const ids = source === "meta_ads" ? [...new Set(leadCampaignText(p.id).split(/[,\s]+/).filter(Boolean))].sort() : [];
      if (ids.length > 50 || ids.some((id) => !/^\d+$/.test(id))) {
        throw new Error("Enter up to 50 numeric Meta lead campaign IDs.");
      }
      const config = { ...p.config, ...(source === "meta_ads" ? { lead_campaign_ids: ids } : {}) };
      const { error } = await supabase.rpc("confirm_kpi_mapping", {
        _source: source,
        _external: p.id,
        _name: p.name,
        _cp: cp,
        _source_config: config,
      });
      if (error) throw error;
      toast.success("Mapping confirmed");
      void qc.invalidateQueries({ queryKey: ["sync-mappings"] });
    } finally {
      setConfirming(null);
    }
  }

  const [running, setRunning] = useState<string | null>(null);
  const [histRun, setHistRun] = useState<{ id: string; source: string; startedAt: string; total: number } | null>(null);

  const histProgress = useQuery({
    queryKey: ["sync-progress", histRun?.id, histRun?.startedAt],
    enabled: !!histRun,
    refetchInterval: 2000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("kpi_sync_runs")
        .select("id")
        .eq("mapping_id", histRun?.id ?? "")
        .gte("created_at", histRun?.startedAt ?? "");
      if (error) throw error;
      return (data ?? []).length;
    },
  });

  async function runHistory(m: { id: string; source: string; client_pipeline_id: string }) {
    const now = new Date();
    const { data: cp } = await supabase
      .from("client_pipelines")
      .select("start_date")
      .eq("id", m.client_pipeline_id)
      .single();
    const { data: rows } = await supabase
      .from("kpi_fetched_values")
      .select("month, status, is_partial, raw_data")
      .eq("mapping_id", m.id);
    const byMonth = new Map((rows ?? []).map((r) => [r.month, r]));
    const total = historyPlan({ startDate: cp?.start_date, source: m.source, now, existing: byMonth as never }).length;
    setBusy(true);
    setHistRun({ id: m.id, source: m.source, startedAt: new Date(now.getTime() - 5000).toISOString(), total });
    try {
      const r = await history({ data: { mapping: m.id } });
      toast.success(`${r.fetched} months fetched; ${r.failures} errors`);
      void qc.invalidateQueries({ queryKey: ["sync-runs"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "History fetch failed");
    } finally {
      setBusy(false);
      setHistRun(null);
    }
  }

  async function run(id: string) {
    if (month > maxMonth) {
      toast.error("Only complete months can be fetched");
      return false;
    }
    setRunning(id);
    try {
      const r = await sync({ data: { mapping: id, month: `${month}-01` } });
      if (r.error) throw new Error(r.error);
      toast.success("Monthly values fetched");
      void qc.invalidateQueries({ queryKey: ["sync-runs"] });
      return true;
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data sync"
        actions={
          histRun ? (
            <Badge variant="outline" role="status" aria-live="polite">
              Syncing {getSourceLabel(histRun.source)}… {histRun.source === "mailchimp" || histRun.source === "outreachable" ? `${histProgress.data ?? 0} months stored` : `${Math.min(histProgress.data ?? 0, histRun.total)}/${histRun.total} months`}
            </Badge>
          ) : busy || running ? (
            <Badge variant="outline" role="status" aria-live="polite">
              Syncing {getSourceLabel(source)}…
            </Badge>
          ) : null
        }
      />
      <div className="flex flex-wrap gap-3">
        <Select
          value={source}
          onValueChange={(v) => {
            setSource(v as SourceType);
            setProfiles([]);
            setChoices({});
          }}
        >
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="metricool">Metricool</SelectItem>
            <SelectItem value="localo">Localo</SelectItem>
            <SelectItem value="google_ads">Google Ads</SelectItem>
            <SelectItem value="meta_ads">Meta Ads</SelectItem>
            <SelectItem value="mailchimp">Mailchimp</SelectItem>
            <SelectItem value="outreachable">Outreachable</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={refresh} disabled={busy}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh profiles
        </Button>
        {source !== "google_ads" && source !== "meta_ads" ? <Input
          type="month"
          className="w-44"
          max={maxMonth}
          value={month}
          onChange={(e) => setMonth(e.target.value && e.target.value <= maxMonth ? e.target.value : maxMonth)}
        /> : null}
      </div>
      {source === "meta_ads" ? <p className="text-sm text-muted-foreground">Enter the lead campaign IDs from Ads Manager to show cost per lead using spend and results from the same campaigns. Website contacts are reported separately.</p> : null}
      {source === "google_ads" || source === "meta_ads" ? <p className="text-sm text-muted-foreground">Daily collection starts from the hotel pipeline start date after the private scheduled hook is enabled. Ads accounts must report in INR and Asia/Kolkata so daily dates and rupee totals are accurate.</p> : null}
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      <DataTable
        rows={profiles}
        rowKey={(p) => p.id}
        emptyMessage="No source profiles loaded."
        columns={[
          { key: "name", header: "Source profile", render: (p) => p.name },
          {
            key: "hotel",
            header: "Hotel",
            render: (p) => (
              <Select
                value={
                  choices[p.id] ??
                  suggestedMatch(
                    p.name,
                    pipes.map((v) => ({ id: v.id, name: v.clients?.hotel_name ?? "" }))
                  )
                }
                onValueChange={(v) => setChoices((c) => ({ ...c, [p.id]: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose hotel" />
                </SelectTrigger>
                <SelectContent>
                  {pipes.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.clients?.hotel_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ),
          },
          ...(source === "meta_ads" ? [{
            key: "leadCampaigns",
            header: "Lead campaign IDs",
            render: (p: (typeof profiles)[number]) => <Input
              aria-label={`Lead campaign IDs for ${p.name}`}
              placeholder="Optional · comma-separated"
              value={leadCampaignText(p.id)}
              onChange={(event) => setLeadCampaigns((current) => ({ ...current, [p.id]: event.target.value }))}
            />,
          }] : []),
          {
            key: "confirm",
            header: "Confirmation",
            render: (p) => (
              <ConfirmButton
                doneLabel="Confirmed"
                variant="outline"
                size="sm"
                disabled={
                  confirming === p.id ||
                  !(
                    choices[p.id] ??
                    suggestedMatch(
                      p.name,
                      pipes.map((v) => ({ id: v.id, name: v.clients?.hotel_name ?? "" }))
                    )
                  )
                }
                onConfirm={() => confirm(p)}
              >
                <Check className="mr-2 h-4 w-4" />
                Confirm mapping
              </ConfirmButton>
            ),
          },
        ]}
      />
      <h2 className="text-section-title font-semibold">Confirmed mappings</h2>
      <DataTable
        rows={mappings.filter((m) => m.source === source)}
        rowKey={(m) => m.id}
        columns={[
          { key: "name", header: "Profile", render: (m) => m.external_name },
          {
            key: "time",
            header: "Confirmed",
            render: (m) => new Date(m.confirmed_at).toLocaleDateString("en-IN"),
          },
          {
            key: "fetch",
            header: source === "google_ads" || source === "meta_ads" ? "Daily collection" : "Monthly pull",
            render: (m) => (
              source === "google_ads" || source === "meta_ads" ? (
                <span className="text-sm text-muted-foreground">Starts with the private daily scheduler</span>
              ) :
              <div className="flex flex-wrap gap-2">
                <ConfirmButton
                  variant="outline"
                  size="sm"
                  disabled={!month || running === m.id}
                  doneLabel="Fetched"
                  onConfirm={() => run(m.id)}
                >
                  Fetch month
                </ConfirmButton>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => runHistory(m)}>
                  {m.source === "localo" ? "Fetch last 18 completed months" : m.source === "mailchimp" || m.source === "outreachable" ? "Fetch all available history" : "Fetch from onboarding"}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <h2 className="text-section-title font-semibold">Sync history</h2>
      <DataTable
        rows={runs}
        rowKey={(r) => r.id}
        columns={[
          { key: "source", header: "Source", render: (r) => getSourceLabel(r.source) },
          { key: "month", header: "Month", render: (r) => r.month ?? "—" },
          {
            key: "status",
            header: "Status",
            render: (r) => <StatusBadge status={r.status} label={r.status.replaceAll("_", " ")} />,
          },
          { key: "detail", header: "Details", render: (r) => r.detail ?? "—" },
        ]}
      />
    </div>
  );
}

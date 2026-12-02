import { OwnerInfluencerDashboard } from "@/components/OwnerInfluencerDashboard";
import { OwnerCommunicationGrowth } from "@/components/CommunicationGrowth";
import { OwnerSourceDashboard } from "@/components/OwnerSourceDashboard";
import { GbpKpiSection } from "@/components/GbpKpiSection";
import { includesMonth } from "@/lib/reporting-range";
import { useState } from "react";
import { CompletedPeriodScope, PeriodBar, usePeriod } from "@/components/PerformancePeriodBar";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { monthStart, reportingMonths } from "@/lib/reporting-range";
import { GrowthDetails, OwnerAdsGrowth, OwnerRecordGrowth, otaGrowthFields, type GrowthField, type OwnerAdsSource, type OwnerAdsSourceRow } from "@/components/OwnerGrowthPanels";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Building2, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/PageHeader";
import { fmtDate } from "@/lib/launch";
import { OwnerQuestionsPanel } from "@/components/QuestionsPanel";
import { PKE_KEY_LABELS, PIPELINE_TITLES } from "@/lib/pipeline-kpis";
import type { SocialEntry } from "@/lib/social";
import type { GbpEntry, GbpReport } from "@/lib/gbp";
import { monthKey, monthLabel, previousMonthKey } from "@/lib/kpi";
import { MetricCard } from "@/components/MetricCard";
import { ProgressRing } from "@/components/ProgressRing";
import { CardSkeleton, QueryError } from "@/components/Skeletons";
import { BAND_CLASS, BAND_LABEL, band, useHotelScorecard } from "@/lib/scorecard";
import { downloadHotelScorecardPdf } from "@/lib/hotel-pdf";
import type { GoogleAdsExport } from "@/lib/google-ads-export";
import { useMyHotel } from "@/lib/my-hotel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/my-growth")({
  head: () => ({
    meta: [
      { title: "MY GROWTH — Alcor North Star" },
      {
        name: "description",
        content: "Your hotel's approved monthly growth performance and North Star Score.",
      },
      { property: "og:title", content: "MY GROWTH" },
      { property: "og:description", content: "Your hotel's monthly growth performance." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GrowthRoute,
});

type MyKpis = {
  weekly_ads: Array<{
    week_start: string;
    channel: string;
    ad_spend: number;
    leads: number;
    campaigns_live: number;
    cost_per_lead: number | null;
  }>;
  social: SocialEntry[];
  gbp: GbpEntry[];
  ota: Array<{
    month: string;
    ota_name: string;
    live_channels: number | null;
    ranking: number | null;
    content_score: number | null;
    reputation_score: number | null;
    conversion_rate: number | null;
    bookings: number | null;
    revenue: number | null;
  }>;
  other: Array<{ month: string; pipeline: string; channel: string; metrics: Record<string, number> }>;
};

const websiteSeoSummaries: Record<string, "sum" | "average"> = {
  organic_sessions: "sum",
  booking_engine_conversions: "sum",
  page_speed_mobile: "average",
};

function GrowthRoute() {
  const period = usePeriod();
  return <CompletedPeriodScope p={period}><MyGrowth period={period} /></CompletedPeriodScope>;
}

function MyGrowth({ period }: { period: ReturnType<typeof usePeriod> }) {
  const { profile, loading: authLoading } = useAuth();
  const month = monthKey();
  const { range } = useGrowthRange()!;
  const selectedMonth = reportingMonths(range, previousMonthKey(monthKey())).at(-1);
  const cardMonth = selectedMonth ?? monthStart(range.to);

  const { data: hotel } = useMyHotel(profile?.client_id);
  const [tab, setTab] = useState("");
  const includedPipelinesQ = useQuery({
    queryKey: ["my-growth-included-pipelines", profile?.client_id],
    enabled: Boolean(profile?.client_id),
    refetchInterval: 30_000,
    queryFn: async () => {
      // This owner-safe RPC derives enabled pipelines from the active plan and
      // completed BD-approved add-on requests, without exposing plan details.
      const { data, error } = await supabase.rpc("my_pipeline_status");
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{
        code: string;
        name: string;
        active: boolean;
        pending: boolean;
      }>).filter((pipeline) => pipeline.active);
    },
  });
  const scoreQ = useHotelScorecard(selectedMonth ? profile?.client_id ?? "" : "", cardMonth, true);
  const scorecard = scoreQ.data;
  const { data: prevScore } = useHotelScorecard(selectedMonth ? profile?.client_id ?? "" : "", previousMonthKey(cardMonth), true);

  const { data: launch } = useQuery({
    queryKey: ["my-launch"],
    enabled: Boolean(profile?.client_id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_launch");
      if (error) throw error;
      return (data ?? null) as { status: string; exit_date: string | null } | null;
    },
  });

  // The hotel's approved reports (KPI numbers inside are maintained by the team).
  const reportsQ = useQuery({
    queryKey: ["my-growth", profile?.client_id],
    enabled: Boolean(profile?.client_id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("monthly_reports")
        .select(
          "id, month, highlights, work_items, next_month_action, client_pipelines(weight, pipelines(name, code)), kpi_entries(achievement_pct)",
        )
        .eq("status", "approved")
        .order("month", { ascending: false })
        .limit(24);
      if (error) throw error;
      return data as unknown as Array<{
        id: string;
        month: string;
        highlights: string[];
        work_items: string[];
        next_month_action: string | null;
        client_pipelines: { weight: number; pipelines: { name: string; code: string } | null } | null;
        kpi_entries: Array<{ achievement_pct: number | null }>;
      }>;
    },
  });

  // Everything here comes from the one owner-safe RPC: approved data only, no internal notes.
  const kpisQ = useQuery({
    queryKey: ["my-kpis", profile?.client_id, "full-history"],
    enabled: Boolean(profile?.client_id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_kpis", { _from: "0001-01-01" });
      if (error) throw error;
      return (data ?? null) as MyKpis | null;
    },
  });

  const gbpReportsQ = useQuery({
    queryKey: ["my-growth-gbp-reports", profile?.client_id],
    enabled: Boolean(profile?.client_id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gbp_reports")
        .select("id, kind, title, month, file_path, notes, created_at")
        .eq("client_id", profile?.client_id ?? "")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data as unknown as GbpReport[];
    },
  });

  const reports = reportsQ.data ?? [];
  const kpis = kpisQ.data;




  // Tabs follow pipelines included in the client's current plan, even before
  // the first approved report has been entered.
  const includedPipelines = includedPipelinesQ.data ?? [];
  const pipelineCodes = new Set(includedPipelines.map((pipeline) => pipeline.code));

  const latestMonth = reports[0]?.month ?? month;
  const current = reports.filter(
    (r) => r.month === latestMonth && (!r.client_pipelines?.pipelines?.code || pipelineCodes.has(r.client_pipelines.pipelines.code)),
  );

  const prevCardMonth = previousMonthKey(cardMonth);
  const tabs = [
    ...(pipelineCodes.has("performance_marketing") ? [{ value: "ads", label: "Performance Marketing" }] : []),
    ...(pipelineCodes.has("gbp") ? [{ value: "gbp", label: "Google Profile" }] : []),
    ...(pipelineCodes.has("social_media") ? [{ value: "social", label: "Social Media" }] : []),
    ...(pipelineCodes.has("ota") ? [{ value: "ota", label: "OTA" }] : []),
    ...includedPipelines
      .filter((pipeline) => !["performance_marketing", "gbp", "social_media", "ota"].includes(pipeline.code))
      .map((pipeline) => ({ value: `pipeline:${pipeline.code}`, label: pipeline.name })),
  ];
  const activeTab = tabs.some((t) => t.value === tab) ? tab : (tabs[0]?.value ?? "");
  const communication = activeTab === "pipeline:email_marketing" ? "mailchimp" : activeTab === "pipeline:whatsapp" ? "outreachable" : null;
  const gbpActive = activeTab === "gbp";
  const socialActive = activeTab === "social";
  const approvedAdsQ = useQuery({
    queryKey: ["owner-ads-source", profile?.client_id],
    enabled: activeTab === "ads" && Boolean(profile?.client_id),
    queryFn: async () => {
      const read = async (_source: OwnerAdsSource) => {
        const { data, error } = await supabase.rpc("my_ads_source_growth", { _source });
        if (error?.code === "PGRST202") return [];
        if (error) throw error;
        return (Array.isArray(data) ? data : []) as unknown as OwnerAdsSourceRow[];
      };
      const [google_ads, meta_ads] = await Promise.all([read("google_ads"), read("meta_ads")]);
      return { google_ads, meta_ads };
    },
  });
  const googleAdsExportsQ = useQuery({
    queryKey: ["owner-google-ads-exports", profile?.client_id],
    enabled: activeTab === "ads" && Boolean(profile?.client_id),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_google_ads_exports");
      if (error?.code === "PGRST202") return [];
      if (error) throw error;
      return (data ?? []) as unknown as GoogleAdsExport[];
    },
  });
  const weekly = kpis?.weekly_ads ?? [];
  const ota = kpis?.ota ?? [];
  const other = kpis?.other ?? [];
  const otherByPipeline = new Map<string, MyKpis["other"]>();
  other.forEach((o) => {
    const list = otherByPipeline.get(o.pipeline) ?? [];
    list.push(o);
    otherByPipeline.set(o.pipeline, list);
  });

  const currentPipelineCode =
  activeTab === "ads"
    ? "performance_marketing"
    : activeTab === "gbp"
      ? "gbp"
      : activeTab === "social"
        ? "social_media"
        : activeTab === "ota"
          ? "ota"
          : activeTab.startsWith("pipeline:")
            ? activeTab.slice("pipeline:".length)
            : null;


  if (authLoading) return <CardSkeleton className="h-48" />;
  if (!profile?.client_id) {
    return (
      <div className="space-y-6">
        <PageHeader title="MY GROWTH" description="Your hotel's approved monthly performance." />
        <section className="card-surface flex gap-4 p-6">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold"><Building2 className="h-5 w-5" /></div>
          <div>
            <h2 className="text-section-title font-semibold">Growth reports are waiting for your hotel link</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">This login is not linked to a hotel, so no scorecards or pipeline results can be shown. Once the correct hotel is linked, this page will show approved results only.</p>
            <Link to="/home" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-gold hover:underline">Back to your dashboard <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </section>
      </div>
    );
  }

  const clientId = profile.client_id;
  const fallbackRows = currentPipelineCode ? otherByPipeline.get(currentPipelineCode) ?? [] : [];
  const fallbackFields: GrowthField[] = [...new Set(fallbackRows.flatMap((row) => Object.keys(row.metrics)))].map((id) => ({
    id,
    name: PKE_KEY_LABELS[id] ?? id.replaceAll("_", " "),
    ...(id.endsWith("_rate") || id.endsWith("_pct") || id === "ctr" ? { type: "percentage", aggregation: "average" as const } : {}),
    ...(currentPipelineCode === "website_seo" && websiteSeoSummaries[id] ? { aggregation: websiteSeoSummaries[id] } : {}),
  }));
  return (
    <div className="min-w-0 space-y-5">
      {tabs.length ? <nav aria-label="My Growth sections" className="flex min-w-0 flex-wrap items-center gap-1 rounded-3xl bg-card p-1.5 shadow-sm sm:w-fit">
        {tabs.map(({ value, label }) => <button key={value} type="button" aria-pressed={activeTab === value}
          onClick={() => setTab(value)}
          className={cn("rounded-full px-3 py-2 text-sm leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:px-4",
            activeTab === value ? "bg-teal-900 font-semibold text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
          {label}
        </button>)}
      </nav> : null}

      <PeriodBar p={period} showComparison={false}>
        {hotel?.hotel_name ? <span className="rounded-full bg-card px-4 py-2 text-sm font-semibold">{hotel.hotel_name}</span> : null}
      </PeriodBar>
      {communication ? <OwnerCommunicationGrowth key={communication} source={communication} clientId={clientId} month={cardMonth}
        actions={null} /> : null}

      {gbpActive ? <OwnerSourceDashboard key="localo" source="localo" clientId={clientId} month={cardMonth}
        actions={null}>
        {gbpReportsQ.data?.length ? <GrowthDetails title="Google Business Profile reports">
          <GbpKpiSection ownerHistory={[]} reports={gbpReportsQ.data.filter((report) => !report.month || includesMonth(range, report.month))} />
        </GrowthDetails> : null}
      </OwnerSourceDashboard> : null}

      {socialActive ? <OwnerSourceDashboard key="metricool" source="metricool" clientId={clientId} month={cardMonth}
        actions={null} /> : null}

      {activeTab === "ads" && pipelineCodes.has("performance_marketing") ? <OwnerAdsGrowth key={clientId} clientId={clientId}
        month={cardMonth} actions={null} weeks={weekly} googleExports={googleAdsExportsQ.data} approvedAds={approvedAdsQ.data} /> : null}

      {activeTab === "ota" ? <OwnerRecordGrowth key={clientId + "-ota"} clientId={clientId} code="ota" title="OTA Growth" month={cardMonth}
        actions={null} fields={otaGrowthFields}
        rows={ota.map(({ month, ota_name, ...metrics }) => ({ month, channel: ota_name, metrics }))} /> : null}

      {currentPipelineCode === "influencer" ? <OwnerInfluencerDashboard key={clientId} clientId={clientId} month={cardMonth} actions={null} /> : null}

      {!communication && activeTab.startsWith("pipeline:") && currentPipelineCode && currentPipelineCode !== "influencer" ? (
        <OwnerRecordGrowth key={clientId + currentPipelineCode} clientId={clientId} code={currentPipelineCode}
          title={(includedPipelines.find((row) => row.code === currentPipelineCode)?.name ?? PIPELINE_TITLES[currentPipelineCode] ?? currentPipelineCode) + " Growth"}
          month={cardMonth} actions={null} rows={fallbackRows} fields={fallbackFields} />
      ) : null}

      {launch?.status === "offboarding" && launch.exit_date ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <span className="font-medium">Serving notice</span> · exit on {fmtDate(launch.exit_date)}
        </div>
      ) : null}

      <QueryError error={scoreQ.error} what="your scorecard" />
      <QueryError error={googleAdsExportsQ.error} what="verified Google Ads figures" />
      <QueryError error={approvedAdsQ.error} what="approved Ads source figures" />
      <QueryError error={kpisQ.error} what="your monthly numbers" />
      <QueryError error={reportsQ.error} what="your reports" />
      <QueryError error={includedPipelinesQ.error} what="your included pipelines" />


      {!reportsQ.isLoading && current.length === 0 && !scorecard && !tabs.length ? (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">Your first monthly growth report will appear here once it is approved.</p>
      ) : null}
      {selectedMonth && (scorecard || scoreQ.isLoading) ? <GrowthDetails title="North Star scorecard">

        {scorecard ? <Button variant="outline" size="sm" className="mb-3" onClick={() => downloadHotelScorecardPdf(hotel?.hotel_name ?? "MY GROWTH", scorecard, true)}>
          <Download className="mr-2 h-4 w-4" /> Download PDF
        </Button> : null}
      {scoreQ.isLoading ? (
        <CardSkeleton className="h-40" />
      ) : scorecard ? (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_1fr]">
          <MetricCard
            id={`ns-score-${profile?.client_id}-${scorecard.month}`}
            hero
            label="North Star score"
            value={scorecard.overall == null ? null : Math.round(scorecard.overall)}
            format={(n) => `${n}%`}
            missing="not_approved"
            tone="gold"
            delta={
              scorecard.overall != null && prevScore?.overall != null
                ? { pct: Math.round(scorecard.overall) - Math.round(prevScore.overall), vs: monthLabel(prevCardMonth), suffix: " pts" }
                : undefined
            }
            footer={
              <span className={cn("inline-flex rounded-full border px-2 py-0.5", BAND_CLASS[band(scorecard.overall)])}>
                {BAND_LABEL[band(scorecard.overall)]} · {monthLabel(scorecard.month)}
              </span>
            }
          />
          <div className="card-surface flex flex-wrap items-center gap-x-6 gap-y-4 p-5">
            {scorecard.pipelines.map((p) => (
              <div key={p.code} className="flex min-w-36 items-center gap-3">
                <ProgressRing value={p.score == null ? null : Math.round(p.score)} label={`${p.name} score`} />
                <div className="min-w-0">
                  <p className="truncate text-small font-medium">{p.name}</p>
                  <p className="text-label text-muted-foreground">{p.score == null ? "Not scored yet" : BAND_LABEL[band(p.score)]}</p>
                </div>
              </div>
            ))}
            {!scorecard.pipelines.length ? <p className="text-small text-muted-foreground">Pipeline scores appear once a month is approved.</p> : null}
          </div>
        </section>
      ) : null}

      </GrowthDetails> : null}

      {profile?.client_id && currentPipelineCode ? (
        <OwnerQuestionsPanel
          key={currentPipelineCode}
          clientId={profile.client_id}
          onlyCodes={new Set([currentPipelineCode])}
        />
      ) : null}
    </div>
  );
}

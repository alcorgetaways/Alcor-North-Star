import { MonthlyActivityPlans } from "@/components/MonthlyActivityPlans";
import { downloadCombinedReportPdf } from "@/lib/report-pdf";
import { addApprovedInfluencerReport, type CombinedReport } from "@/lib/combined-report";
import { BlockedTasks } from "@/components/BlockedTasks";
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bell, Building2, CheckCircle2, Clock3, Download, FileText, Loader2, LockKeyhole, Rocket, UserRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/PageHeader";
import { OwnerQuestionsPanel } from "@/components/QuestionsPanel";
import { Button } from "@/components/ui/button";
import { useMyHotel } from "@/lib/my-hotel";
import { BAND_LABEL, useHotelScorecard } from "@/lib/scorecard";
import { monthKey, monthLabel, previousMonthKey } from "@/lib/kpi";
import { CardSkeleton, QueryError } from "@/components/Skeletons";
import { EmptyState } from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [
      { title: "Home — Alcor North Star" },
      { name: "description", content: "Your hotel's launch, growth, reports and questions in one place." },
      { property: "og:title", content: "Home — Alcor North Star" },
      { property: "og:description", content: "Your hotel's launch, growth, reports and questions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OwnerHome,
});

type LaunchSummary = {
  plan: string;
  status: string;
  progress_pct: number | null;
  week?: number;
  total_weeks?: number;
  waiting_on_you: unknown[] | null;
} | null;

type PipelineStatus = { code: string; name: string; active: boolean; pending: boolean };

const ROADMAP_STEPS = ["Access", "Inputs", "Activation", "Go-live QC", "Day-0 baseline"];

function OwnerHome() {
  const { profile, loading: authLoading } = useAuth();
  const clientId = profile?.client_id ?? "";
  const { data: hotel } = useMyHotel(clientId);
  const lastMonth = previousMonthKey(monthKey());
  const { data: scorecard } = useHotelScorecard(clientId, lastMonth);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);

  const { data: team, isLoading: teamLoading } = useQuery({ queryKey: ["my-alcor-team"], queryFn: async () => { const {data,error}=await supabase.rpc("my_alcor_team"); if(error)throw error; return data as unknown as {account_manager:string|null;heads:Array<{pipeline:string;name:string|null}>}; } });
  const { data: prevScore } = useHotelScorecard(clientId, previousMonthKey(lastMonth));
  const { data: notifications = [] } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });
  const { data: launch, isLoading: launchLoading, error: launchError } = useQuery({
    queryKey: ["my-launch"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_launch");
      if (error) throw error;
      return (data ?? null) as unknown as LaunchSummary;
    },
  });

  const { data: pipelineStatuses = [] } = useQuery({
    queryKey: ["my-pipeline-status", clientId],
    enabled: !!clientId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_pipeline_status");
      if (error) throw error;
      return (data ?? []) as unknown as PipelineStatus[];
    },
  });

  const { data: reports = [] } = useQuery({
    queryKey: ["home-approved-reports", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("monthly_reports")
        .select("id, month, client_pipelines(pipelines(code))")
        .eq("status", "approved")
        .order("month", { ascending: false })
        .limit(60);
      if (error) throw error;
      return data as unknown as Array<{ id: string; month: string; client_pipelines: { pipelines: { code: string } | null } | null }>;
    },
  });

  const { data: properties = [] } = useQuery({
    queryKey: ["my-properties", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("id, hotel_name")
        .eq("parent_client_id", clientId)
        .order("hotel_name");
      if (error) throw error;
      return data as Array<{ id: string; hotel_name: string }>;
    },
  });

  const months = Array.from(new Set(reports.map((r) => r.month))).slice(0, 12);

  async function downloadMonth(m: string) {
    setPdfBusy(m);
    try {
      const { data, error } = await supabase.rpc("combined_monthly_report", { _client: clientId, _month: m });
      if (error) throw error;
      const report = data as unknown as CombinedReport;
      downloadCombinedReportPdf(pipelineStatuses.some((item) => item.code === "influencer" && item.active)
        ? await addApprovedInfluencerReport(report) : report);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the PDF");
    } finally {
      setPdfBusy(null);
    }
  }

  if (authLoading && !clientId) return <CardSkeleton className="h-72" />;
  if (!clientId) {
    return <ClientDashboardPreview />;
  }

  const waiting = launch?.waiting_on_you?.length ?? 0;
  const showLaunch = !!launch && !["live", "closed"].includes(launch.status);
  const score = scorecard?.overall;
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || "there";
  const includedPipelines = pipelineStatuses.filter((p) => p.active);
  const otherPipelines = pipelineStatuses.filter((p) => !p.active);
  const unreadNotifications = notifications.filter((n) => !n.read_at).length;
  const launchLabel = launch?.status === "live" ? "Live" : launch?.status === "on_hold" ? "On hold" : launch?.status ? launch.status.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase()) : "Not started";

  return (
    <div className="client-home-theme space-y-6">
      <h1 className="sr-only">Home</h1>
          <section className="relative isolate min-h-[210px] overflow-hidden rounded-2xl border border-gold/30 bg-[#0b1b33] text-white shadow-sm sm:min-h-[230px]">
            <img src="/images/alcor-resort-dashboard-hero.webp" alt="" aria-hidden="true" loading="eager" fetchPriority="high" decoding="async" className="absolute inset-0 -z-20 h-full w-full object-cover" />
            <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#08172b]/95 via-[#0b1b33]/75 to-[#0b1b33]/10" />
            <div className="flex min-h-[210px] flex-col justify-center gap-3 p-5 sm:min-h-[230px] sm:gap-4 sm:p-7">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="border-gold/50 bg-black/15 text-gold">{launch?.plan || "Alcor client"}</Badge>
                <Badge variant="outline" className="border-white/30 bg-black/15 text-white"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400" />{launchLabel}</Badge>
              </div>
              <div className="max-w-2xl">
                <p className="text-sm font-medium tracking-wide text-white/80">Welcome back, {firstName}</p>
                <h2 className="mt-1 font-display text-2xl font-semibold leading-tight sm:text-3xl">{hotel?.hotel_name ?? "Your hotel"}</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="key"><Link to="/my-launch">View My Launch <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                  <Button asChild size="sm" variant="outline" className="border-white/35 bg-black/10 text-white hover:bg-white/10 hover:text-white"><Link to="/my-growth">View MY GROWTH</Link></Button>
                </div>
              </div>
            </div>
          </section>

          <BlockedTasks owner />
          <QueryError error={launchError} what="your launch" />

          <section aria-label="Hotel overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Link to="/my-growth" className="card-surface group flex min-h-36 flex-col justify-between p-4 transition-colors hover:border-gold/50">
              <p className="text-sm text-muted-foreground">Growth report</p>
              <div><p className="text-xl font-semibold text-gold">{score == null ? "Awaiting report" : `${Math.round(score)}%`}</p><p className="mt-1 text-xs text-muted-foreground">{scorecard && score != null ? `${BAND_LABEL[scorecard.band]} · ${monthLabel(lastMonth)}` : `${monthLabel(lastMonth)} appears once approved`}</p></div>
            </Link>
            <Link to="/my-launch" className="card-surface group flex min-h-36 flex-col justify-between p-4 transition-colors hover:border-gold/50">
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Rocket className="h-4 w-4 text-gold" />Launch progress</p>
              <div><p className="text-xl font-semibold">{launchLoading ? "Loading…" : launch?.progress_pct == null ? launchLabel : `${Math.round(launch.progress_pct)}% complete`}</p><p className="mt-1 text-xs text-muted-foreground">{waiting ? `${waiting} item${waiting === 1 ? "" : "s"} waiting on you` : launch?.week ? `Week ${launch.week} of ${launch.total_weeks}` : "View your onboarding"}</p></div>
            </Link>
            <div className="card-surface flex min-h-36 flex-col justify-between p-4">
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Building2 className="h-4 w-4 text-gold" />Services in your plan</p>
              <div><p className="text-xl font-semibold">{includedPipelines.length}</p><p className="mt-1 text-xs text-muted-foreground">{launch?.plan || "Included service roadmaps"}</p></div>
            </div>
            <Link to="/notifications" className="card-surface group flex min-h-36 flex-col justify-between p-4 transition-colors hover:border-gold/50">
              <p className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span className="flex items-center gap-2"><Bell className="h-4 w-4 text-gold" />Notifications</span><ArrowRight className="h-4 w-4" /></p>
              <div><p className="text-xl font-semibold">{unreadNotifications ? `${unreadNotifications} unread` : "All caught up"}</p><p className="mt-1 text-xs text-muted-foreground">{notifications.length ? `${notifications.length} recent updates` : "Updates from your Alcor team"}</p></div>
            </Link>
          </section>

          <section className="card-surface overflow-hidden">
            <div className="border-b border-border/70 px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="font-display text-2xl font-semibold sm:text-3xl">Your service journey</h2><p className="mt-1 text-sm text-muted-foreground">Your hotel’s active services, in one place.</p></div>
                <Badge variant="outline" className="border-gold/40">{includedPipelines.length} included</Badge>
              </div>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              <Link to="/my-launch" className="rounded-xl border border-gold/40 bg-gold/5 p-4 transition-colors hover:bg-gold/10">
                <div className="flex items-center justify-between gap-2"><p className="font-medium">Core onboarding</p><Badge variant="outline">First 15 days</Badge></div>
                <p className="mt-2 text-sm text-muted-foreground">Property details, access, plan inputs and baseline setup.</p>
                <p className="mt-3 text-xs font-medium text-gold">{launch?.progress_pct == null ? "Open launch roadmap" : `${Math.round(launch.progress_pct)}% complete`} <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></p>
              </Link>
              {includedPipelines.map((p) => (
                <div key={p.code} className="rounded-xl border border-border/70 bg-card p-4">
                  <div className="flex items-center justify-between gap-2"><p className="font-medium">{p.name}</p><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /></div>
                  <div className="mt-3 flex flex-wrap gap-x-1.5 gap-y-1" aria-label={`${p.name} roadmap stages`}>
                    {ROADMAP_STEPS.map((step, i) => <span key={step} className="text-[11px] text-muted-foreground">{i > 0 ? "› " : ""}{step}</span>)}
                  </div>
                </div>
              ))}
              {!includedPipelines.length && !pipelineStatuses.length ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Your service roadmaps will appear here once your plan is connected.</p> : null}
            </div>
            {otherPipelines.length ? <details className="border-t border-border/70 px-5 py-4 sm:px-6"><summary className="cursor-pointer text-sm font-medium">Explore other services ({otherPipelines.length})</summary><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{otherPipelines.map((p) => <div key={p.code} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5"><span className="text-sm text-muted-foreground">{p.name}</span><Badge variant={p.pending ? "secondary" : "outline"} className="shrink-0 gap-1"><LockKeyhole className="h-3 w-3" />{p.pending ? "Request pending" : "Not in plan"}</Badge></div>)}</div></details> : null}
          </section>

          <section aria-labelledby="alcor-team-heading" className="relative isolate overflow-hidden rounded-2xl border border-[#d5b35c]/30 bg-[#10263c] p-4 text-white shadow-[0_16px_48px_rgba(11,27,43,0.16)] sm:p-5" style={{ background: "linear-gradient(135deg, #0b1b2b 0%, #10263c 54%, #19344a 100%)" }}>
            <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 -z-10 h-64 w-64 rounded-full bg-[#d5a943]/15 blur-3xl" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/3 -z-10 h-52 w-52 rounded-full bg-sky-300/10 blur-3xl" />
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-[#d5b35c]/35 bg-white/5 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[#f0cc72]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]" /> Your support network
                </div>
                <h2 id="alcor-team-heading" className="font-display text-xl font-semibold tracking-tight sm:text-2xl">Your team at Alcor</h2>
                <p className="mt-1 text-sm text-white/65">The people supporting your hotel’s growth.</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/10 px-2.5 py-1.5 text-right">
                <p className="text-base font-semibold tabular-nums text-white">{teamLoading ? "—" : (team?.heads.length ?? 0) + (team?.account_manager ? 1 : 0)}</p>
                <p className="text-[11px] text-white/55">Alcor contacts</p>
              </div>
            </div>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              <div className="group relative overflow-hidden rounded-xl border border-[#d5b35c]/35 bg-white/[0.05] p-3" style={{ background: "linear-gradient(135deg, rgba(213,179,92,0.18), rgba(255,255,255,0.05))" }}>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#e4c878]/40 bg-[#d5b35c]/15 text-[#f0cc72] shadow-[0_0_24px_rgba(213,179,92,0.12)]">
                    <UserRound className="h-[18px] w-[18px]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#f0cc72]">Account manager</p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-white">{teamLoading ? "Loading…" : team?.account_manager ?? "Not assigned"}</p>
                  </div>
                </div>
              </div>

              {teamLoading ? (
                <div className="flex min-h-16 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm text-white/55">Loading your pipeline contacts…</div>
              ) : team?.heads.length ? team.heads.map((head) => (
                <article key={head.pipeline} className="rounded-xl border border-white/10 bg-white/[0.045] p-3 transition-colors hover:border-[#d5b35c]/35 hover:bg-white/[0.07]">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#071522]/45 text-[#e5c36c]">
                      <UserRound className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-white/55">{head.pipeline}</p>
                      <p className="mt-0.5 truncate text-sm font-semibold text-white">{head.name ?? "Not assigned"}</p>
                    </div>
                  </div>
                </article>
              )) : (
                <div className="flex min-h-16 items-center rounded-xl border border-dashed border-white/15 bg-white/[0.025] px-3 text-sm text-white/55 sm:col-span-1 xl:col-span-2">
                  Your pipeline contacts will appear here when your plan is connected.
                </div>
              )}
            </div>
          </section>

          {properties.length ? (
            <div className="card-surface p-5 text-sm">
              <p className="font-medium">Your properties</p>
              <p className="text-muted-foreground">
                {hotel?.hotel_name} · {properties.map((p) => p.hotel_name).join(" · ")}
              </p>
            </div>
          ) : null}

          <section className="card-surface p-5">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-gold" />
              <h2 className="text-section-title font-semibold">Monthly reports</h2>
            </div>
            {months.length === 0 ? (
              <EmptyState icon={FileText} title="Your reports will appear here" description="We’ll share your monthly reports as soon as they are ready." />
            ) : (
              <ul className="divide-y divide-border/60">
                {months.map((m) => (
                  <li key={m} className="flex items-center justify-between py-2.5 text-sm">
                    <span>{monthLabel(m)}</span>
                    <Button variant="outline" size="sm" disabled={pdfBusy === m} onClick={() => downloadMonth(m)}>
                      {pdfBusy === m ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                      PDF
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <MonthlyActivityPlans clientId={clientId} owner hideTasks />

          <section>
            <h2 className="mb-3 text-section-title font-semibold">Questions for Alcor</h2>
            <OwnerQuestionsPanel clientId={clientId} />
          </section>
    </div>
  );
}

/** A non-data preview is shown until this login is linked to its hotel; it never reads another client's records. */
function ClientDashboardPreview() {
  const milestones = [
    { title: "Day 0 · Start", detail: "Agreement and advance confirmed; your hotel workspace is connected.", icon: CheckCircle2 },
    { title: "Days 1–15 · P0 Core onboarding", detail: "Confirm hotel details, access, plan inputs and the starting baseline.", icon: Clock3 },
    { title: "Then · Your assigned pipelines", detail: "Each service follows its own roadmap: access, inputs, activation, go-live QC and baseline.", icon: Rocket },
    { title: "Monthly · MY GROWTH", detail: "Approved scorecards and reports appear here when the team shares them.", icon: FileText },
  ];

  return (
    <div className="client-home-theme space-y-6">
      <PageHeader title="Your hotel dashboard" description="Launch progress, your service roadmaps and approved growth reports." />

      <section className="relative overflow-hidden rounded-2xl border border-gold/30 bg-gradient-to-br from-[#102747] via-[#0b1b33] to-[#0b172b] p-6 text-white shadow-sm sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-1 top-2 h-44 w-44 rounded-full border border-gold/20" />
        <div className="relative max-w-3xl">
          <Badge variant="outline" className="border-gold/50 bg-white/5 text-gold">Client dashboard preview</Badge>
          <h2 className="mt-4 text-2xl font-semibold sm:text-3xl">Everything for your hotel, in one place.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-white/70">This login is not linked to a hotel yet, so live launch, pipeline and payment data cannot load. The preview below shows the client workspace structure; it contains no other client’s information.</p>
          <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/80">
            <LockKeyhole className="h-4 w-4 text-gold" /> Ask your Alcor admin to link this login to the correct hotel in Team.
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[ 
          { label: "Core onboarding", value: "P0 · first 15 days", note: "One-time hotel setup", icon: Clock3 },
          { label: "Service roadmaps", value: "Plan-specific", note: "Only assigned services appear", icon: Rocket },
          { label: "Monthly growth", value: "After approval", note: "Scorecards and reports", icon: FileText },
        ].map(({ label, value, note, icon: Icon }) => (
          <div key={label} className="card-surface flex gap-4 p-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold"><Icon className="h-5 w-5" /></div>
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 font-semibold">{value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{note}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="card-surface p-5 sm:p-6">
        <div className="mb-5">
          <h2 className="text-section-title font-semibold">Your client journey</h2>
          <p className="mt-1 text-sm text-muted-foreground">The client view follows the North Star launch sequence.</p>
        </div>
        <ol className="grid gap-3 md:grid-cols-2">
          {milestones.map(({ title, detail, icon: Icon }, index) => (
            <li key={title} className="flex gap-3 rounded-lg border border-border/70 p-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/10 text-gold"><Icon className="h-4 w-4" /></div>
              <div>
                <p className="text-sm font-medium">{index + 1}. {title}</p>
                <p className="mt-1 text-sm leading-5 text-muted-foreground">{detail}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 px-4 py-3">
          <p className="text-sm text-muted-foreground">After your hotel is linked, these cards will show your actual launch tasks, included pipelines, approvals and reports.</p>
          <Link to="/notifications" className="inline-flex items-center gap-1 text-sm font-medium text-gold hover:underline">View notifications <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>
    </div>
  );
}

import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Handshake,
  Target,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/DataTable";
import { InfluencerVisitProgressChart } from "@/components/InfluencerVisitProgressChart";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { fmtDate } from "@/lib/launch";
import { int } from "@/lib/format";
import { monthLabel } from "@/lib/kpi";
import {
  influencerPayloadSchema,
  interactionRate,
  reportTotals,
  type InfluencerReport,
} from "@/lib/influencer-report";

export function InfluencerReportView({
  report,
  onDownload,
}: {
  report: InfluencerReport;
  onDownload?: () => void;
}) {
  const p = influencerPayloadSchema.parse(report.payload);
  const totals = reportTotals(p, report.month);
  const reels = p.creators.flatMap((c) =>
    c.reels.map((r, i) => ({ ...r, creator: c.name, key: `${c.name}-${i}` })),
  );
  async function openPdf() {
    if (!report.attachment_path) return;
    const { data, error } = await supabase.storage
      .from("client-files")
      .createSignedUrl(report.attachment_path, 300);
    if (error) toast.error(error.message);
    else if (data) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }
  const outreachInProgress = p.creators.filter(
    (creator) => creator.outreach_status === "contacted" || creator.outreach_status === "in_discussion",
  ).length;
  const confirmedCreators = p.creators.filter((creator) => creator.outreach_status === "confirmed").length;
  const outreachAwaiting = p.creators.filter((creator) => creator.outreach_status === "awaiting_update").length;
  const approvedAgreements = p.creators.filter((creator) => creator.agreement_status === "approved").length;
  const pendingAgreements = p.creators.filter(
    (creator) => creator.agreement_status === "terms_shared" || creator.agreement_status === "awaiting_hotel_approval",
  ).length;
  const agreementsAwaiting = p.creators.filter((creator) => creator.agreement_status === "awaiting_update").length;
  const kpis = [
    {
      label: "Programme visit goal",
      value: p.visit_target == null ? "Awaiting" : int(p.visit_target),
      icon: Target,
      note: p.visit_target == null ? "Not set in this report" : "Approved programme target",
    },
    {
      label: "Visits completed",
      value: p.visit_target == null ? `${int(totals.visits)} / Awaiting` : `${int(totals.visits)} / ${int(p.visit_target)}`,
      icon: CheckCircle2,
      note:
        report.kind === "monthly"
          ? `${totals.monthVisits} visits completed in ${monthLabel(report.month)}`
          : "Completed visits at the report date",
    },
    {
      label: "Creator outreach",
      value: p.creators.length ? int(p.creators.length) : "Awaiting",
      icon: Users,
      note: p.creators.length === 0
        ? "Awaiting creator details"
        : `${outreachInProgress} in contact · ${confirmedCreators} confirmed${outreachAwaiting ? ` · ${outreachAwaiting} status updates awaiting` : ""} · ${int(totals.followers)} combined followers`,
    },
    {
      label: "Creator agreements",
      value: approvedAgreements ? `${int(approvedAgreements)} approved` : "Awaiting",
      icon: Handshake,
      note: p.creators.length === 0
        ? "Awaiting creator details"
        : `${pendingAgreements} with terms or hotel review pending${agreementsAwaiting ? ` · ${agreementsAwaiting} status updates awaiting` : ""}`,
    },
    {
      label: "Content performance",
      value: totals.views == null ? "Awaiting" : int(totals.views),
      icon: Eye,
      note: `${totals.tracked} reels measured · ${totals.likes == null ? "Awaiting likes" : `${int(totals.likes)} likes`} · ${totals.comments == null ? "Awaiting comments" : `${int(totals.comments)} comments`}`,
    },
  ];
  const setupSteps = [
    ["Set the brief", p.setup_steps.campaign_brief],
    ["Build shortlist", p.setup_steps.creator_shortlist],
    ["Contact creators", p.setup_steps.creator_outreach],
    ["Share for review", p.setup_steps.hotel_review],
  ] as const;
  const setupStatusLabel: Record<string, string> = {
    awaiting_update: "Awaiting update",
    not_started: "Not started",
    in_progress: "In progress",
    complete: "Complete",
    awaiting_hotel: "Awaiting hotel",
  };
  const outreachStatusLabel: Record<string, string> = {
    awaiting_update: "Awaiting update",
    shortlisted: "Shortlisted",
    contacted: "Contacted",
    in_discussion: "In discussion",
    confirmed: "Confirmed",
    not_proceeding: "Not proceeding",
  };
  const agreementStatusLabel: Record<string, string> = {
    awaiting_update: "Awaiting update",
    not_started: "Not started",
    terms_shared: "Terms shared",
    awaiting_hotel_approval: "Awaiting hotel approval",
    approved: "Approved",
    declined: "Declined",
  };

  return (
    <div className="min-w-0 space-y-7" data-testid="influencer-report">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
            Influencer collaboration report
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {report.kind === "snapshot" ? "Programme snapshot" : monthLabel(report.month)}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            As of {fmtDate(report.as_of)} · {p.programme_status}
          </p>
        </div>
        {onDownload || report.attachment_path ? (
          <Button
            variant="outline"
            className="rounded-full shadow-sm"
            onClick={onDownload ?? openPdf}
          >
            <Download className="mr-2 h-4 w-4" />
            Report PDF
          </Button>
        ) : null}
      </header>
      <section className="space-y-3">
        <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
          Main KPIs · programme to date
        </h3>
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {kpis.map(({ label, value, icon: Icon, note }) => (
            <article
              key={label}
              className="flex min-w-0 items-start gap-3 rounded-2xl border-l-4 border-teal-700 bg-card px-3 py-4 shadow-md sm:px-4"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800 sm:size-10">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium leading-tight">{label}</p>
                <p className="mt-1 break-words font-display text-2xl font-medium leading-none tabular-nums text-primary sm:text-3xl">
                  {value}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">{note}</p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.9fr)]">
        <InfluencerVisitProgressChart
          creators={p.creators}
          month={report.month}
          asOf={report.as_of}
          goal={p.visit_target}
        />
        <section className="card-surface min-w-0 space-y-3 p-4 sm:p-5">
          <div>
            <h3 className="font-display text-xl font-medium text-primary">Creator outreach SOP</h3>
            <p className="mt-1 text-sm text-muted-foreground">The steps and updates Nisha entered for this report</p>
          </div>
          {setupSteps.map(([title, step], index) => (
            <article key={title} className="min-w-0 space-y-2 rounded-xl bg-muted/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Step 0{index + 1} · {title}</h4>
                <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900">
                  {setupStatusLabel[step.status] ?? "Awaiting"}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                {step.detail || "Awaiting update"}
              </p>
            </article>
          ))}
        </section>
      </div>
      <section className="space-y-3">
        <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
          Programme overview
        </h3>
        <dl className="divide-y divide-border rounded-2xl bg-card px-4 py-1 text-sm shadow-sm">
          {[
            ["Collaboration model", p.collaboration_model],
            ["Programme status", p.programme_status],
            ["Visit target", p.visit_target == null ? "Not specified" : int(p.visit_target)],
            ["Combined follower base", totals.followers == null ? "Awaiting" : `${int(totals.followers)} · not unique reach`],
            ["Standard deliverables", p.standard_deliverables],
            ["Posting schedule", p.posting_schedule],
          ].map(([label, value]) => (
            <div key={label} className="grid gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="font-medium text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-wrap break-words">{value || "Not specified"}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="min-w-0 space-y-3">
        <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
          Creator summary
        </h3>
        <DataTable
          rows={p.creators}
          rowKey={(_, i) => String(i)}
          columns={[
            {
              key: "creator",
              header: "Influencer",
              render: (c) => (
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">{c.handle}</p>
                </div>
              ),
            },
            {
              key: "dates",
              header: "Stay dates",
              render: (c) =>
                `${c.stay_start ? fmtDate(c.stay_start) : "—"} – ${c.stay_end ? fmtDate(c.stay_end) : "—"}`,
            },
            { key: "city", header: "City", render: (c) => c.city || "—" },
            { key: "followers", header: "Followers", render: (c) => int(c.followers) },
            { key: "niche", header: "Niche", render: (c) => c.niche || "—" },
            { key: "outreach", header: "Creator outreach", render: (c) => outreachStatusLabel[c.outreach_status] ?? "Awaiting" },
            { key: "agreement", header: "Creator agreements", render: (c) => agreementStatusLabel[c.agreement_status] ?? "Awaiting" },
            {
              key: "done",
              header: "Milestones",
              render: (c) => `${c.milestones_done ?? "—"} / ${c.milestones_total ?? "—"}`,
            },
          ]}
        />
      </section>
      <section className="min-w-0 space-y-3">
        <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
          Reel performance
        </h3>
        {reels.length ? (
          <DataTable
            rows={reels}
            rowKey={(r) => r.key}
            columns={[
              { key: "creator", header: "Influencer", render: (r) => r.creator },
              {
                key: "content",
                header: "Content",
                render: (r) =>
                  r.url ? (
                    <a
                      className="inline-flex items-center gap-1 text-sm text-teal-800 underline"
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {r.label || "Reel"}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    r.label || "Tracked reel"
                  ),
              },
              {
                key: "views",
                header: "Views",
                render: (r) => (r.views == null ? "Awaiting" : int(r.views)),
              },
              {
                key: "likes",
                header: "Likes",
                render: (r) => (r.likes == null ? "Awaiting" : int(r.likes)),
              },
              {
                key: "comments",
                header: "Comments",
                render: (r) => (r.comments == null ? "Awaiting" : int(r.comments)),
              },
              {
                key: "rate",
                header: "Interaction rate",
                render: (r) => {
                  const rate = interactionRate([r]);
                  return rate == null ? "—" : `${rate.toFixed(2)}%`;
                },
              },
            ]}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Reel performance is awaiting measurement.</p>
        )}
        {p.creators
          .filter((c) => !c.reels.some((r) => r.views != null))
          .map((c, i) => (
            <p key={i} className="text-sm text-muted-foreground">
              {c.name} · performance awaiting
            </p>
          ))}
        <p className="text-sm text-muted-foreground">
          Weighted interaction rate:{" "}
          {totals.rate == null ? "Not tracked" : `${totals.rate.toFixed(2)}%`} · (likes + comments)
          ÷ views for fully measured reels.
        </p>
      </section>
      <section className="space-y-3">
        <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
          Deliverable status
        </h3>
        <div className="divide-y divide-border">
          {p.creators.map((c, i) => (
            <div key={i} className="grid gap-3 py-4 sm:grid-cols-[180px_1fr]">
              <div>
                <p className="text-sm font-medium">{c.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {c.milestones_done ?? "—"} of {c.milestones_total ?? "—"} milestones
                </p>
                {c.milestones_done != null &&
                c.milestones_total != null &&
                c.milestones_total > 0 ? (
                  <progress
                    aria-label={`${c.name} milestones`}
                    value={c.milestones_done}
                    max={c.milestones_total}
                    className="mt-2 h-2 w-full accent-teal-700"
                  />
                ) : null}
              </div>
              <div>
                <p className="label-caps">Outstanding</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                  {c.outstanding || "None recorded"}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
      {[
        ["Month 1 checklist", p.highlights],
        ["What happens next", p.next_steps],
      ].map(([heading, content]) => (
        <section key={heading} className="space-y-3">
          <h3 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">{heading}</h3>
          <div className="space-y-2">
            {content ? (
              content
                .split("\n")
                .filter(Boolean)
                .map((line, i) => (
                  <p key={i} className="break-words text-sm leading-relaxed">
                    {line}
                  </p>
                ))
            ) : (
              <p className="text-sm text-muted-foreground">Not recorded</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

import { supabase } from "@/integrations/supabase/client";
import {
  influencerPayloadSchema,
  reportTotals,
  type InfluencerReport,
  type InfluencerWorkspace,
} from "./influencer-report";
import { int } from "./format";
import type { MainKpi } from "./main-kpis";
export type CombinedKpi = {
  id: string;
  name: string;
  target: number | null;
  actual: number | null;
  text_value: string | null;
  achievement: number | null;
  baseline: number | null;
  baseline_month: string | null;
};
export type CombinedReport = {
  influencer_report?: InfluencerReport;
  client_id: string;
  hotel_name: string;
  month: string;
  scorecard: { overall: number | null };
  sections: Array<{
    id: string;
    pipeline_id: string;
    pipeline: string;
    code: string;
    main_kpis?: MainKpi[];
    highlights: string[];
    work_items: string[];
    next_month_action: string | null;
    kpis: CombinedKpi[];
    source_values: Array<{
      source: string;
      values: Record<string, number | null>;
      fetched_at: string;
    }>;
  }>;
};
export async function addApprovedInfluencerReport(report: CombinedReport) {
  const { data, error } = await supabase.rpc("influencer_report_workspace", {
    _client: report.client_id,
  });
  if (error) throw error;
  const workspace = data as InfluencerWorkspace | null;
  const approved =
    workspace?.reports.filter((row) => row.month === report.month && row.status === "approved") ??
    [];
  const influencer = approved.find((row) => row.kind === "monthly") ?? approved[0];
  return influencer ? { ...report, influencer_report: influencer } : report;
}

export function combinedInfluencerRows(report: InfluencerReport): string[][] {
  const payload = influencerPayloadSchema.parse(report.payload);
  const values = reportTotals(payload, report.month);
  const outreachInProgress = payload.creators.filter(
    (creator) => creator.outreach_status === "contacted" || creator.outreach_status === "in_discussion",
  ).length;
  const confirmed = payload.creators.filter((creator) => creator.outreach_status === "confirmed").length;
  const approvedAgreements = payload.creators.filter((creator) => creator.agreement_status === "approved").length;
  return [
    ["Snapshot date", report.as_of],
    ["Programme visit goal", int(payload.visit_target)],
    ["Visits completed / target", int(values.visits) + " / " + int(payload.visit_target)],
    ["Creator outreach", `${int(payload.creators.length)} creators · ${int(outreachInProgress)} in contact · ${int(confirmed)} confirmed`],
    ["Creator agreements", approvedAgreements ? `${int(approvedAgreements)} approved` : "Awaiting"],
    ["Reported follower base (not unique reach)", int(values.followers)],
    ["Tracked reels", int(values.tracked)],
    ["Reel views (snapshot)", int(values.views)],
    ["Likes (snapshot)", int(values.likes)],
    ["Comments (snapshot)", int(values.comments)],
    [
      "Weighted interaction rate",
      values.rate == null ? "Not tracked" : values.rate.toFixed(2) + "%",
    ],
    ["SOP · Set the brief", payload.setup_steps.campaign_brief.status],
    ["SOP · Build shortlist", payload.setup_steps.creator_shortlist.status],
    ["SOP · Contact creators", payload.setup_steps.creator_outreach.status],
    ["SOP · Share for review", payload.setup_steps.hotel_review.status],
    ["Month checklist", payload.highlights || "Awaiting update"],
    ["What happens next", payload.next_steps || "Awaiting update"],
  ];
}

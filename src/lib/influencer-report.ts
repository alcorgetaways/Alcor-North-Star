import { z } from "zod";

const count = z.number().finite().int().nonnegative().nullable();
const text = z.string().max(10000);
const date = z.string().refine((s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s), "Use a date");
export const creatorOutreachStatusSchema = z.enum([
  "awaiting_update",
  "shortlisted",
  "contacted",
  "in_discussion",
  "confirmed",
  "not_proceeding",
]);
export const creatorAgreementStatusSchema = z.enum([
  "awaiting_update",
  "not_started",
  "terms_shared",
  "awaiting_hotel_approval",
  "approved",
  "declined",
]);
const setupStepSchema = z.object({
  status: z.enum(["awaiting_update", "not_started", "in_progress", "complete", "awaiting_hotel"]),
  detail: text,
}).strict();
export const influencerSetupStepsSchema = z.object({
  campaign_brief: setupStepSchema,
  creator_shortlist: setupStepSchema,
  creator_outreach: setupStepSchema,
  hotel_review: setupStepSchema,
}).strict();
export type InfluencerSetupSteps = z.infer<typeof influencerSetupStepsSchema>;

export function blankSetupSteps(
  status: InfluencerSetupSteps["campaign_brief"]["status"] = "not_started",
): InfluencerSetupSteps {
  return {
    campaign_brief: { status, detail: "" },
    creator_shortlist: { status, detail: "" },
    creator_outreach: { status, detail: "" },
    hotel_review: { status, detail: "" },
  };
}
export const reelSchema = z
  .object({
    label: z.string().max(2000),
    url: z
      .string()
      .max(2000)
      .refine((s) => !s || /^https:\/\//.test(s), "Use a secure link"),
    views: count,
    likes: count,
    comments: count,
  })
  .strict();
export const creatorSchema = z
  .object({
    name: text,
    handle: text,
    city: text,
    followers: count,
    niche: text,
    stay_start: date,
    stay_end: date,
    outreach_status: creatorOutreachStatusSchema.default("awaiting_update"),
    agreement_status: creatorAgreementStatusSchema.default("awaiting_update"),
    visit_completed: z.boolean(),
    milestones_done: count,
    milestones_total: count,
    outstanding: text,
    reels: z.array(reelSchema).max(100),
  })
  .strict()
  .refine(
    (c) => !c.stay_start || !c.stay_end || c.stay_end >= c.stay_start,
    "Check-out must follow check-in",
  )
  .refine(
    (c) =>
      c.milestones_done == null ||
      c.milestones_total == null ||
      c.milestones_done <= c.milestones_total,
    "Completed milestones exceed target",
  );
export const influencerPayloadSchema = z
  .object({
    collaboration_model: text,
    programme_status: z.enum(["Active", "Completed", "On hold"]),
    visit_target: count,
    standard_deliverables: text,
    posting_schedule: text,
    setup_steps: influencerSetupStepsSchema.default(blankSetupSteps("awaiting_update")),
    creators: z.array(creatorSchema).max(100),
    highlights: text,
    next_steps: text,
  })
  .strict();
export type InfluencerPayload = z.infer<typeof influencerPayloadSchema>;
export type InfluencerCreator = z.infer<typeof creatorSchema>;
export type InfluencerReel = z.infer<typeof reelSchema>;
export type InfluencerReport = {
  id: string;
  month: string;
  as_of: string;
  kind: "monthly" | "snapshot";
  status: "draft" | "submitted" | "review" | "approved";
  payload: InfluencerPayload;
  attachment_path: string | null;
};
export type InfluencerWorkspace = {
  pipeline_id: string;
  client_id: string;
  can_edit: boolean;
  can_approve: boolean;
  reports: InfluencerReport[];
};
export function blankPayload(): InfluencerPayload {
  return {
    collaboration_model: "",
    programme_status: "Active",
    visit_target: null,
    standard_deliverables: "",
    posting_schedule: "",
    setup_steps: blankSetupSteps(),
    creators: [],
    highlights: "",
    next_steps: "",
  };
}
export function blankCreator(): InfluencerCreator {
  return {
    name: "",
    handle: "",
    city: "",
    followers: null,
    niche: "",
    stay_start: "",
    stay_end: "",
    outreach_status: "awaiting_update",
    agreement_status: "awaiting_update",
    visit_completed: false,
    milestones_done: null,
    milestones_total: null,
    outstanding: "",
    reels: [],
  };
}
export function blankReel(): InfluencerReel {
  return { label: "", url: "", views: null, likes: null, comments: null };
}
export function totalKnown(values: Array<number | null>): number | null {
  const known = values.filter((v): v is number => v != null);
  return known.length ? known.reduce((sum, v) => sum + v, 0) : null;
}
export function interactionRate(reels: InfluencerReel[]): number | null {
  // A reel contributes to the rate only when both numerator and denominator are measured.
  const complete = reels.filter((r) => r.views != null && r.likes != null && r.comments != null);
  const views = totalKnown(complete.map((r) => r.views));
  if (!views) return null;
  return (complete.reduce((sum, r) => sum + (r.likes ?? 0) + (r.comments ?? 0), 0) / views) * 100;
}
export function reportTotals(payload: InfluencerPayload, month: string) {
  const reels = payload.creators.flatMap((c) => c.reels);
  return {
    visits: payload.creators.filter((c) => c.visit_completed).length,
    monthVisits: payload.creators.filter(
      (c) => c.visit_completed && c.stay_end.startsWith(month.slice(0, 7)),
    ).length,
    followers: totalKnown(payload.creators.map((c) => c.followers)),
    followerCoverage: payload.creators.filter((c) => c.followers != null).length,
    views: totalKnown(reels.map((r) => r.views)),
    likes: totalKnown(reels.map((r) => r.likes)),
    comments: totalKnown(reels.map((r) => r.comments)),
    tracked: reels.filter((r) => r.views != null).length,
    rate: interactionRate(reels),
  };
}
export function previousReportingMonth(today: string): string {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 10);
}
export function lastDayOfMonth(month: string): string {
  const d = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}
export function canSubmitMonth(month: string, today: string): boolean {
  return month.slice(0, 7) < today.slice(0, 7);
}
export function copyReportPayload(payload: InfluencerPayload): InfluencerPayload {
  // Keep programme-to-date measurements with their snapshot date, never label them as monthly flows.
  return influencerPayloadSchema.parse(structuredClone(payload));
}
export function reportPayloadChanged(current: InfluencerPayload, saved: unknown): boolean {
  // The database returns the saved jsonb with its keys in a different order, so compare parsed values, never the raw text.
  const canonical = (value: unknown) => {
    const parsed = influencerPayloadSchema.safeParse(value);
    return parsed.success ? JSON.stringify(parsed.data) : null;
  };
  const draft = canonical(current);
  return draft === null || draft !== canonical(saved);
}

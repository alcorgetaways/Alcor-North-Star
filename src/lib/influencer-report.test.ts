import { describe, expect, it } from "vitest";
import {
  blankCreator,
  blankPayload,
  canSubmitMonth,
  interactionRate,
  previousReportingMonth,
  reportPayloadChanged,
  reportTotals,
  influencerPayloadSchema,
} from "./influencer-report";

describe("influencer reports", () => {
  it("uses the previous month for reports prepared on the 1st", () => {
    expect(previousReportingMonth("2026-12-01")).toBe("2026-11-01");
    expect(previousReportingMonth("2026-01-01")).toBe("2025-12-01");
  });
  it("does not allow November submission until December", () => {
    expect(canSubmitMonth("2026-11-01", "2026-11-28")).toBe(false);
    expect(canSubmitMonth("2026-11-01", "2026-12-01")).toBe(true);
  });
  it("reconciles Yadus's exact tracked totals and weighted rate", () => {
    const payload = blankPayload();
    payload.visit_target = 5;
    payload.creators = [
      {
        ...blankCreator(),
        followers: 123000,
        visit_completed: true,
        stay_end: "2026-04-16",
        reels: [{ label: "", url: "", views: 150000, likes: 4436, comments: 11 }],
      },
      {
        ...blankCreator(),
        followers: 104000,
        visit_completed: true,
        stay_end: "2026-05-15",
        reels: [{ label: "", url: "", views: 85000, likes: 1228, comments: 43 }],
      },
      {
        ...blankCreator(),
        followers: 103000,
        visit_completed: true,
        stay_end: "2026-06-10",
        reels: [{ label: "", url: "", views: 14700, likes: 767, comments: 35 }],
      },
      {
        ...blankCreator(),
        followers: 66900,
        visit_completed: true,
        stay_end: "2026-10-31",
        reels: [],
      },
    ];
    expect(reportTotals(payload, "2026-11-01")).toMatchObject({
      visits: 4,
      monthVisits: 0,
      followers: 396900,
      views: 249700,
      likes: 6431,
      comments: 89,
      tracked: 3,
    });
    expect(interactionRate(payload.creators.flatMap((c) => c.reels))).toBeCloseTo(2.6111, 3);
  });
  it("does not treat untracked data as zero or include partial rates", () => {
    expect(reportTotals(blankPayload(), "2026-11-01").views).toBeNull();
    expect(
      interactionRate([{ label: "", url: "", views: 1000, likes: null, comments: 10 }]),
    ).toBeNull();
    expect(interactionRate([{ label: "", url: "", views: 0, likes: 0, comments: 0 }])).toBeNull();
  });
  it("rejects negative counts and impossible milestone totals", () => {
    expect(influencerPayloadSchema.safeParse({ ...blankPayload(), visit_target: -1 }).success).toBe(
      false,
    );
    expect(
      influencerPayloadSchema.safeParse({
        ...blankPayload(),
        creators: [{ ...blankCreator(), milestones_done: 10, milestones_total: 9 }],
      }).success,
    ).toBe(false);
  });
  it("does not treat a saved report read back from the database as changed", () => {
    // PostgreSQL returns jsonb object keys ordered by length, then by byte value.
    const asStored = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(asStored)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.keys(value)
                .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
                .map((key) => [key, asStored((value as Record<string, unknown>)[key])]),
            )
          : value;
    const saved = influencerPayloadSchema.parse({
      ...blankPayload(),
      collaboration_model: "Barter stay",
      creators: [{ ...blankCreator(), name: "Creator One" }],
    });
    const fromDatabase = asStored(saved);
    expect(JSON.stringify(fromDatabase)).not.toBe(JSON.stringify(saved));
    const loaded = influencerPayloadSchema.parse(fromDatabase);
    expect(reportPayloadChanged(loaded, fromDatabase)).toBe(false);
    expect(reportPayloadChanged({ ...loaded, highlights: "Two creators visited" }, fromDatabase)).toBe(
      true,
    );
    expect(reportPayloadChanged({ ...loaded, visit_target: -1 }, fromDatabase)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { buildEmailTimeline, emailDelta } from "@/lib/email-performance";

const months = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01"];

describe("Email Marketing onboarding comparison", () => {
  it("places the marker on the exact date and matches complete months across a mid-month start", () => {
    const values = new Map(months.map((month, i) => [month, [0, 10, 1000, 20, 40, 1000][i]!]));
    const result = buildEmailTimeline(months, values, "2026-03-14", "2026-06-01");
    expect(result.marker).toBe(Date.parse("2026-03-14"));
    expect(result.points[2]).toMatchObject({ before: null, after: null, other: 1000 });
    expect(result.points[5]?.after).toBe(1000);
    expect(result).toMatchObject({
      before: 5,
      after: 30,
      comparableBefore: 5,
      comparableAfter: 30,
      pairs: 2,
    });
  });

  it("preserves gaps and does not compare months at different offsets", () => {
    const result = buildEmailTimeline(
      months,
      new Map([
        [months[0]!, 9],
        [months[3]!, 0],
      ]),
      "2026-04-01",
      "2026-07-01",
    );
    expect(result.points[1]).toMatchObject({ before: null, after: null, other: null });
    expect(result.points[3]?.after).toBe(0);
    expect(result).toMatchObject({
      before: 9,
      after: 0,
      comparableBefore: null,
      comparableAfter: null,
      pairs: 0,
    });
  });

  it("keeps available points visible when earlier data or the onboarding date is missing", () => {
    const values = new Map([[months[5]!, 15]]);
    expect(buildEmailTimeline(months, values, "2026-05-01", "2026-07-01")).toMatchObject({
      before: null,
      after: 15,
      pairs: 0,
    });
    const unclassified = buildEmailTimeline(months, values, null, "2026-07-01");
    expect(unclassified).toMatchObject({ before: null, after: null, marker: null });
    expect(unclassified.points[5]?.other).toBe(15);
  });

  it("centers onboarding when all recorded data is after the start", () => {
    const result = buildEmailTimeline(["2026-05-01"], new Map([["2026-05-01", 15]]), "2026-01-01", "2026-06-01");
    expect(result.marker).toBe(Date.parse("2026-01-01"));
    expect((result.domain[0] + result.domain[1]) / 2).toBe(result.marker);
    expect(result.points[0]?.after).toBe(15);
    expect(result.before).toBeNull();
  });
  it("distinguishes relative growth from percentage points and handles zero baselines", () => {
    expect(emailDelta(30, 20, "percentage")).toBe(10);
    expect(emailDelta(30, 20, "number")).toBe(50);
    expect(emailDelta(0, 20, "number")).toBe(-100);
    expect(emailDelta(20, 0, "number")).toBeNull();
    expect(emailDelta(0, 0, "number")).toBe(0);
    expect(emailDelta(0, null, "number")).toBeNull();
  });
});

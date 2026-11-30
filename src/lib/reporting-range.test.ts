import { describe, expect, it } from "vitest";
import {
  includesDate,
  includesMonth,
  initialReportingRange,
  istToday,
  plusDays,
  rangeLabel,
  rangePreset,
  reportingMonths,
  validDate,
} from "@/lib/reporting-range";

describe("My Growth reporting ranges", () => {
  it("counts the preset windows inclusively and uses India time", () => {
    const today = istToday(new Date("2026-11-27T20:00:00Z"));
    expect(today).toBe("2026-11-28");
    expect(rangePreset("15", today)).toEqual({ from: "2026-11-14", to: today });
    expect(rangePreset("60", today)).toEqual({ from: "2026-09-30", to: today });
    expect(rangePreset("90", today)).toEqual({ from: "2026-08-31", to: today });
    expect(rangePreset("this", today)).toEqual({ from: "2026-11-01", to: today });
    expect(rangePreset("last", today)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(rangePreset("all", today)).toEqual({ from: null, to: today });
  });

  it("defaults to the last completed calendar month", () => {
    expect(rangeLabel(initialReportingRange("2026-11-28"))).toBe(
      "1 Oct 2026 – 31 Oct 2026 · 1 month",
    );
    expect(initialReportingRange("2027-01-01")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("labels exact ranges and calendar months", () => {
    expect(rangeLabel({ from: "2026-10-15", to: "2026-10-31" })).toBe(
      "15 Oct 2026 – 31 Oct 2026 · 17 days",
    );
    expect(rangeLabel({ from: "2026-09-01", to: "2026-10-31" })).toBe(
      "1 Sep 2026 – 31 Oct 2026 · 2 months",
    );
    expect(rangeLabel({ from: "2026-10-24", to: "2026-10-24" })).toBe("24 Oct 2026 · 1 day");
    expect(validDate("2026-02-29")).toBe(false);
    expect(validDate("2024-02-29")).toBe(true);
  });

  it("filters months, full weeks, and point-in-time snapshots at their actual grain", () => {
    const range = { from: "2026-09-15", to: "2026-11-10" };
    expect(reportingMonths(range, "2024-01-01")).toEqual(["2026-10-01"]);
    expect(reportingMonths(range, "2024-01-01", true)).toEqual([
      "2026-09-01",
      "2026-10-01",
      "2026-11-01",
    ]);
    expect(includesMonth(range, "2026-09-01")).toBe(false);
    expect(includesDate(range, "2026-11-10")).toBe(true);
    expect(includesDate(range, plusDays("2026-11-09", 6))).toBe(false);
    expect(includesDate({ from: null, to: "2026-11-28" }, "2024-05-01")).toBe(true);
  });
});

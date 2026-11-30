import { describe, expect, it } from "vitest";
import {
  monthlyIncrement,
  ownerTrendMonths,
  previousSnapshot,
  sumReported,
} from "@/lib/owner-monthly-performance";

describe("owner monthly counters", () => {
  it("shows adjacent review gains and keeps lifetime totals out of the delta", () => {
    expect(monthlyIncrement(1095, 1045)).toBe(50);
    expect(monthlyIncrement(1045, 979)).toBe(66);
    expect(monthlyIncrement(1044, 1045)).toBe(0);
  });

  it("preserves missing measurements and skips ambiguous zero transitions", () => {
    expect(monthlyIncrement(50, null)).toBeNull();
    expect(monthlyIncrement(50, Number.NaN)).toBeNull();
    expect(monthlyIncrement(10, 0)).toBeNull();
    expect(monthlyIncrement(0, 10, true)).toBeNull();
    expect(monthlyIncrement(0, 0)).toBe(0);
    expect(sumReported([null, undefined])).toBeNull();
    expect(sumReported([null, 0])).toBe(0);
  });

  it("preserves genuine follower losses and never bridges a missing month", () => {
    const rows = [
      { month: "2026-08-01", followers: 100 },
      { month: "2026-10-01", followers: 90 },
    ];
    expect(previousSnapshot(rows, "2026-10-01")).toBeUndefined();
    expect(monthlyIncrement(90, 100, true)).toBe(-10);
    expect(ownerTrendMonths("2026-10-01")).toHaveLength(12);
    expect(ownerTrendMonths("2026-10-01").at(-1)).toBe("2026-10-01");
  });
});

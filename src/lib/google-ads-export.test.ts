import { describe, expect, it } from "vitest";
import {
  formatAdsCurrency,
  googleAdsMetrics,
  googleAdsRange,
  type GoogleAdsExport,
} from "./google-ads-export";

const october: GoogleAdsExport = {
  month: "2026-10-01",
  accountTotal: [3586, 27188, 48901, 11212428],
  dailyTotals: { "2026-10-31": [166, 1246, 1200, 447841] },
};

describe("verified Google Ads exports", () => {
  it("uses the published account summary for a complete month without rounding conversions", () => {
    const [row] = googleAdsRange([october], { from: "2026-10-01", to: "2026-10-31" });
    expect(row?.totals).toEqual(october.accountTotal);
    const metrics = googleAdsMetrics(october.accountTotal);
    expect(metrics).toMatchObject({
      clicks: 3586,
      impressions: 27188,
      conversions: 489.01,
      spend: 112124.28,
    });
    expect(formatAdsCurrency(metrics.spend)).toBe("₹1,12,124.28");
    expect(formatAdsCurrency(metrics.cpa!)).toBe("₹229.29");
  });

  it("uses only matching daily rows for a partial month, including the last day", () => {
    expect(googleAdsRange([october], { from: "2026-10-31", to: "2026-10-31" })).toEqual([
      { month: october.month, totals: [166, 1246, 1200, 447841] },
    ]);
    expect(googleAdsRange([october], { from: "2026-09-01", to: "2026-09-30" })).toEqual([]);
  });

  it("withholds a partial-range subtotal if a selected day is missing", () => {
    expect(googleAdsRange([october], { from: "2026-10-30", to: "2026-10-31" })).toEqual([]);
  });
});

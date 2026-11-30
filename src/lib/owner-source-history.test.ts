import { describe, expect, it } from "vitest";
import { ownerSourceProfiles, profilesOver, type OwnerSourceHistory } from "./source-analytics";

function history(
  values: Array<{ month: string; values: Record<string, number | null>; mapping_id?: string }>,
): OwnerSourceHistory {
  return [
    {
      client_pipeline_id: "hotel-gbp",
      start_date: "2025-11-01",
      months: values.map((row) => ({ ...row, mapping_id: row.mapping_id ?? "profile-a" })),
    },
  ];
}

describe("owner source monthly rules", () => {
  it("Yadus October displays 50 new five-star reviews, not lifetime 1095", () => {
    const profiles = ownerSourceProfiles(
      history([
        { month: "2026-09-01", values: { views: 14530, five_star_reviews: 1045 } },
        { month: "2026-10-01", values: { views: 12830, five_star_reviews: 1095 } },
      ]),
      "localo",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "new_five_star")).toBe(50);
    expect(profilesOver(profiles, ["2026-10-01"], "views")).toBe(12830);
  });
  it("missing previous-month endpoint remains unknown", () => {
    const profiles = ownerSourceProfiles(
      history([{ month: "2026-10-01", values: { views: 12830, five_star_reviews: 1095 } }]),
      "localo",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "new_five_star")).toBeNull();
  });
  it("review deltas stay per profile when mapping coverage changes", () => {
    const profiles = ownerSourceProfiles(
      history([
        { month: "2026-09-01", values: { views: 10, five_star_reviews: 100 } },
        { month: "2026-10-01", values: { views: 20, five_star_reviews: 110 } },
        {
          month: "2026-10-01",
          mapping_id: "new-profile",
          values: { views: 20, five_star_reviews: 900 },
        },
      ]),
      "localo",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "new_five_star")).toBe(10);
  });
  it("Yadus October content views excludes Instagram account views and counts monthly subscribers once", () => {
    const profiles = ownerSourceProfiles(
      history([
        {
          month: "2026-10-01",
          values: {
            "instagram.account_views": 57092,
            "instagram.content_views": 7945,
            "facebook.content_views": 527,
            "youtube.content_views": 690,
            "instagram.new_subscribers": 31,
            "facebook.new_subscribers": 2,
            "youtube.new_subscribers": 1,
          },
        },
      ]),
      "metricool",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "content_views_total")).toBe(9162);
    expect(profilesOver(profiles, ["2026-10-01"], "new_subscribers_total")).toBe(34);
  });
  it("verified zero wins over legacy data; missing stays null", () => {
    const profiles = ownerSourceProfiles(
      history([
        {
          month: "2026-10-01",
          values: {
            "youtube.new_subscribers": 0,
            "youtube.new_followers": 8,
            "youtube.content_views": null,
          },
        },
      ]),
      "metricool",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "new_subscribers_total")).toBe(0);
    expect(profilesOver(profiles, ["2026-10-01"], "content_views_total")).toBeNull();
  });
  it("running IST month is excluded and negative monthly subscriber flows are preserved", () => {
    const profiles = ownerSourceProfiles(
      history([
        { month: "2026-10-01", values: { "instagram.new_subscribers": -3 } },
        { month: "2026-11-01", values: { "instagram.new_subscribers": 99 } },
      ]),
      "metricool",
      "2026-10-01",
    );
    expect(profilesOver(profiles, ["2026-10-01"], "new_subscribers_total")).toBe(-3);
    expect(profilesOver(profiles, ["2026-11-01"], "new_subscribers_total")).toBeNull();
  });
});

import { afterEach, expect, it, vi } from "vitest";
import { fetchMetaAdsDay, type AdsCredentials } from "./ads-source.server";

afterEach(() => vi.unstubAllGlobals());

const credentials: AdsCredentials = {
  googleDeveloperToken: "",
  googleClientId: "",
  googleClientSecret: "",
  googleRefreshToken: "",
  googleLoginCustomerId: "",
  googleApiVersion: "v26",
  metaAccessToken: "fixture",
  metaApiVersion: "v26.0",
  metaLeadActionTypes: ["lead"],
  metaContactActionTypes: ["contact"],
};
const day = "2026-10-31";
const base = { date_start: day, date_stop: day, account_currency: "INR" };
const account = { currency_code: "INR", time_zone: "Asia/Kolkata" };

it("keeps account activity and website contacts separate from the selected lead campaigns", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
    if (url.searchParams.get("fields") === "id,account_id") {
      return Response.json({ id: url.pathname.split("/").at(-1), account_id: "123" });
    }
    if (url.searchParams.get("level") === "account") {
      return Response.json({ data: [{
        ...base, spend: "50", clicks: "12", impressions: "300",
        actions: [{ action_type: "lead", value: "10" }, { action_type: "contact", value: "4" }],
      }] });
    }
    expect(JSON.parse(url.searchParams.get("filtering") ?? "[]")).toEqual([
      { field: "campaign.id", operator: "IN", value: ["12", "34"] },
    ]);
    return Response.json({ data: [
      { ...base, campaign_id: "12", spend: "20", actions: [{ action_type: "lead", value: "2" }] },
      { ...base, campaign_id: "34", spend: "5" },
    ] });
  }));
  expect((await fetchMetaAdsDay("act_123", day, { ...account, lead_campaign_ids: ["12", "34"] }, credentials)).values)
    .toEqual({ spend: 50, clicks: 12, impressions: 300, leads: 2, lead_spend: 25, website_contacts: 4 });
});

it("rejects a lead campaign owned by a different ad account", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: "56", account_id: "789" })));
  await expect(fetchMetaAdsDay("act_123", day, { ...account, lead_campaign_ids: ["56"] }, credentials))
    .rejects.toThrow("could not be verified on the mapped ad account");
});

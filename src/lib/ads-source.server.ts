export type AdsCredentials = {
  googleDeveloperToken: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRefreshToken: string;
  googleLoginCustomerId: string;
  googleApiVersion: string;
  metaAccessToken: string;
  metaApiVersion: string;
  metaLeadActionTypes: string[];
  metaContactActionTypes: string[];
};

export type AdsProfile = {
  id: string;
  name: string;
  config: Record<string, string | string[]>;
};

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => value && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
const cleanCustomerId = (id: string) => id.replaceAll("-", "");
const toFinite = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};
const list = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
let googleTokenCache: { client: string; refresh: string; token: string; expires: number } | undefined;

async function googleAccessToken(c: AdsCredentials) {
  if (!c.googleClientId || !c.googleClientSecret || !c.googleRefreshToken) {
    throw new Error("Google Ads OAuth client ID, secret, and refresh token are required");
  }
  if (googleTokenCache?.client === c.googleClientId &&
    googleTokenCache.refresh === c.googleRefreshToken &&
    googleTokenCache.expires > Date.now()) return googleTokenCache.token;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: c.googleClientId,
      client_secret: c.googleClientSecret,
      refresh_token: c.googleRefreshToken,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = obj(await response.json().catch(() => ({})));
  if (!response.ok || typeof payload["access_token"] !== "string") {
    throw new Error(`Google Ads OAuth refresh failed (HTTP ${response.status})`);
  }
  const expires = toFinite(payload["expires_in"]) ?? 0;
  if (expires > 60) {
    googleTokenCache = { client: c.googleClientId, refresh: c.googleRefreshToken, token: payload["access_token"], expires: Date.now() + (expires - 60) * 1000 };
  }
  return payload["access_token"];
}

async function googleSearch(c: AdsCredentials, customerId: string, query: string, accessToken: string) {
  if (!c.googleDeveloperToken) throw new Error("Google Ads developer token is missing");
  const customer = cleanCustomerId(customerId);
  if (!/^\d{6,}$/.test(customer) || !/^v\d+$/.test(c.googleApiVersion)) throw new Error("Invalid Google Ads account ID or API version");
  const response = await fetch(`https://googleads.googleapis.com/${c.googleApiVersion}/customers/${customer}/googleAds:searchStream`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": c.googleDeveloperToken,
      ...(c.googleLoginCustomerId ? { "login-customer-id": cleanCustomerId(c.googleLoginCustomerId) } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(45_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google Ads API HTTP ${response.status}`);
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error("Google Ads returned an invalid response"); }
  if (!Array.isArray(payload) || payload.some((chunk) => chunk == null || typeof chunk !== "object" || obj(chunk)["error"])) {
    throw new Error("Google Ads returned an incomplete report");
  }
  const chunks = payload;
  return chunks.flatMap((chunk) => Array.isArray(obj(chunk)["results"]) ? (obj(chunk)["results"] as unknown[]) : []).map(obj);
}

function googleConfig(row: Obj) {
  const currency = String(row["currencyCode"] ?? "");
  const timezone = String(row["timeZone"] ?? "");
  return { currency_code: currency, time_zone: timezone };
}

function supportedTimezone(value: string) {
  return value === "Asia/Kolkata" || value === "Asia/Calcutta";
}

export async function listGoogleAdsProfiles(c: AdsCredentials): Promise<AdsProfile[]> {
  if (!c.googleDeveloperToken) throw new Error("Google Ads developer token is missing");
  const token = await googleAccessToken(c);
  const response = await fetch(`https://googleads.googleapis.com/${c.googleApiVersion}/customers:listAccessibleCustomers`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "developer-token": c.googleDeveloperToken,
      ...(c.googleLoginCustomerId ? { "login-customer-id": cleanCustomerId(c.googleLoginCustomerId) } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  const payload = obj(await response.json().catch(() => ({})));
  if (!response.ok) throw new Error(`Google Ads account list HTTP ${response.status}`);
  const names = Array.isArray(payload["resourceNames"]) ? payload["resourceNames"].map(String) : [];
  const profiles: AdsProfile[] = [];
  for (const resource of names) {
    const id = resource.split("/").at(-1) ?? "";
    if (!/^\d{6,}$/.test(id)) continue;
    const customers = await googleSearch(c, id,
      "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1", token);
    const customer = obj(customers[0]?.["customer"]);
    if (customer["manager"] === true) {
      const children = await googleSearch(c, id,
        "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = ENABLED", token);
      for (const item of children) {
        const child = obj(item["customerClient"]);
        if (child["manager"] === true) continue;
        const childId = String(child["id"] ?? "");
        if (!childId) continue;
        const config = { currency_code: String(child["currencyCode"] ?? ""), time_zone: String(child["timeZone"] ?? "") };
        profiles.push({ id: childId, name: `${String(child["descriptiveName"] ?? childId)} · ${config.currency_code || "currency unknown"} · ${config.time_zone || "time zone unknown"}`, config });
      }
      continue;
    }
    const config = googleConfig(customer);
    profiles.push({ id, name: `${String(customer["descriptiveName"] ?? id)} · ${config.currency_code || "currency unknown"} · ${config.time_zone || "time zone unknown"}`, config });
  }
  return [...new Map(profiles.map((profile) => [profile.id, profile])).values()];
}

export async function fetchGoogleAdsDay(customerId: string, day: string, config: Record<string, unknown>, c: AdsCredentials) {
  const currency = String(config["currency_code"] ?? "");
  const timezone = String(config["time_zone"] ?? "");
  if (currency !== "INR") throw new Error(`Google Ads account currency is ${currency || "unknown"}; refusing to label it INR`);
  if (!supportedTimezone(timezone)) throw new Error(`Google Ads account time zone is ${timezone || "unknown"}; daily reporting requires Asia/Kolkata`);
  const token = await googleAccessToken(c);
  const rows = await googleSearch(c, customerId,
    `SELECT segments.date, metrics.clicks, metrics.impressions, metrics.conversions, metrics.cost_micros FROM customer WHERE segments.date = '${day}'`, token);
  const values = { clicks: 0, impressions: 0, conversions: 0, spend: 0 };
  for (const row of rows) {
    const metrics = obj(row["metrics"]);
    values.clicks += toFinite(metrics["clicks"]) ?? 0;
    values.impressions += toFinite(metrics["impressions"]) ?? 0;
    values.conversions += toFinite(metrics["conversions"]) ?? 0;
    values.spend += (toFinite(metrics["costMicros"]) ?? 0) / 1_000_000;
  }
  return { values, raw: { day, account_id: cleanCustomerId(customerId), currency_code: currency, time_zone: timezone, rows } };
}

export async function listMetaAdsProfiles(c: AdsCredentials): Promise<AdsProfile[]> {
  if (!c.metaAccessToken) throw new Error("Meta Ads access token is missing");
  const profiles: AdsProfile[] = [];
  let url: string | null = `https://graph.facebook.com/${c.metaApiVersion}/me/adaccounts?${new URLSearchParams({ fields: "id,account_id,name,currency,timezone_name", limit: "100", access_token: c.metaAccessToken })}`;
  for (let page = 0; url && page < 50; page++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    const payload = obj(await response.json().catch(() => ({})));
    if (!response.ok || payload["error"]) throw new Error(`Meta Ads account list HTTP ${response.status}`);
    const rows = Array.isArray(payload["data"]) ? payload["data"].map(obj) : [];
    for (const row of rows) {
      const id = String(row["id"] ?? "");
      if (!id) continue;
      const config = { currency_code: String(row["currency"] ?? ""), time_zone: String(row["timezone_name"] ?? "") };
      profiles.push({ id, name: `${String(row["name"] ?? row["account_id"] ?? id)} · ${config.currency_code || "currency unknown"} · ${config.time_zone || "time zone unknown"}`, config });
    }
    const next = String(obj(payload["paging"])["next"] ?? "");
    url = next || null;
  }
  return profiles;
}

const verifiedLeadCampaigns = new Map<string, number>();

async function verifyLeadCampaigns(accountId: string, ids: string[], c: AdsCredentials) {
  const now = Date.now();
  for (const [key, expiry] of verifiedLeadCampaigns) {
    if (expiry <= now) verifiedLeadCampaigns.delete(key);
  }
  for (const id of ids) {
    const key = `${accountId}:${id}`;
    if (verifiedLeadCampaigns.has(key)) continue;
    const url = new URL(`https://graph.facebook.com/${c.metaApiVersion}/${id}`);
    url.searchParams.set("fields", "id,account_id");
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${c.metaAccessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    const row = obj(await response.json().catch(() => ({})));
    if (!response.ok || row["id"] !== id || `act_${row["account_id"]}` !== accountId) {
      throw new Error(`Meta lead campaign ${id} could not be verified on the mapped ad account`);
    }
    verifiedLeadCampaigns.set(key, now + 8 * 60 * 60_000);
  }
}

export async function fetchMetaAdsDay(accountId: string, day: string, config: Record<string, unknown>, c: AdsCredentials) {
  const currency = String(config["currency_code"] ?? "");
  const timezone = String(config["time_zone"] ?? "");
  if (currency !== "INR") throw new Error(`Meta Ads account currency is ${currency || "unknown"}; refusing to label it INR`);
  if (!supportedTimezone(timezone)) throw new Error(`Meta Ads account time zone is ${timezone || "unknown"}; daily reporting requires Asia/Kolkata`);
  if (!c.metaAccessToken) throw new Error("Meta Ads access token is missing");
  if (!/^act_\d+$/.test(accountId) || !/^v\d+\.\d+$/.test(c.metaApiVersion)) throw new Error("Invalid Meta Ads account ID or API version");
  const leadCampaigns = Array.isArray(config["lead_campaign_ids"])
    ? [...new Set(config["lead_campaign_ids"].map(String))]
    : [];
  if (leadCampaigns.length > 50 || leadCampaigns.some((id) => !/^\d+$/.test(id))) {
    throw new Error("Meta lead campaigns must be at most 50 numeric campaign IDs");
  }
  if (leadCampaigns.length) await verifyLeadCampaigns(accountId, leadCampaigns, c);
  const range = JSON.stringify({ since: day, until: day });
  const url = new URL(`https://graph.facebook.com/${c.metaApiVersion}/${accountId}/insights`);
  for (const [key, value] of Object.entries({
    fields: "date_start,date_stop,spend,impressions,clicks,actions,account_currency",
    level: "account",
    time_increment: "1",
    time_range: range,
  })) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${c.metaAccessToken}` }, signal: AbortSignal.timeout(45_000) });
  const payload = obj(await response.json().catch(() => ({})));
  if (!response.ok || payload["error"]) throw new Error(`Meta Ads insights HTTP ${response.status}`);
  if (!Array.isArray(payload["data"])) throw new Error("Meta Ads returned no report payload");
  const rows = payload["data"].map(obj);
  if (obj(payload["paging"])["next"]) throw new Error("Meta Ads returned a partial daily insight page");
  const actions = rows.flatMap((row) => Array.isArray(row["actions"]) ? (row["actions"] as unknown[]).map(obj) : []);
  const actionTotals: Record<string, number> = {};
  for (const action of actions) {
    const type = String(action["action_type"] ?? "");
    const value = toFinite(action["value"]);
    if (type && value != null) actionTotals[type] = (actionTotals[type] ?? 0) + value;
  }
  const leadTypes = Array.isArray(config["lead_action_types"]) ? config["lead_action_types"].map(String) : c.metaLeadActionTypes;
  const contactTypes = Array.isArray(config["contact_action_types"]) ? config["contact_action_types"].map(String) : c.metaContactActionTypes;
  if (leadTypes.some((type) => contactTypes.includes(type))) throw new Error("Meta lead and website contact actions overlap");
  const sumTypes = (types: string[]) => types.length ? [...new Set(types)].reduce((sum, type) => sum + (actionTotals[type] ?? 0), 0) : null;
  const values: Record<string, number | null> = {
    clicks: 0,
    impressions: 0,
    spend: 0,
    leads: sumTypes(leadTypes),
    lead_spend: null,
    website_contacts: sumTypes(contactTypes),
  };
  for (const row of rows) {
    if (row["date_start"] !== day || row["date_stop"] !== day || row["account_currency"] !== currency ||
      ["clicks", "impressions", "spend"].some((key) => toFinite(row[key]) == null)) {
      throw new Error("Meta Ads returned incomplete or mismatched daily figures");
    }
    values["clicks"] = (values["clicks"] ?? 0) + (toFinite(row["clicks"]) ?? 0);
    values["impressions"] = (values["impressions"] ?? 0) + (toFinite(row["impressions"]) ?? 0);
    values["spend"] = (values["spend"] ?? 0) + (toFinite(row["spend"]) ?? 0);
  }
  let leadRows: Obj[] = [];
  if (leadCampaigns.length && leadTypes.length) {
    url.searchParams.set("level", "campaign");
    url.searchParams.set("fields", "campaign_id,date_start,date_stop,spend,actions,account_currency");
    url.searchParams.set("filtering", JSON.stringify([{ field: "campaign.id", operator: "IN", value: leadCampaigns }]));
    url.searchParams.set("limit", "100");
    const result = await fetch(url, { headers: { Authorization: `Bearer ${c.metaAccessToken}` }, signal: AbortSignal.timeout(45_000) });
    const report = obj(await result.json().catch(() => ({})));
    if (!result.ok || report["error"] || !Array.isArray(report["data"]) || obj(report["paging"])["next"]) {
      throw new Error(`Meta Ads lead campaign report is incomplete (HTTP ${result.status})`);
    }
    leadRows = report["data"].map(obj);
    let leadSpend = 0;
    let leads = 0;
    const seen = new Set<string>();
    for (const row of leadRows) {
      const id = String(row["campaign_id"]);
      const spend = toFinite(row["spend"]);
      if (!leadCampaigns.includes(id) || seen.has(id) || row["date_start"] !== day ||
        row["date_stop"] !== day || row["account_currency"] !== currency || spend == null) {
        throw new Error("Meta Ads returned a different lead campaign scope");
      }
      seen.add(id);
      leadSpend += spend;
      for (const item of Array.isArray(row["actions"]) ? row["actions"] : []) {
        const action = obj(item);
        if (!leadTypes.includes(String(action["action_type"]))) continue;
        const count = toFinite(action["value"]);
        if (count == null) throw new Error("Meta Ads did not return a valid lead count");
        leads += count;
      }
    }
    values["leads"] = leads;
    values["lead_spend"] = leadSpend;
  }
  return { values, raw: { day, account_id: accountId, currency_code: currency, time_zone: timezone, lead_campaign_ids: leadCampaigns, lead_action_types: leadTypes, contact_action_types: contactTypes, rows, leadRows } };
}

export const defaultAdsCredentials = (): AdsCredentials => ({
  googleDeveloperToken: process.env["GOOGLE_ADS_DEVELOPER_TOKEN"]?.trim() ?? "",
  googleClientId: process.env["GOOGLE_ADS_CLIENT_ID"]?.trim() ?? "",
  googleClientSecret: process.env["GOOGLE_ADS_CLIENT_SECRET"]?.trim() ?? "",
  googleRefreshToken: process.env["GOOGLE_ADS_REFRESH_TOKEN"]?.trim() ?? "",
  googleLoginCustomerId: process.env["GOOGLE_ADS_LOGIN_CUSTOMER_ID"]?.trim() ?? "",
  googleApiVersion: process.env["GOOGLE_ADS_API_VERSION"]?.trim() || "v26",
  metaAccessToken: process.env["META_ADS_ACCESS_TOKEN"]?.trim() ?? "",
  metaApiVersion: process.env["META_ADS_API_VERSION"]?.trim() || "v26.0",
  metaLeadActionTypes: list(process.env["META_ADS_LEAD_ACTION_TYPES"] ?? "lead"),
  metaContactActionTypes: list(process.env["META_ADS_CONTACT_ACTION_TYPES"] ?? ""),
});

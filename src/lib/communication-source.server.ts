import { communicationScopeMatches, ratio, type CommunicationSource } from "@/lib/communication-growth";
import { addMonths, istMonth, lastCompleteMonth } from "@/lib/source-analytics";

type Json = Record<string, unknown>;
type Report = {
  id?: string;
  campaign_title?: string;
  send_time?: string;
  emails_sent?: number;
  opens?: { unique_opens?: number };
  clicks?: { unique_clicks?: number };
  unsubscribed?: number;
  unsubscribes?: number;
  bounces?: { hard_bounces?: number; soft_bounces?: number };
};
type Message = {
  id?: string;
  status?: string;
  createTime?: string;
  template?: string | { name?: string };
};
const record = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const monthOf = (date: string) => istMonth(new Date(date));
const dayOf = (date: string) => new Date(new Date(date).getTime() + 330 * 60_000).toISOString().slice(0, 10);
export type CommunicationPollCache = Map<string, Promise<Json[]>>;
function pollListing(cache: CommunicationPollCache | undefined, key: string, load: () => Promise<Json[]>) {
  if (!cache) return load();
  const existing = cache.get(key);
  if (existing) return existing;
  const pending = load();
  cache.set(key, pending);
  return pending;
}

/** Mailchimp offset pagination: https://mailchimp.com/developer/marketing/api/reports/list/ */
async function mailchimpPages(key: string, resource: "reports" | "campaigns", day?: string): Promise<Json[]> {
  if (!key) throw new Error("Mailchimp API key is missing");
  const region = key.split("-").at(-1);
  if (!region || !/^us\d+$/.test(region))
    throw new Error("Mailchimp API key has no valid data centre");
  const rows: Json[] = [];
  let offset = 0;
  while (offset < 1_000_000) {
    const url = new URL(`https://${region}.api.mailchimp.com/3.0/${resource}`);
    url.searchParams.set("count", "1000");
    url.searchParams.set("offset", String(offset));
    if (resource === "reports" && day) {
      const start = Date.parse(`${day}T00:00:00+05:30`);
      url.searchParams.set("since_send_time", new Date(start - 1000).toISOString());
      url.searchParams.set("before_send_time", new Date(start + 86_400_000).toISOString());
    }
    if (resource === "campaigns") {
      url.searchParams.set("status", "sent");
      url.searchParams.set(
        "fields",
        "total_items,campaigns.id,campaigns.settings.title,campaigns.settings.subject_line",
      );
    }
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${btoa(`anystring:${key}`)}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Mailchimp HTTP ${res.status}; monthly totals withheld`);
    const payload = record(await res.json());
    const page = payload[resource];
    if (!Array.isArray(page)) throw new Error("Mailchimp returned an unsupported response");
    rows.push(...page.map(record));
    const total = payload["total_items"];
    if (typeof total === "number" ? rows.length >= total : page.length < 1000) return rows;
    if (!page.length) throw new Error("Mailchimp report pagination ended before the reported total");
    offset += page.length;
  }
  throw new Error("Mailchimp history is incomplete; totals withheld");
}

/** Outreachable's YCloud endpoint uses page/limit and returns offset/length, verified against the connected account. */
async function ycloudPages(key: string, resource: "messages" | "templates"): Promise<Json[]> {
  if (!key) throw new Error("Outreachable API key is missing");
  const rows: Json[] = [];
  const maxPages = resource === "messages" ? 100 : 1000;
  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(`https://api.ycloud.com/v2/whatsapp/${resource}`);
    url.searchParams.set("limit", "100");
    url.searchParams.set("page", String(page));
    const res = await fetch(url, {
      headers: { "X-API-Key": key },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Outreachable HTTP ${res.status}; monthly totals withheld`);
    const payload = record(await res.json());
    const items = payload["items"];
    if (!Array.isArray(items)) throw new Error("Outreachable returned an unsupported response");
    if (typeof payload["offset"] === "number" && payload["offset"] !== (page - 1) * 100)
      throw new Error("Outreachable pagination did not advance; totals withheld");
    rows.push(...items.map(record));
    if (items.length < 100) return rows;
  }
  throw new Error(
    resource === "messages"
      ? "Outreachable limits this feed to 10,000 messages. Complete historical totals require a message-history export; no partial totals stored."
      : "Outreachable history is incomplete; totals withheld",
  );
}

export async function listCommunicationProfiles(source: CommunicationSource, key: string) {
  const names =
    source === "mailchimp"
      ? (await mailchimpPages(key, "campaigns")).map(
          (c) =>
            String(record(c["settings"])["title"] ?? record(c["settings"])["subject_line"] ?? "")
              .replace(/^(Resend:|Copy of)\s*/i, "")
              .split(/[-–|:]/)[0]
              ?.trim() ?? "",
        )
      : (await ycloudPages(key, "templates")).map((t) =>
          String(t["name"] ?? "")
            .replace(/^salesnurture/i, "")
            .replace(/\d+$/, ""),
        );
  return [...new Set(names.filter((n) => n.length > 2))]
    .sort()
    .map((name) => ({ id: name.toLowerCase(), name }));
}

export async function fetchCommunicationHistory(
  source: CommunicationSource,
  keyword: string,
  key: string,
  now = new Date(),
  confirmedScopes = [keyword],
) {
  const months = new Map<string, { values: Record<string, number | null>; raw: Json }>();
  const matches = (name: string) => communicationScopeMatches(source, name, keyword, confirmedScopes);
  if (source === "mailchimp") {
    const reports = (await mailchimpPages(key, "reports")) as Report[];
    for (const r of reports) {
      if (!matches(r.campaign_title ?? "") || !r.send_time) continue;
      const month = monthOf(r.send_time);
      const row = months.get(month) ?? {
        values: {
          campaigns_count: 0,
          emails_sent: 0,
          unique_opens: 0,
          unique_clicks: 0,
          unsubscribes: 0,
          bounces: 0,
        },
        raw: { campaigns: [] },
      };
      const counts = {
        campaigns_count: 1,
        emails_sent: r.emails_sent,
        unique_opens: r.opens?.unique_opens,
        unique_clicks: r.clicks?.unique_clicks,
        unsubscribes: r.unsubscribed ?? r.unsubscribes,
        bounces:
          r.bounces?.hard_bounces != null && r.bounces?.soft_bounces != null
            ? r.bounces.hard_bounces + r.bounces.soft_bounces
            : undefined,
      };
      for (const [k, v] of Object.entries(counts))
        row.values[k] = v == null || row.values[k] == null ? null : (row.values[k] ?? 0) + v;
      (row.raw["campaigns"] as Json[]).push({
        id: r.id,
        title: r.campaign_title,
        send_time: r.send_time,
        ...counts,
      });
      months.set(month, row);
    }
    // A complete account report listing proves there were no sends in an intervening
    // month. Do not extend zero history before the first matched source campaign.
    const first = [...months.keys()].sort()[0];
    if (first)
      for (let month = first; month <= lastCompleteMonth(now); month = addMonths(month, 1)) {
        if (!months.has(month))
          months.set(month, {
            values: {
              campaigns_count: 0,
              emails_sent: 0,
              unique_opens: 0,
              unique_clicks: 0,
              unsubscribes: 0,
              bounces: 0,
            },
            raw: { campaigns: [] },
          });
      }
    for (const row of months.values()) {
      row.raw["coverage"] = "complete_account_campaign_report_listing";
      row.values["open_rate"] = ratio(row.values["unique_opens"], row.values["emails_sent"]);
      row.values["click_rate"] = ratio(row.values["unique_clicks"], row.values["emails_sent"]);
    }
  } else {
    const messages = (await ycloudPages(key, "messages")) as Message[];
    const ids = new Set<string>();
    for (const message of messages) {
      const template =
        typeof message.template === "string" ? message.template : (message.template?.name ?? "");
      if (
        !matches(template) ||
        !message.createTime ||
        (message.id && ids.has(message.id))
      )
        continue;
      if (message.id) ids.add(message.id);
      const month = monthOf(message.createTime);
      const row = months.get(month) ?? {
        values: { messages_sent: 0, messages_delivered: 0, messages_read: 0, messages_failed: 0 },
        raw: { templates: {} },
      };
      const status = (message.status ?? "").toLowerCase();
      // Failed/accepted messages are not successful sends. Read is also delivered and sent.
      if (["sent", "delivered", "read"].includes(status))
        row.values["messages_sent"] = (row.values["messages_sent"] ?? 0) + 1;
      if (["delivered", "read"].includes(status))
        row.values["messages_delivered"] = (row.values["messages_delivered"] ?? 0) + 1;
      if (status === "read") row.values["messages_read"] = (row.values["messages_read"] ?? 0) + 1;
      if (status === "failed")
        row.values["messages_failed"] = (row.values["messages_failed"] ?? 0) + 1;
      const templates = row.raw["templates"] as Record<string, number>;
      templates[template] = (templates[template] ?? 0) + 1;
      months.set(month, row);
    }
    for (const row of months.values()) {
      row.values["delivery_rate"] = ratio(
        row.values["messages_delivered"],
        row.values["messages_sent"],
      );
      row.values["read_rate"] = ratio(
        row.values["messages_read"],
        row.values["messages_delivered"],
      );
    }
  }
  return [...months]
    .filter(([month]) => month <= lastCompleteMonth(now))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, row]) => ({ month, ...row }));
}

/**
 * Fetch one daily snapshot. Mailchimp figures are keyed to the campaign send
 * date (the report itself is a later snapshot); Outreachable status counts are
 * keyed to each message's create date and reflect its status at fetch time.
 */
export async function fetchCommunicationDay(
  source: CommunicationSource,
  keyword: string,
  key: string,
  day: string,
  cache?: CommunicationPollCache,
  confirmedScopes = [keyword],
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("A valid calendar day is required");
  const matches = (name: string) => communicationScopeMatches(source, name, keyword, confirmedScopes);
  if (source === "mailchimp") {
    const reports = (await pollListing(cache, `mailchimp:${day}`, () => mailchimpPages(key, "reports", day))) as Report[];
    const campaigns: Json[] = [];
    const campaignIds = new Set<string>();
    for (const report of reports) {
      if (!matches(report.campaign_title ?? "") || !report.send_time || dayOf(report.send_time) !== day) continue;
      if (report.id && campaignIds.has(report.id)) continue;
      if (report.id) campaignIds.add(report.id);
      const campaign = {
        id: report.id,
        title: report.campaign_title,
        send_time: report.send_time,
        emails_sent: report.emails_sent ?? null,
        unique_opens: report.opens?.unique_opens ?? null,
        unique_clicks: report.clicks?.unique_clicks ?? null,
        unsubscribes: report.unsubscribed ?? report.unsubscribes ?? null,
        bounces: report.bounces?.hard_bounces != null && report.bounces?.soft_bounces != null
          ? report.bounces.hard_bounces + report.bounces.soft_bounces
          : null,
      };
      campaigns.push(campaign);
    }
    const sumIfComplete = (key: keyof (typeof campaigns)[number]) => campaigns.length && campaigns.every((campaign) => typeof campaign[key] === "number")
      ? campaigns.reduce<number>((sum, campaign) => sum + Number(campaign[key]), 0)
      : campaigns.length ? null : 0;
    const emailsTotal = sumIfComplete("emails_sent");
    const opensTotal = sumIfComplete("unique_opens");
    const clicksTotal = sumIfComplete("unique_clicks");
    return {
      values: {
        campaigns_count: campaigns.length,
        emails_sent: emailsTotal,
        unique_opens: opensTotal,
        unique_clicks: clicksTotal,
        unsubscribes: sumIfComplete("unsubscribes"),
        bounces: sumIfComplete("bounces"),
        open_rate: ratio(opensTotal, emailsTotal),
        click_rate: ratio(clicksTotal, emailsTotal),
      },
      raw: { day, source, date_basis: "campaign_send_date; report counts are fetched snapshots", campaigns, coverage: "complete_daily_campaign_report_listing" },
    };
  }

  const messages = (await pollListing(cache, "outreachable", () => ycloudPages(key, "messages"))) as Message[];
  const unique = new Map<string, Message>();
  for (const [index, message] of messages.entries()) {
    const template = typeof message.template === "string" ? message.template : (message.template?.name ?? "");
    if (!matches(template) || !message.createTime || dayOf(message.createTime) !== day) continue;
    unique.set(message.id ?? `${message.createTime}:${template}:${index}`, message);
  }
  let sent = 0;
  let delivered = 0;
  let read = 0;
  let failed = 0;
  const byStatus: Record<string, number> = {};
  for (const message of unique.values()) {
    const status = (message.status ?? "").toLowerCase();
    if (!["accepted", "sent", "delivered", "read", "failed"].includes(status)) {
      throw new Error("Outreachable returned an unsupported message status for this hotel");
    }
    byStatus[status || "unknown"] = (byStatus[status || "unknown"] ?? 0) + 1;
    if (["sent", "delivered", "read"].includes(status)) sent++;
    if (["delivered", "read"].includes(status)) delivered++;
    if (status === "read") read++;
    if (status === "failed") failed++;
  }
  return {
    values: {
      messages_sent: sent,
      messages_delivered: delivered,
      messages_read: read,
      messages_failed: failed,
      delivery_rate: ratio(delivered, sent),
      read_rate: ratio(read, delivered),
    },
    raw: { day, source, date_basis: "message_create_time; status counts are fetched snapshots", messages: unique.size, by_status: byStatus, coverage: "complete_message_listing" },
  };
}

import { lastCompleteMonth, pctChange, type MonthValues } from "@/lib/source-analytics";

export type CommunicationSource = "mailchimp" | "outreachable";
export type CommunicationMonth = {
  month: string;
  mapping_id: string | null;
  values: Record<string, number | null>;
};
export const COMMUNICATION_LABELS: Record<string, string> = {
  campaigns_count: "Campaigns sent",
  emails_sent: "Emails sent",
  unique_opens: "Unique opens",
  open_rate: "Open rate (%)",
  unique_clicks: "Unique clicks",
  click_rate: "Click rate (%)",
  unsubscribes: "Unsubscribes",
  bounces: "Bounces",
  messages_sent: "Messages sent",
  messages_delivered: "Messages delivered",
  messages_read: "Messages read",
  messages_failed: "Messages failed",
  delivery_rate: "Delivery rate (%)",
  read_rate: "Read rate (%)",
};
const RATE_COUNTS: Record<string, [string, string]> = {
  open_rate: ["unique_opens", "emails_sent"],
  click_rate: ["unique_clicks", "emails_sent"],
  delivery_rate: ["messages_delivered", "messages_sent"],
  read_rate: ["messages_read", "messages_delivered"],
};
export function ratio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
) {
  return numerator == null || denominator == null || denominator === 0
    ? null
    : Number(((100 * numerator) / denominator).toFixed(2));
}

/** Use the same approved counts for individual months and the selected range. */
export function communicationTotals(rows: ReadonlyArray<{ values: Record<string, number | null> }>) {
  const values: Record<string, number> = {};
  const keys = new Set(rows.flatMap((row) => Object.keys(row.values)));
  for (const key of keys) {
    if (Object.hasOwn(RATE_COUNTS, key)) continue;
    const counts = rows.map((row) => row.values[key]);
    if (counts.every((count): count is number => typeof count === "number" && Number.isFinite(count))) {
      values[key] = counts.reduce((sum, count) => sum + count, 0);
    }
  }
  for (const [key, [numerator, denominator]] of Object.entries(RATE_COUNTS)) {
    const value = ratio(values[numerator], values[denominator]);
    if (value != null) values[key] = value;
  }
  return values;
}

/** Sum counts across confirmed profiles, then compute weighted rates from the counts. */
export function communicationMonths(rows: CommunicationMonth[], now = new Date()): MonthValues[] {
  const groups = new Map<string, CommunicationMonth[]>();
  for (const row of rows) {
    if (row.month > lastCompleteMonth(now)) continue;
    const entries = groups.get(row.month) ?? [];
    entries.push(row);
    groups.set(row.month, entries);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, entries]) => ({ month, values: communicationTotals(entries), ranks: {}, approved: true }));
}

/** Monthly feeds cannot split a joining month into days; the joining month is After Alcor. */
export function splitCommunicationGrowth(rows: MonthValues[], startDate: string | null) {
  if (!startDate) return { before: [], after: [], unknown: rows };
  const start = startDate.slice(0, 7);
  return {
    before: rows.filter((r) => r.month.slice(0, 7) < start),
    after: rows.filter((r) => r.month.slice(0, 7) >= start),
    unknown: [],
  };
}
export function monthlyAverage(rows: MonthValues[], key: string) {
  const values = rows.map((r) => r.values[key]).filter((v): v is number => v != null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
export const communicationUplift = (before: MonthValues[], after: MonthValues[], key: string) =>
  pctChange(monthlyAverage(after, key), monthlyAverage(before, key));

export function sourceNameMatches(title: string, confirmedKeyword: string) {
  const normalize = (s: string) =>
    s
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const keyword = normalize(confirmedKeyword);
  return keyword.length >= 3 && normalize(title).includes(keyword);
}

const words = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "")
  .replace(/['’]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];

export function communicationScopeMatches(source: CommunicationSource, title: string, scope: string, confirmed: string[]) {
  const expected = words(scope).join(" ");
  if (expected.length < 3) return false;
  if (source === "outreachable") {
    const group = title.toLowerCase().replace(/^salesnurture/, "").replace(/\d+$/, "");
    const matches = [...new Set(confirmed)].filter((key) => words(group).join("") === words(key).join(""));
    return matches.length === 1 && matches[0] === scope;
  }
  const subject = ` ${words(title).join(" ")} `;
  const candidates = [...new Set(confirmed)].map((key) => ({ key, name: words(key).join(" ") }))
    .filter(({ name }) => name.length >= 3 && subject.includes(` ${name} `))
    .sort((a, b) => b.name.length - a.name.length);
  const winner = candidates[0];
  return winner?.key === scope && candidates[1]?.name.length !== winner.name.length;
}

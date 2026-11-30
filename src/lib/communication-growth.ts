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
const RATES = new Set(["open_rate", "click_rate", "delivery_rate", "read_rate"]);
export function ratio(
  numerator: number | null | undefined,
  denominator: number | null | undefined,
) {
  return numerator == null || denominator == null || denominator === 0
    ? null
    : Number(((100 * numerator) / denominator).toFixed(2));
}

/** Sum counts across confirmed profiles, then compute weighted rates from the counts. */
export function communicationMonths(rows: CommunicationMonth[], now = new Date()): MonthValues[] {
  const groups = new Map<string, Record<string, number>>();
  for (const row of rows) {
    if (row.month > lastCompleteMonth(now)) continue;
    const values = groups.get(row.month) ?? {};
    for (const [key, value] of Object.entries(row.values)) {
      if (!RATES.has(key) && value != null && Number.isFinite(value))
        values[key] = (values[key] ?? 0) + value;
    }
    groups.set(row.month, values);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, values]) => {
      const rates = {
        open_rate: ratio(values["unique_opens"], values["emails_sent"]),
        click_rate: ratio(values["unique_clicks"], values["emails_sent"]),
        delivery_rate: ratio(values["messages_delivered"], values["messages_sent"]),
        read_rate: ratio(values["messages_read"], values["messages_delivered"]),
      };
      for (const [key, value] of Object.entries(rates)) if (value != null) values[key] = value;
      return { month, values, ranks: {}, approved: true };
    });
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

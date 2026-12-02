export type ReportingRange = { from: string | null; to: string };
export type RangePreset =
  "1" | "yesterday" | "7" | "14" | "15" | "30" | "this" | "last" | "60" | "90" | "all";
export type GrowthRangePreset = Extract<RangePreset, "last" | "60" | "90" | "all">;
const dayMs = 86_400_000;
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export function istToday(now = new Date()) {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}
export const monthStart = (date: string) => date.slice(0, 7) + "-01";
export function plusDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}
export function plusMonths(date: string, months: number) {
  const value = new Date(monthStart(date));
  value.setUTCMonth(value.getUTCMonth() + months);
  return value.toISOString().slice(0, 10);
}
export const monthEnd = (date: string) => plusDays(plusMonths(date, 1), -1);
export function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function rangePreset(preset: RangePreset, today: string): ReportingRange {
  if (preset === "yesterday") {
    const yesterday = plusDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === "all") return { from: null, to: today };
  if (preset === "this") return { from: monthStart(today), to: today };
  if (preset === "last")
    return { from: plusMonths(today, -1), to: plusDays(monthStart(today), -1) };
  return { from: plusDays(today, 1 - Number(preset)), to: today };
}
export function initialReportingRange(today: string): ReportingRange {
  return rangePreset("last", today);
}
export function completedReportingRange(preset: GrowthRangePreset, today: string): ReportingRange {
  const last = initialReportingRange(today);
  return preset === "last" ? last : rangePreset(preset, last.to);
}
function dateLabel(date: string) {
  const parts = fmt.formatToParts(Date.parse(date));
  return ["day", "month", "year"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join(" ");
}
export function rangeLabel(range: ReportingRange) {
  if (!range.from) return "Since Start (All Time)";
  const end = dateLabel(range.to);
  if (range.from === range.to) return end + " · 1 day";
  const days = (Date.parse(range.to) - Date.parse(range.from)) / dayMs + 1;
  const wholeMonths = range.from === monthStart(range.from) && range.to === monthEnd(range.to);
  const months =
    (Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4))) * 12 +
    Number(range.to.slice(5, 7)) -
    Number(range.from.slice(5, 7)) +
    1;
  return (
    dateLabel(range.from) +
    " – " +
    end +
    " · " +
    (wholeMonths ? months + (months === 1 ? " month" : " months") : days + " days")
  );
}
export function includesDate(range: ReportingRange, date: string) {
  return (!range.from || date >= range.from) && date <= range.to;
}
export function includesMonth(range: ReportingRange, month: string) {
  return includesDate(range, month) && monthEnd(month) <= range.to;
}
export function reportingMonths(range: ReportingRange, earliest: string, partial = false) {
  const first = monthStart(range.from ?? earliest);
  const last = monthStart(range.to);
  const months: string[] = [];
  for (let month = first; month <= last; month = plusMonths(month, 1)) {
    if (partial || includesMonth(range, month)) months.push(month);
  }
  return months;
}

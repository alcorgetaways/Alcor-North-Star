import { previousMonthKey } from "@/lib/kpi";

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export function emailDelta(current: number | null, previous: number | null, type: string) {
  if (current == null || previous == null) return null;
  if (type === "percentage") return current - previous;
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Keep onboarding at the center of a continuous time axis, even with one-sided history. */
export function onboardingTimeDomain(first: number, end: number, marker: number | null): [number, number] {
  if (marker == null) return [first, end];
  const radius = Math.max(Math.abs(marker - first), Math.abs(end - marker));
  return [marker - radius, marker + radius];
}
export function buildEmailTimeline(
  months: string[],
  values: ReadonlyMap<string, number> | undefined,
  start: string | null,
  runningMonth: string,
) {
  const startMonth = start ? start.slice(0, 7) + "-01" : null;
  const before: number[] = [];
  const after: number[] = [];
  const beforeByOffset = new Map<number, number>();
  const afterByOffset = new Map<number, number>();
  const first = months[0]!;
  const last = months.at(-1)!;
  const end = new Date(last);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const startTime = start ? Date.parse(start) : NaN;
  const marker = Number.isFinite(startTime) ? startTime : null;
  const domain = onboardingTimeDomain(Date.parse(first), end.getTime(), marker);
  const difference = (a: string, b: string) =>
    (Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 +
    Number(a.slice(5, 7)) -
    Number(b.slice(5, 7));
  const splitMonth = start !== startMonth;
  const points = months.map((month) => {
    const value = values?.get(month) ?? null;
    const point = {
      date: splitMonth && month === startMonth && marker != null ? marker : Date.parse(month),
      before: null as number | null,
      after: null as number | null,
      other: null as number | null,
    };
    if (value == null) return point;
    if (!startMonth || (splitMonth && month === startMonth)) {
      point.other = value;
    } else if (month < startMonth) {
      point.before = value;
      if (month < runningMonth) {
        before.push(value);
        beforeByOffset.set(difference(previousMonthKey(startMonth), month), value);
      }
    } else {
      point.after = value;
      if (month < runningMonth) {
        after.push(value);
        afterByOffset.set(difference(month, startMonth) - Number(splitMonth), value);
      }
    }
    return point;
  });
  const matched = [...beforeByOffset].flatMap(([offset, value]) => {
    const counterpart = afterByOffset.get(offset);
    return counterpart == null ? [] : [{ before: value, after: counterpart }];
  });
  return {
    points,
    domain,
    marker,
    before: average(before),
    after: average(after),
    comparableBefore: average(matched.map((pair) => pair.before)),
    comparableAfter: average(matched.map((pair) => pair.after)),
    pairs: matched.length,
  };
}

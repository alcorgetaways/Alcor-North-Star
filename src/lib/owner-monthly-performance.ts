import { next12Months } from "@/lib/gbp";
import { previousMonthKey } from "@/lib/kpi";

/** Monthly counters need two adjacent, valid snapshots. Negative review corrections are not new reviews. */
export function monthlyIncrement(
  current: number | null | undefined,
  previous: number | null | undefined,
  allowLoss = false,
): number | null {
  if (
    current == null ||
    previous == null ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous) ||
    current < 0 ||
    previous < 0
  )
    return null;
  // Legacy counters default to zero. A transition to or from zero has an ambiguous baseline.
  if (current === 0 || previous === 0) return current === previous ? 0 : null;
  const delta = current - previous;
  return allowLoss ? delta : Math.max(0, delta);
}

export function sumReported(values: Array<number | null | undefined>): number | null {
  const valid = values.filter((value): value is number => value != null && Number.isFinite(value));
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) : null;
}

export function previousSnapshot<T extends { month: string }>(
  rows: T[],
  month: string,
): T | undefined {
  return rows.find((row) => row.month === previousMonthKey(month));
}

export function ownerTrendMonths(month: string) {
  let first = month;
  for (let i = 0; i < 11; i++) first = previousMonthKey(first);
  return next12Months(first);
}

export type GrowthMetric = {
  id: string;
  name: string;
  type?: string;
  unit?: string | null;
  values: ReadonlyMap<string, number>;
  compare?: boolean;
  aggregation?: "sum" | "average";
};

export function growthMetrics<T extends { month: string }>(
  rows: T[],
  fields: Array<{
    id: string;
    name: string;
    value: (row: T) => number | null | undefined;
    type?: string;
    unit?: string;
    compare?: boolean;
    aggregation?: NonNullable<GrowthMetric["aggregation"]>;
  }>,
): GrowthMetric[] {
  return fields.map(({ value, ...field }) => {
    const values = new Map<string, number>();
    for (const row of rows) {
      const result = value(row);
      if (result != null && Number.isFinite(result)) values.set(row.month, result);
    }
    return { ...field, values };
  });
}

export function summarizeGrowthMetric(metric: GrowthMetric, months: string[]) {
  const reported = months.flatMap((month) => {
    const value = metric.values.get(month);
    return value == null ? [] : [value];
  });
  if (!reported.length) return null;
  const total = reported.reduce((sum, value) => sum + value, 0);
  return metric.aggregation === "average" ? total / reported.length : total;
}

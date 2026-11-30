import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { int } from "@/lib/format";
import { monthLabel } from "@/lib/kpi";
import type { InfluencerCreator } from "@/lib/influencer-report";

type VisitPoint = { month: string; label: string; visits: number };

function monthKey(date: string) {
  return date.slice(0, 7);
}

function nextMonth(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

function progressPoints(creators: InfluencerCreator[], month: string, asOf: string): VisitPoint[] {
  const countsByMonth = new Map<string, number>();
  const completed = creators.filter((creator) => creator.visit_completed);
  const datedVisits = creators.filter(
    (creator) =>
      creator.visit_completed &&
      /^\d{4}-\d{2}-\d{2}$/.test(creator.stay_end) &&
      creator.stay_end <= asOf,
  );

  for (const creator of datedVisits) {
    const key = monthKey(creator.stay_end);
    countsByMonth.set(key, (countsByMonth.get(key) ?? 0) + 1);
  }

  const endMonth = monthKey(month);
  const knownMonths = [...countsByMonth.keys()].filter((key) => key <= endMonth).sort();
  if (knownMonths.length === 0) {
    return completed.length === 0
      ? [{ month: endMonth, label: monthLabel(month), visits: 0 }]
      : [];
  }

  const points: VisitPoint[] = [];
  let cursor = knownMonths[0] ?? endMonth;
  let cumulative = 0;
  while (cursor <= endMonth) {
    cumulative += countsByMonth.get(cursor) ?? 0;
    points.push({ month: cursor, label: monthLabel(`${cursor}-01`), visits: cumulative });
    cursor = nextMonth(cursor);
  }
  return points;
}

export function InfluencerVisitProgressChart({
  creators,
  month,
  asOf,
  goal,
}: {
  creators: InfluencerCreator[];
  month: string;
  asOf: string;
  goal: number | null;
}) {
  const data = progressPoints(creators, month, asOf);
  const hasDatedVisits = creators.some(
    (creator) => creator.visit_completed && /^\d{4}-\d{2}-\d{2}$/.test(creator.stay_end) && creator.stay_end <= asOf,
  );
  const max = Math.max(goal ?? 0, ...data.map((point) => point.visits), 1);

  return (
    <section className="card-surface min-w-0 space-y-3 p-4 sm:p-6">
      <div>
        <h3 className="font-display text-xl font-medium text-primary">
          Visits completed vs programme goal
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Programme-to-date completed visits, grouped by the creator stay date.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-teal-700" /> Visits completed
        </span>
        {goal != null ? (
          <span className="inline-flex items-center gap-2">
            <span className="w-7 border-t-2 border-dashed border-[var(--gold)]" /> Goal · {int(goal)} visits
          </span>
        ) : null}
      </div>
      <div className="h-[250px] min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 14, right: 18, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
            <YAxis
              allowDecimals={false}
              domain={[0, max]}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12 }}
            />
            <Tooltip
              formatter={(value) => [int(typeof value === "number" ? value : null), "Visits completed"]}
              labelFormatter={(label) => String(label)}
            />
            {goal != null ? (
              <ReferenceLine
                y={goal}
                stroke="var(--gold)"
                strokeDasharray="7 6"
                label={{ value: `Goal ${int(goal)}`, position: "insideTopRight", fill: "var(--gold)" }}
              />
            ) : null}
            <Line
              type="monotone"
              dataKey="visits"
              name="Visits completed"
              stroke="var(--chart-1)"
              strokeWidth={3}
              dot={{ r: 4 }}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm text-foreground">
        {goal == null
          ? "Visit goal is not set in this report."
          : hasDatedVisits
            ? `Goal: ${int(goal)} visits · ${int(data[data.length - 1]?.visits)} completed to date.`
            : "Awaiting a reported creator visit with a stay date."}
      </p>
    </section>
  );
}

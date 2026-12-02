import { useMemo } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { inr, int } from "@/lib/format";
import { onboardingTimeDomain } from "@/lib/email-performance";
import { weekLabel } from "@/lib/kpi";

type Week = { week_start: string; leads: number; cost_per_lead: number | null };

/** Weekly leads (bars) with cost per lead (line). Same approved weekly rows as before. */
export function OwnerAdsChart({ weeks, start, limit = 12 }: { weeks: Week[]; start: string | null; limit?: number }) {
  const data = useMemo(
    () =>
      [...weeks]
        .sort((a, b) => a.week_start.localeCompare(b.week_start))
        .slice(-limit)
        .map((w) => ({
          date: Date.parse(w.week_start),
          leads: Number(w.leads || 0),
          cpl: w.cost_per_lead != null && Number(w.cost_per_lead) > 0 ? Number(w.cost_per_lead) : null,
        })),
    [weeks, limit],
  );
  const marker = start && Number.isFinite(Date.parse(start)) ? Date.parse(start) : null;
  const weekMillis = 7 * 24 * 60 * 60 * 1000;
  const first = data[0]?.date ?? marker ?? 0;
  const last = data.at(-1)?.date ?? first;
  const domain = onboardingTimeDomain(first - weekMillis / 2, last + weekMillis / 2, marker);
  const formatWeek = (date: number) => weekLabel(new Date(date).toISOString().slice(0, 10)).split(" – ")[0] ?? "";
  return (
    <div className="relative h-64 w-full">
      {marker != null ? (
        <div className="pointer-events-none absolute inset-y-0 left-8 right-[60px] z-10 grid grid-cols-2 items-center text-center text-xs text-muted-foreground">
          <span>{data.some((point) => point.date < marker) ? null : "No data before onboarding"}</span>
          <span>{data.some((point) => point.date >= marker) ? null : "No data after onboarding"}</span>
        </div>
      ) : null}
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" type="number" domain={domain} ticks={data.map(({ date }) => date)} tickFormatter={formatWeek} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="l" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
          <YAxis yAxisId="c" orientation="right" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => inr(v)} />
          <Tooltip
            labelFormatter={formatWeek}
            formatter={(v: number, name: string) => (name === "Cost / lead" ? inr(v) : int(v))}
            contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", background: "var(--popover)", fontSize: 12 }}
          />
          {marker != null ? <ReferenceLine yAxisId="l" x={marker} stroke="#166256" strokeDasharray="5 4" label="Onboarding" /> : null}
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="l" dataKey="leads" name="Leads" barSize={16} fill="var(--chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line yAxisId="c" dataKey="cpl" name="Cost / lead" stroke="var(--gold)" strokeWidth={2} dot={{ r: 2.5 }} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

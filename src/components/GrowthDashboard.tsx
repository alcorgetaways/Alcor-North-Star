import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { Activity, CalendarDays, Eye, MousePointer2, Phone, Send, Star, Users } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { monthEnd, plusMonths, reportingMonths } from "@/lib/reporting-range";
import { buildEmailTimeline, emailDelta } from "@/lib/email-performance";
import { formatAdsCurrency, formatAdsDecimal } from "@/lib/google-ads-export";
import { inr } from "@/lib/format";
import { monthKey, monthLabel } from "@/lib/kpi";
import {
  ownerTrendMonths,
  summarizeGrowthMetric,
  type GrowthMetric,
} from "@/lib/owner-monthly-performance";

const visualBefore = "#9298a5";
const visualAfter = "#08705c";
const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const shortMonth = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});
const dateLabel = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function format(value: number | null, metric: GrowthMetric) {
  if (value == null) return "—";
  if (metric.type === "currency-precise") return formatAdsCurrency(value);
  if (metric.type === "decimal-precise") return formatAdsDecimal(value);
  if (metric.type === "currency") return inr(value);
  if (metric.type === "signed") return (value > 0 ? "+" : "") + number.format(value);
  const suffix =
    metric.type === "percentage"
      ? "%"
      : metric.unit === "minutes"
        ? " min"
        : metric.unit === "stars"
          ? " / 5"
          : "";
  return number.format(value) + suffix;
}

function metricIcon(name: string) {
  if (/views|visibility/i.test(name)) return Eye;
  if (/call/i.test(name)) return Phone;
  if (/click|interact|engagement/i.test(name)) return MousePointer2;
  if (/review|rating/i.test(name)) return Star;
  if (/follower|lead|audience/i.test(name)) return Users;
  if (/send|sent|post|campaign/i.test(name)) return Send;
  return Activity;
}

export function GrowthDashboard({
  title,
  icon,
  month,
  start,
  actions,
  metrics,
  primary = metrics,
  showChart = true,
  weekly = false,
  compactCards = false,
  cardValues,
  cardDetails,
  cardIndicators,
  missingCardValue,
  status,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  month: string;
  start: string | null;
  actions: ReactNode;
  metrics: GrowthMetric[];
  primary?: GrowthMetric[];
  showChart?: boolean;
  weekly?: boolean;
  summary?: ReactNode;
  compactCards?: boolean;
  cardValues?: ReadonlyMap<string, number | null>;
  cardDetails?: ReadonlyMap<string, ReactNode>;
  cardIndicators?: ReadonlyMap<string, ReactNode>;
  missingCardValue?: string;
  status?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selection, setSelection] = useState("");
  const scope = useGrowthRange();
  const runningMonth = monthKey();
  const latestCompletedMonth = plusMonths(runningMonth, -1);
  const allMonths = [...new Set(metrics.flatMap((metric) => [...metric.values.keys()]))]
    .filter((period) => period <= latestCompletedMonth)
    .sort();
  const earliest = allMonths[0] ?? month;
  const rangeMonths = scope
    ? reportingMonths(scope.range, earliest, weekly)
    : ownerTrendMonths(month);
  const chartMonths = allMonths.length
    ? reportingMonths({ from: earliest, to: monthEnd(allMonths.at(-1) ?? earliest) }, earliest)
    : [];
  const displayMonth = !showChart
    ? month
    : ((scope
        ? [...rangeMonths]
            .reverse()
            .find((period) => primary.some((metric) => metric.values.has(period)))
        : undefined) ?? rangeMonths.at(-1));
  const available = metrics.filter((metric) =>
    chartMonths.some((period) => metric.values.has(period)),
  );
  const selected = available.find((metric) => metric.id === selection) ?? available[0];
  const reportedMonths = chartMonths.filter((period) => selected?.values.has(period));
  const series = buildEmailTimeline(
    chartMonths.length ? chartMonths : rangeMonths.length ? rangeMonths : [month],
    selected?.values,
    start,
    runningMonth,
  );
  const change =
    selected && selected.compare !== false
      ? emailDelta(series.comparableAfter, series.comparableBefore, selected.type ?? "")
      : null;
  const describeChange = (value: number, metric: GrowthMetric) =>
    (value > 0 ? "+" : "") + number.format(value) + (metric.type === "percentage" ? " pp" : "%");
  const display = (value: number | null) => (selected ? format(value, selected) : "—");

  return (
    <section aria-labelledby={id + "-heading"} className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span
            className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-800 shadow-sm sm:size-14 [&_svg]:size-6"
            aria-hidden="true"
          >
            {icon}
          </span>
          <div>
            <h2
              id={id + "-heading"}
              className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
            >
              {title}
            </h2>
          </div>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>
      </header>
      {scope && showChart && !weekly && !rangeMonths.length ? (
        <p className="text-sm text-muted-foreground">
          KPI data is available by calendar month. Choose a range that includes a full month to see
          its figures.
        </p>
      ) : null}
      {primary.length ? (
        <TooltipProvider delayDuration={180}>
          <div
            className={
              compactCards
                ? "grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(var(--growth-columns),minmax(0,1fr))]"
                : primary.length === 5
                ? "grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5"
                : "grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-[repeat(var(--growth-columns),minmax(0,1fr))]"
            }
            style={{ "--growth-columns": compactCards ? primary.length : Math.min(primary.length, 4) } as CSSProperties}
          >
          {primary.map((metric) => {
            const Icon = metricIcon(metric.name);
            const aggregate = scope && showChart && metric.aggregation;
            const value = cardValues
              ? (cardValues.get(metric.id) ?? null)
              : aggregate
                ? summarizeGrowthMetric(metric, rangeMonths)
                : displayMonth
                  ? (metric.values.get(displayMonth) ?? null)
                  : null;
            const previousMonth = displayMonth ? plusMonths(displayMonth, -1) : undefined;
            const previous =
              previousMonth && rangeMonths.includes(previousMonth)
                ? (metric.values.get(previousMonth) ?? null)
                : null;
            const delta =
              !cardValues && displayMonth && displayMonth < runningMonth && metric.compare !== false
                ? emailDelta(
                    displayMonth ? (metric.values.get(displayMonth) ?? null) : null,
                    previous,
                    metric.type ?? "",
                  )
                : null;
            const cardDetail = cardDetails?.get(metric.id);
            const cardIndicator = cardIndicators?.get(metric.id);
            const cardText = value == null && missingCardValue ? missingCardValue : format(value, metric);
            return (
              <Tooltip key={metric.id}>
                <TooltipTrigger asChild>
                  <article
                    tabIndex={cardDetail ? 0 : undefined}
                    aria-label={cardDetail ? `${metric.name}: ${cardText}. Hover or focus for details.` : undefined}
                    className={
                      "flex min-w-0 items-center rounded-2xl border-l-4 border-teal-700 bg-card shadow-md " +
                      (compactCards ? "gap-2 px-2.5 py-3" : "gap-3 px-3 py-4 sm:px-4") +
                      (cardDetail ? " cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" : "")
                    }
                  >
                    <span className={`flex shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800 ${compactCards ? "size-7" : "size-9 sm:size-10"}`}>
                      <Icon className={compactCards ? "size-4" : "size-5"} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={`break-words font-medium leading-tight ${compactCards ? "text-xs" : "text-sm"}`}>{metric.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 has-[.audience-gain]:text-emerald-700 has-[.audience-loss]:text-red-700">
                        <p className={value == null && missingCardValue ? "text-sm font-medium text-muted-foreground" : compactCards ? "min-w-0 max-w-full [overflow-wrap:anywhere] text-lg font-bold leading-tight tabular-nums" : "break-words text-2xl font-bold leading-none tabular-nums sm:text-3xl"}>
                          {cardText}
                        </p>
                        {cardIndicator}
                        {delta != null ? (
                          <span
                            title="Change between adjacent reporting months in this range"
                            className={
                              "rounded-full px-2 py-1 text-xs font-semibold " +
                              (delta > 0
                                ? "bg-emerald-100 text-emerald-900"
                                : delta < 0
                                  ? "bg-red-100 text-red-900"
                                  : "bg-muted text-muted-foreground")
                            }
                          >
                            {describeChange(delta, metric)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </article>
                </TooltipTrigger>
                {cardDetail ? (
                  <TooltipContent side="top" align="center" className="max-w-sm border border-border bg-popover p-0 text-popover-foreground shadow-xl">
                    {cardDetail}
                  </TooltipContent>
                ) : null}
              </Tooltip>
            );
          })}
          </div>
        </TooltipProvider>
      ) : null}
      <div
        hidden={!showChart}
        className="min-w-0 space-y-4 rounded-[1.25rem] bg-card p-4 shadow-md sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold tracking-tight sm:text-xl">
              Performance before and after onboarding
            </h3>
            <p className="text-xs text-muted-foreground">
              Full historical timeline before and after onboarding with Alcor North Star.
              {reportedMonths.length ? (
                <span className="block">
                  {monthLabel(reportedMonths[0])}
                  {reportedMonths.length > 1 ? " – " + monthLabel(reportedMonths.at(-1)) : " · One approved month"}
                </span>
              ) : null}
            </p>
          </div>
          {selected ? (
            <Select value={selected.id} onValueChange={setSelection}>
              <SelectTrigger
                aria-label="Performance metric"
                className="w-full rounded-full sm:w-52"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {available.map((metric) => (
                  <SelectItem key={metric.id} value={metric.id}>
                    {metric.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        {selected ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                <span className="inline-flex items-center gap-1.5">
                  <i className="size-2.5 rounded-full" style={{ background: visualBefore }} />
                  Before onboarding
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="size-2.5 rounded-full" style={{ background: visualAfter }} />
                  After onboarding
                </span>
              </div>
              {series.marker == null ? (
                <span className="text-muted-foreground">
                  {start
                    ? "Onboarded to Alcor North Star · " + dateLabel.format(Date.parse(start))
                    : "Onboarding date unavailable"}
                </span>
              ) : null}
            </div>
            <div className={series.marker == null ? "min-w-0" : "relative min-w-0 pt-10"}>
              {series.marker != null && start ? (
                <span
                  className="absolute top-0 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm"
                  style={{ left: "calc(50% + 26px)" }}
                  title={dateLabel.format(Date.parse(start))}
                >
                  <CalendarDays className="size-3.5" aria-hidden="true" />
                  Onboarded to Alcor North Star
                  <span className="sr-only"> · {dateLabel.format(Date.parse(start))}</span>
                </span>
              ) : null}
              <div className="relative h-56 min-w-0 sm:h-72" aria-label={selected.name + " by month"}>
                {series.marker != null ? (
                  <div className="pointer-events-none absolute inset-y-0 left-[66px] right-[14px] z-10 grid grid-cols-2 items-center text-center text-xs text-muted-foreground">
                    <span>{series.before == null ? "No data before onboarding" : null}</span>
                    <span>{series.after == null ? "No data after onboarding" : null}</span>
                  </div>
                ) : null}
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={series.points}
                    margin={{ top: 8, right: 14, left: 0, bottom: 4 }}
                    accessibilityLayer
                  >
                    <defs>
                      <linearGradient id={id + "-before"} x2="0" y2="1">
                        <stop stopColor={visualBefore} stopOpacity={0.25} />
                        <stop offset="100%" stopColor={visualBefore} stopOpacity={0.03} />
                      </linearGradient>
                      <linearGradient id={id + "-after"} x2="0" y2="1">
                        <stop stopColor="#45d498" stopOpacity={0.42} />
                        <stop offset="100%" stopColor="#45d498" stopOpacity={0.04} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis
                      dataKey="date"
                      type="number"
                      scale="time"
                      domain={series.domain}
                      ticks={series.points.map((point) => point.date)}
                      interval="preserveStartEnd"
                      minTickGap={12}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11 }}
                      tickFormatter={(value) => shortMonth.format(value)}
                    />
                    <YAxis
                      width={66}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11 }}
                      tickFormatter={display}
                      domain={[
                        (min: number) => (Number.isFinite(min) ? Math.min(0, min) : 0),
                        "auto",
                      ]}
                    />
                    <ChartTooltip
                      isAnimationActive={false}
                      labelFormatter={(value) =>
                        monthLabel(new Date(Number(value)).toISOString().slice(0, 10))
                      }
                      formatter={(value, name) => [display(Number(value)), String(name)]}
                    />
                    <Area
                      dataKey="before"
                      name="Before onboarding"
                      type="monotone"
                      connectNulls={false}
                      stroke={visualBefore}
                      strokeWidth={2.5}
                      fill={"url(#" + id + "-before)"}
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                    <Area
                      dataKey="after"
                      name="After onboarding"
                      type="monotone"
                      connectNulls={false}
                      stroke={visualAfter}
                      strokeWidth={2.5}
                      fill={"url(#" + id + "-after)"}
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                    <Area
                      dataKey="other"
                      name={start ? "Onboarding month" : "Onboarding date unavailable"}
                      type="monotone"
                      connectNulls={false}
                      stroke={visualBefore}
                      fill="none"
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                    {series.marker != null ? (
                      <ReferenceLine x={series.marker} stroke="#166256" strokeDasharray="5 4" />
                    ) : null}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:mx-auto sm:max-w-xl sm:gap-3">
              <p className="rounded-xl bg-muted/60 p-2.5 text-xs">
                <span className="block font-medium">Before onboarding · monthly average</span>
                <strong className="mt-1 block text-lg tabular-nums">
                  {display(series.before)}
                </strong>
              </p>
              <p className="rounded-xl bg-emerald-50 p-2.5 text-xs text-emerald-950">
                <span className="block font-medium">After onboarding · monthly average</span>
                <strong className="mt-1 block text-lg tabular-nums">{display(series.after)}</strong>
              </p>
            </div>
            {change != null && selected ? (
              <p className="text-xs text-muted-foreground">
                {describeChange(change, selected)} across {series.pairs} matched completed{" "}
                {series.pairs === 1 ? "month" : "months"}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">No approved performance history is available.</p>
            {start ? (
              <div className="grid min-h-40 grid-cols-2 items-center divide-x rounded-lg border text-center text-xs text-muted-foreground">
                <span className="p-3">No data before onboarding</span>
                <span className="p-3">No data after onboarding</span>
              </div>
            ) : null}
          </>
        )}
        {status}
      </div>
      {!showChart ? status : null}
      {children}
    </section>
  );
}

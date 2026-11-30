import { useState, type ReactNode } from "react";
import { BarChart3, Building2, Globe, Megaphone, MessageCircle } from "lucide-react";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { includesDate, includesMonth, monthEnd, plusDays } from "@/lib/reporting-range";
import { GrowthDashboard } from "@/components/GrowthDashboard";
import { growthMetrics } from "@/lib/owner-monthly-performance";
import { OwnerAdsChart } from "@/components/OwnerAdsChart";
import { OwnerMonthlyTable } from "@/components/OwnerMonthlyTable";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useGrowthPipeline } from "@/hooks/use-growth-pipeline";
import {
  formatAdsCurrency,
  formatAdsDecimal,
  googleAdsMetrics,
  googleAdsRange,
  sumAdsTotals,
  type GoogleAdsExport,
} from "@/lib/google-ads-export";
import { inr, int } from "@/lib/format";
import { monthLabel } from "@/lib/kpi";
import { ownerAdsMain } from "@/lib/main-kpis";
import { sumReported } from "@/lib/owner-monthly-performance";

export function GrowthDetails({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="min-w-0 rounded-2xl bg-card p-4 shadow-sm">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <div className="mt-3 min-w-0">{children}</div>
    </details>
  );
}

export type GrowthRecord = {
  month: string;
  channel: string;
  metrics: Record<string, number | null | undefined>;
};
export type GrowthField = {
  id: string;
  name: string;
  type?: string;
  primary?: boolean;
  aggregation?: "sum" | "average";
};
type Props = { clientId: string; month: string; actions: ReactNode };

function ChannelSelect({
  channels,
  channel,
  onChange,
}: {
  channels: string[];
  channel: string;
  onChange: (value: string) => void;
}) {
  return channels.length > 1 ? (
    <Select value={channel} onValueChange={onChange}>
      <SelectTrigger className="w-full rounded-full sm:w-40" aria-label="Channel">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {channels.map((item) => (
          <SelectItem key={item} value={item}>
            {item}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ) : null;
}

function MonthlyRows({ rows, fields }: { rows: GrowthRecord[]; fields: GrowthField[] }) {
  return (
    <OwnerMonthlyTable
      rows={[...rows]
        .sort((a, b) => b.month.localeCompare(a.month))
        .map((row, index) => ({ ...row, rowId: row.month + "-" + index }))}
      rowKey={(row) => row.rowId}
      columns={[
        { key: "month", header: "Month", render: (row) => monthLabel(row.month) },
        ...fields.map(({ id, name, type }) => ({
          key: id,
          header: name,
          align: "right" as const,
          render: (row: GrowthRecord) => {
            const value = row.metrics[id];
            if (value == null || !Number.isFinite(value)) return "—";
            if (type === "currency-precise") return formatAdsCurrency(value);
            if (type === "decimal-precise") return formatAdsDecimal(value);
            return type === "currency"
              ? inr(value)
              : value.toLocaleString("en-IN") + (type === "percentage" ? "%" : "");
          },
        })),
      ]}
    />
  );
}

export function OwnerRecordGrowth({
  clientId,
  month,
  actions,
  code,
  title,
  rows,
  fields,
}: Props & {
  code: string;
  title: string;
  rows: GrowthRecord[];
  fields: GrowthField[];
}) {
  const scope = useGrowthRange();
  const [selection, setSelection] = useState("");
  const channels = [...new Set(rows.map((row) => row.channel).filter(Boolean))];
  const channel = channels.includes(selection) ? selection : (channels[0] ?? "");
  const scoped = rows.filter((row) => row.channel === channel);
  const visible = scope ? scoped.filter((row) => includesMonth(scope.range, row.month)) : scoped;
  // An ambiguous month must not silently pick or sum separate records.
  const counts = new Map<string, number>();
  for (const row of scoped) counts.set(row.month, (counts.get(row.month) ?? 0) + 1);
  const unique = scoped.filter((row) => counts.get(row.month) === 1);
  const metrics = growthMetrics(
    unique,
    fields.map((field) => ({ ...field, value: (row: GrowthRecord) => row.metrics[field.id] })),
  );
  const primary = fields.some((field) => field.primary)
    ? metrics.filter((metric) => fields.find((field) => field.id === metric.id)?.primary)
    : metrics.filter((metric) => metric.values.size).slice(0, 4);
  const pipeline = useGrowthPipeline(clientId, code);
  const Icon =
    code === "ota"
      ? Building2
      : code === "website_seo"
        ? Globe
        : code === "whatsapp"
          ? MessageCircle
          : Megaphone;
  return (
    <GrowthDashboard
      title={title}
      subtitle="Approved monthly performance before and after onboarding with Alcor North Star."
      icon={<Icon />}
      month={month}
      start={pipeline.data?.start ?? null}
      metrics={metrics}
      primary={primary}
      actions={
        <>
          {actions}
          <ChannelSelect channels={channels} channel={channel} onChange={setSelection} />
        </>
      }
      status={
        pipeline.isError ? (
          <p role="alert" className="text-xs text-destructive">
            The onboarding date could not be loaded.
          </p>
        ) : null
      }
    >
      {visible.length ? (
        <GrowthDetails title="Monthly breakdown">
          <MonthlyRows rows={visible} fields={fields} />
        </GrowthDetails>
      ) : null}
    </GrowthDashboard>
  );
}

type AdWeek = {
  week_start: string;
  channel: string;
  ad_spend: number;
  leads: number;
  campaigns_live: number;
  cost_per_lead: number | null;
};
const adFields = [
  { id: "campaigns", name: "Live ads" },
  { id: "spend", name: "Ad spend", type: "currency" },
  { id: "leads", name: "Leads" },
  { id: "cpl", name: "Cost per lead", type: "currency" },
];

const googleFields = [
  { id: "clicks", name: "Clicks" },
  { id: "impressions", name: "Impressions" },
  { id: "conversions", name: "Conversions", type: "decimal-precise" },
  { id: "spend", name: "Ad spend", type: "currency-precise" },
  { id: "cpa", name: "Cost per conversion", type: "currency-precise" },
];

export function OwnerAdsGrowth({
  clientId,
  month,
  actions,
  weeks,
  googleExports = [],
}: Props & { weeks: AdWeek[]; googleExports?: GoogleAdsExport[] | undefined }) {
  const scope = useGrowthRange();
  const [selection, setSelection] = useState("");
  const pipeline = useGrowthPipeline(clientId, "performance_marketing");
  const nameOf = (channel: string) =>
    channel === "google" ? "Google Ads" : channel === "meta" ? "Meta Ads" : channel;
  const channels = [
    ...new Set([...weeks.map((row) => nameOf(row.channel ?? "google")), "Google Ads"]),
  ];
  const channel = channels.includes(selection) ? selection : (channels[0] ?? "");
  const channelWeeks = weeks.filter((row) => nameOf(row.channel ?? "google") === channel);
  const scoped = scope
    ? channelWeeks.filter(
        (row) =>
          includesDate(scope.range, row.week_start) &&
          includesDate(scope.range, plusDays(row.week_start, 6)),
      )
    : channelWeeks;
  const adMonths = (weeks: AdWeek[]) => {
    const byMonth = new Map<string, AdWeek[]>();
    for (const row of weeks) {
      const key = row.week_start.slice(0, 7) + "-01";
      const period = byMonth.get(key) ?? [];
      period.push(row);
      byMonth.set(key, period);
    }
    return [...byMonth].map(([period, weeks]) => {
      const kpis = ownerAdsMain(weeks);
      return {
        month: period,
        channel,
        metrics: Object.fromEntries(adFields.map((field, index) => [field.id, kpis[index]?.value])),
      };
    });
  };
  const rows = adMonths(scoped);
  const metrics = growthMetrics(
    adMonths(channelWeeks),
    adFields.map((field) => ({
      ...field,
      value: (row: GrowthRecord) => row.metrics[field.id],
      compare: false,
    })),
  );
  const spend = sumReported(scoped.map((row) => row.ad_spend));
  const leads = sumReported(scoped.map((row) => row.leads));
  const selectedKpis = ownerAdsMain(scoped);
  const cardValues = new Map(
    adFields.map((field, index) => [field.id, selectedKpis[index]?.value ?? null]),
  );
  const controls = (
    <>
      {actions}
      <ChannelSelect channels={channels} channel={channel} onChange={setSelection} />
    </>
  );
  const range = scope?.range ?? { from: month, to: monthEnd(month) };
  const verified = channel === "Google Ads" ? googleAdsRange(googleExports, range) : [];
  if (channel === "Google Ads") {
    const totals = googleAdsMetrics(sumAdsTotals(verified.map((row) => row.totals)));
    const rows = verified.map((row) => ({
      month: row.month,
      channel,
      metrics: googleAdsMetrics(row.totals),
    }));
    const history = googleExports.map((row) => ({
      month: row.month,
      metrics: googleAdsMetrics(row.accountTotal),
    }));
    const sourceMetrics = growthMetrics(
      history,
      googleFields.map((field) => ({
        ...field,
        value: (row) => row.metrics[field.id as keyof typeof totals],
        compare: false,
      })),
    );
    return (
      <GrowthDashboard
        title={channel}
        weekly
        icon={<BarChart3 />}
        month={month}
        start={pipeline.data?.start ?? null}
        actions={controls}
        metrics={sourceMetrics}
        cardValues={new Map(verified.length ? Object.entries(totals) : [])}
      >
        <p className="text-sm text-muted-foreground">
          {verified.length
            ? `Verified Google Ads data for ${verified.map((row) => monthLabel(row.month)).join(", ")} within the selected dates.`
            : "Verified Google Ads figures are unavailable for the selected dates."}
        </p>
        {rows.length ? (
          <GrowthDetails title="Google Ads breakdown">
            <MonthlyRows rows={rows} fields={googleFields} />
          </GrowthDetails>
        ) : null}
        {scoped.length ? (
          <GrowthDetails title="Staff-reported weekly leads and cost per lead">
            <OwnerAdsChart weeks={scoped} />
          </GrowthDetails>
        ) : null}
      </GrowthDashboard>
    );
  }
  return (
    <GrowthDashboard
      title={channel || "Performance Marketing"}
      subtitle="Approved reporting weeks fully within the selected dates, grouped by their starting month."
      weekly
      icon={<BarChart3 />}
      month={month}
      start={pipeline.data?.start ?? null}
      metrics={metrics}
      cardValues={cardValues}
      actions={controls}
      summary={
        scoped.length
          ? `Selected reporting weeks: ${inr(spend)} spent · ${int(leads)} leads · ${scoped.length} reporting weeks`
          : null
      }
      status={
        pipeline.isError ? (
          <p role="alert" className="text-xs text-destructive">
            The onboarding date could not be loaded.
          </p>
        ) : null
      }
    >
      {scoped.length ? (
        <GrowthDetails title="Weekly leads and cost per lead">
          <OwnerAdsChart weeks={scoped} />
        </GrowthDetails>
      ) : null}
      {rows.length ? (
        <GrowthDetails title="Monthly breakdown">
          <MonthlyRows rows={rows} fields={adFields} />
        </GrowthDetails>
      ) : null}
    </GrowthDashboard>
  );
}

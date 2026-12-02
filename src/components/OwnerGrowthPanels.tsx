import { useState, type ReactNode } from "react";
import { BarChart3, Building2, Globe, Megaphone, MessageCircle } from "lucide-react";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { includesDate, includesMonth, monthEnd, plusDays, reportingMonths } from "@/lib/reporting-range";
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
  type GoogleAdsExport,
} from "@/lib/google-ads-export";
import { inr } from "@/lib/format";
import { monthLabel } from "@/lib/kpi";
import { ownerAdsMain } from "@/lib/main-kpis";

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

export const otaGrowthFields: GrowthField[] = [
  { id: "bookings", name: "Bookings", primary: true, aggregation: "sum" },
  { id: "revenue", name: "Revenue", type: "currency", primary: true, aggregation: "sum" },
  { id: "conversion_rate", name: "Conversion rate", type: "percentage", primary: true, aggregation: "average" },
  { id: "ranking", name: "Average ranking", primary: true, aggregation: "average" },
  { id: "live_channels", name: "Live channels" },
  { id: "content_score", name: "Content score" },
  { id: "reputation_score", name: "Reputation" },
];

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

export type OwnerAdsSource = "google_ads" | "meta_ads";
export type OwnerAdsSourceRow = { month: string; values: Record<string, number | null> };

export function OwnerAdsGrowth({
  clientId,
  month,
  actions,
  weeks,
  googleExports = [],
  approvedAds,
}: Props & {
  weeks: AdWeek[];
  googleExports?: GoogleAdsExport[] | undefined;
  approvedAds?: Record<OwnerAdsSource, OwnerAdsSourceRow[]> | undefined;
}) {
  const scope = useGrowthRange();
  const [selection, setSelection] = useState("");
  const pipeline = useGrowthPipeline(clientId, "performance_marketing");
  const channels = ["Google Ads", "Meta Ads"];
  const channel = selection === "Meta Ads" ? "Meta Ads" : "Google Ads";
  const adsSource = channel === "Google Ads" ? "google_ads" : "meta_ads";
  const sourceMonthly: GrowthRecord[] = (() => {
    const byMonth = new Map<string, Record<string, number | null>>();
    for (const row of approvedAds?.[adsSource] ?? []) {
      const values = byMonth.get(row.month) ?? {};
      for (const [key, value] of Object.entries(row.values ?? {})) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          values[key] = null;
        } else if (values[key] !== null) {
          values[key] = (values[key] ?? 0) + value;
        }
      }
      byMonth.set(row.month, values);
    }
    return [...byMonth].sort(([a], [b]) => a.localeCompare(b)).map(([period, values]) => {
      const conversions = values["conversions"];
      const leads = values["leads"];
      return {
        month: period,
        channel,
        metrics: {
          ...values,
          cpa: conversions && conversions > 0 && values["spend"] != null ? values["spend"] / conversions : null,
          cost_per_lead: leads && leads > 0 && values["lead_spend"] != null ? values["lead_spend"] / leads : null,
        },
      };
    });
  })();
  const channelWeeks = weeks.filter((row) => (row.channel ?? "google") === (adsSource === "google_ads" ? "google" : "meta"));
  const range = scope?.range ?? { from: month, to: monthEnd(month) };
  const scoped = channelWeeks.filter((row) =>
    includesDate(range, row.week_start) && includesDate(range, plusDays(row.week_start, 6)),
  );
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
  const liveAds = { id: "campaigns", name: "Live ads", values: new Map<string, number>() };
  const campaigns = ownerAdsMain(scoped)[0]?.value ?? null;
  const weeklyBreakdown = scoped.length ? (
    <GrowthDetails title="Staff-reported weekly leads and cost per lead">
      <OwnerAdsChart weeks={scoped} start={pipeline.data?.start ?? null} />
      <MonthlyRows rows={adMonths(scoped)} fields={adFields} />
    </GrowthDetails>
  ) : null;
  const controls = (
    <>
      {actions}
      <ChannelSelect channels={channels} channel={channel} onChange={setSelection} />
    </>
  );
  const earliestMonth = [
    ...channelWeeks.map((row) => row.week_start),
    ...sourceMonthly.map((row) => row.month),
    ...(channel === "Google Ads" ? googleExports.map((row) => row.month) : []),
  ].sort()[0] ?? month;
  const requestedMonths = reportingMonths(range, earliestMonth, true);
  const coversRange = (available: GrowthRecord[]) =>
    requestedMonths.length > 0 &&
    requestedMonths.every((period) => available.some((row) => row.month === period));
  const sumComplete = (values: Array<number | null | undefined>) =>
    values.length && values.every((value): value is number => typeof value === "number" && Number.isFinite(value))
      ? values.reduce((sum, value) => sum + value, 0)
      : null;
  const verified = channel === "Google Ads" ? googleAdsRange(googleExports, range) : [];
  if (channel === "Google Ads") {
    const historyByMonth = new Map(sourceMonthly.map((row) => [row.month, row]));
    for (const row of googleExports) {
      historyByMonth.set(row.month, { month: row.month, channel, metrics: googleAdsMetrics(row.accountTotal) });
    }
    const rowsByMonth = new Map<string, GrowthRecord>(verified.map((row) => [
      row.month, { month: row.month, channel, metrics: googleAdsMetrics(row.totals) },
    ]));
    const approvedInRange = sourceMonthly.filter((row) => includesMonth(range, row.month));
    for (const row of approvedInRange) {
      if (!rowsByMonth.has(row.month)) rowsByMonth.set(row.month, row);
    }
    const rows = [...rowsByMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
    const covered = coversRange(rows);
    const total = (key: string) => covered ? sumComplete(rows.map((row) => row.metrics[key])) : null;
    const totals = {
      clicks: total("clicks"),
      impressions: total("impressions"),
      conversions: total("conversions"),
      spend: total("spend"),
    };
    const cpa = totals.conversions != null && totals.conversions > 0 && totals.spend != null
      ? totals.spend / totals.conversions : null;
    const sourceMetrics = growthMetrics(
      [...historyByMonth.values()],
      googleFields.map((field) => ({
        ...field,
        value: (row) => row.metrics[field.id],
        compare: false,
      })),
    );
    return (
      <GrowthDashboard
        title={channel}
        weekly={Boolean(googleExports.length)}
        icon={<BarChart3 />}
        month={month}
        start={pipeline.data?.start ?? null}
        actions={controls}
        metrics={sourceMetrics}
        compactCards
        primary={[liveAds, ...sourceMetrics]}
        cardValues={new Map(Object.entries({ campaigns, ...totals, cpa }))}
      >
        {!covered ? (
          <p className="text-sm text-muted-foreground">
            {rows.length
              ? "Verified Google Ads figures cover only part of the selected dates. Available figures are in the breakdown."
              : "Verified Google Ads figures are unavailable for the selected dates."}
          </p>
        ) : null}
        {rows.length ? (
          <GrowthDetails title="Google Ads breakdown">
            <MonthlyRows rows={rows} fields={googleFields} />
          </GrowthDetails>
        ) : null}
        {weeklyBreakdown}
      </GrowthDashboard>
    );
  }
  const fields = [
    { id: "spend", name: "Total ad spend", type: "currency-precise" },
    { id: "lead_spend", name: "Lead campaign spend", type: "currency-precise" },
    { id: "leads", name: "Lead results" },
    { id: "cost_per_lead", name: "Cost per lead", type: "currency-precise" },
    { id: "website_contacts", name: "Website contact conversions" },
    { id: "clicks", name: "Clicks" },
    { id: "impressions", name: "Impressions" },
  ];
  const inRange = sourceMonthly.filter((row) => includesMonth(range, row.month));
  const covered = coversRange(inRange);
  const total = (key: string) => covered ? sumComplete(inRange.map((row) => row.metrics[key])) : null;
  const periodSpend = total("lead_spend");
  const periodLeads = total("leads");
  const totals = Object.fromEntries(fields.map((field) => [field.id,
    field.id === "cost_per_lead"
      ? periodSpend != null && periodLeads != null && periodLeads > 0 ? periodSpend / periodLeads : null
      : total(field.id)
  ]));
  const sourceMetrics = growthMetrics(sourceMonthly, fields.map((field) => ({
    ...field,
    value: (row: GrowthRecord) => row.metrics[field.id],
    compare: false,
  })));
  return <GrowthDashboard title={channel} icon={<BarChart3 />} month={month} start={pipeline.data?.start ?? null}
    metrics={sourceMetrics} compactCards
    primary={[liveAds, ...sourceMetrics.filter(({ id }) => id !== "website_contacts" && id !== "clicks" && id !== "impressions")]}
    cardValues={new Map(Object.entries({ campaigns, ...totals }))} actions={controls}>
    {!covered ? (
      <p className="text-sm text-muted-foreground">
        {inRange.length
          ? "Verified Meta Ads figures cover only part of the selected dates. Available months are in the breakdown."
          : "Verified Meta Ads figures are unavailable for the selected dates."}
      </p>
    ) : null}
    {inRange.length ? (
      <GrowthDetails title="Verified Meta Ads monthly breakdown">
        <MonthlyRows rows={inRange} fields={fields} />
      </GrowthDetails>
    ) : null}
    {weeklyBreakdown}
  </GrowthDashboard>;
}

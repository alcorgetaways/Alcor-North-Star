import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { GrowthDashboard } from "@/components/GrowthDashboard";
import { GrowthDetails } from "@/components/OwnerGrowthPanels";
import { OwnerMonthlyTable } from "@/components/OwnerMonthlyTable";
import { useGrowthPipeline } from "@/hooks/use-growth-pipeline";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { includesMonth, reportingMonths } from "@/lib/reporting-range";
import { growthMetrics } from "@/lib/owner-monthly-performance";
import { int } from "@/lib/format";
import { monthLabel } from "@/lib/kpi";
import { lastCompleteMonth, ownerSourceProfiles, profilesOver, socialAudienceMovement, type OwnerSourceHistory } from "@/lib/source-analytics";
import { mainSourceMetrics } from "@/lib/source-metrics";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
const GBP = [
  { key: "views", label: "Profile views" },
  { key: "calls", label: "Calls" },
  { key: "direction_requests", label: "Direction requests" },
  { key: "website_clicks", label: "Website clicks" },
  { key: "new_reviews", label: "New reviews" },
  { key: "new_five_star", label: "New 5-star reviews" },
];
const SOCIAL_PLATFORMS = [
  { id: "facebook", label: "Facebook" },
  { id: "instagram", label: "Instagram" },
  { id: "youtube", label: "YouTube" },
  { id: "pinterest", label: "Pinterest" },
] as const;
const SOCIAL_CONTENT_FORMATS = [
  { key: "posts_feed", label: "Posts" },
  { key: "posts_reels", label: "Reels" },
  { key: "posts_stories", label: "Stories" },
] as const;
const socialInteger = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const socialDecimal = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function sumValues(values: Array<number | null>): number | null {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
}

export function OwnerSourceDashboard({
  source,
  clientId,
  month,
  staff = false,
  actions,
  children,
}: {
  source: "localo" | "metricool";
  clientId: string;
  month: string;
  staff?: boolean;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const scope = useGrowthRange();
  const [socialPlatform, setSocialPlatform] = useState<(typeof SOCIAL_PLATFORMS)[number]["id"]>("facebook");
  const localo = source === "localo";
  const pipeline = useGrowthPipeline(clientId, localo ? "gbp" : "social_media");
  const q = useQuery({
    queryKey: [staff ? "staff-owner-source-history" : "owner-source-history", clientId, source, ...(staff ? [pipeline.data?.id, month] : [])],
    enabled: !staff || !pipeline.isPending,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = (staff
        ? await supabase.rpc("staff_growth_source_history", { _source: source, _client: clientId })
        : await supabase.rpc("my_marketing_source_history", { _source: source }));
      // The staff preview can use the existing RLS-scoped read during migration rollout.
      if (staff && error?.code === "PGRST202") {
        const { id, start } = pipeline.data ?? {};
        if (!id) return [];
        const { data: rows, error: fallbackError } = await supabase.rpc("source_profile_monthly", {
          _source: source,
          _from: "0001-01-01",
          _to: lastCompleteMonth().slice(0, 7) + "-01",
        });
        if (fallbackError) throw fallbackError;
        return [{
          client_pipeline_id: id,
          start_date: start,
          months: (rows ?? []).filter((row) => row.client_pipeline_id === id).map((row) => ({
            month: row.month,
            mapping_id: row.mapping_id,
            values: row.vals,
          })),
        }] as unknown as OwnerSourceHistory;
      }
      if (error) throw error;
      return (data ?? []) as unknown as OwnerSourceHistory;
    },
  });
  const profiles = ownerSourceProfiles(q.data ?? [], source);
  const months = [...new Set(profiles.flatMap((rows) => rows.map((row) => row.month)))].sort();
  const keys = [
    ...new Set(profiles.flatMap((rows) => rows.flatMap((row) => Object.keys(row.values)))),
  ];
  const value = (m: string, key: string) => profilesOver(profiles, [m], key);
  const socialKeys = keys.filter((key) => key.startsWith(`${socialPlatform}.`));
  const channelValue = (month: string, key: string) => value(month, `${socialPlatform}.${key}`);
  const audienceLabel = socialPlatform === "youtube" ? "Total subscribers" : "Total followers";
  const audienceTotal = (month: string) => channelValue(month, "followers");
  const contentFormats = socialPlatform === "instagram" || socialPlatform === "facebook"
    ? SOCIAL_CONTENT_FORMATS
    : [{ key: "posts", label: socialPlatform === "youtube" ? "Videos" : "Pins" }];
  const formatValue = (month: string, format: string, metric: string) =>
    value(month, `${socialPlatform}.${format}_${metric}`);
  const completeSum = (values: Array<number | null>) =>
    values.length && values.every((value): value is number => value != null) ? values.reduce((a, b) => a + b, 0) : null;
  const engagementCoverage = (months: string[], formats = contentFormats) => {
    let incomplete = false;
    let weighted = 0;
    let count = 0;
    for (const month of months) {
      const rows = profiles.flatMap((profile) => profile.filter((row) =>
        row.month === month && Object.keys(row.values).some((key) => key.startsWith(`${socialPlatform}.`))));
      if (!rows.length) incomplete = true;
      for (const row of rows) for (const { key } of formats) {
        const published = row.values[`${socialPlatform}.${key}`];
        const rate = row.values[`${socialPlatform}.${key}_engagement`];
        if (published == null || (published > 0 && rate == null)) incomplete = true;
        if (published != null && published > 0 && rate != null) {
          count += published;
          weighted += published * rate;
        }
      }
    }
    return { rate: count ? weighted / count : null, incomplete, count };
  };
  const reportedViews = (month: string) =>
    (socialPlatform === "youtube" ? channelValue(month, "period_content_views") : null) ??
    channelValue(month, "publication_views") ??
    completeSum(contentFormats.map(({ key }) => formatValue(month, key, "views"))) ??
    channelValue(month, "content_views");
  const socialFields = [
    {
      key: "social_publications",
      label: "Publications",
      read: (month: string) =>
        channelValue(month, "publications_total") ??
        completeSum(contentFormats.map(({ key }) => channelValue(month, key))) ??
        channelValue(month, "posts"),
    },
    {
      key: "social_views",
      label: socialPlatform === "pinterest" ? "Total impressions" : socialPlatform === "youtube" ? "Views during period" : "Total views",
      read: reportedViews,
    },
    {
      key: "social_audience_total",
      label: audienceLabel,
      read: audienceTotal,
    },
    {
      key: "social_interactions",
      label: "Interactions",
      read: (month: string) => channelValue(month, "interactions"),
    },
    {
      key: "social_engagement",
      label: "Engagement & impressions",
      type: "percentage",
      unit: "%",
      aggregation: "average" as const,
      read: (month: string) => {
        const coverage = engagementCoverage([month]);
        return coverage.incomplete ? null : coverage.rate;
      },
    },
    {
      key: "social_profile_views",
      label: socialPlatform === "instagram" ? "Account views" : "Profile views",
      read: (month: string) => channelValue(month, socialPlatform === "instagram" ? "account_views" : "profile_views"),
    },
  ];
  const main = mainSourceMetrics("localo", GBP);
  const localFields = [...new Map([...main, ...GBP].map((metric) => [metric.key, metric])).values()];
  const fields = localo
    ? localFields.map(({ key, label }) => ({ key, label, read: (month: string) => value(month, key) }))
    : socialFields;
  const socialRangeMonths = scope
    ? reportingMonths(scope.range, months[0] ?? month)
    : [month];
  const audienceMonth = [...socialRangeMonths].reverse().find((period) => audienceTotal(period) != null);
  const audience = localo ? null : socialAudienceMovement(profiles, socialRangeMonths, socialPlatform);
  const formatImpressionLabel = (key: string) =>
    socialRangeMonths.some((selectedMonth) => formatValue(selectedMonth, key, "impressions") != null)
      ? "impressions"
      : "views";
  const formatImpressions = (selectedMonth: string, key: string) =>
    formatValue(selectedMonth, key, formatImpressionLabel(key));
  const engagement = engagementCoverage(socialRangeMonths);
  const hasPartialViews = !localo && socialRangeMonths.some((period) =>
    reportedViews(period) == null && contentFormats.some(({ key }) => formatValue(period, key, "views") != null),
  );
  const socialCardValues = !localo
    ? new Map(
        socialFields.map(({ key, read }) => [
          key,
          key === "social_audience_total" ? (audienceMonth ? audienceTotal(audienceMonth) : null)
            : key === "social_views"
              ? sumValues(socialRangeMonths.map((period) => read(period)
                ?? sumValues(contentFormats.map(({ key }) => formatValue(period, key, "views")))))
            : key === "social_engagement"
              ? engagement.rate
              : sumValues(socialRangeMonths.map(read)),
        ]),
      )
    : undefined;
  const socialCardDetails = new Map<string, ReactNode>();
  const socialCardIndicators = new Map<string, ReactNode>();
  if (!localo) {
    if (hasPartialViews) {
      socialCardIndicators.set("social_views", <span className="text-xs text-muted-foreground">Partial coverage</span>);
    }
    if (engagement.incomplete && engagement.rate != null) {
      socialCardIndicators.set("social_engagement", <span className="text-xs text-muted-foreground">Partial coverage</span>);
    }
    const rangeDescription = !socialRangeMonths.length ? "No full month selected" : socialRangeMonths.length === 1
      ? monthLabel(socialRangeMonths[0]!)
      : `${monthLabel(socialRangeMonths[0]!)} – ${monthLabel(socialRangeMonths.at(-1)!)}`;
    const formatCounts = contentFormats.map(({ key, label }) => ({
      label,
      value: sumValues(socialRangeMonths.map((selectedMonth) => channelValue(selectedMonth, key))),
    }));
    const viewBreakdown = contentFormats.flatMap(({ key, label }) =>
      (["views", "impressions"] as const).flatMap((metric) => {
        const value = sumValues(socialRangeMonths.map((period) => formatValue(period, key, metric)));
        return value == null ? [] : [{ label: `${label} ${metric}`, value }];
      }),
    );
    socialCardDetails.set(
      "social_views",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">How total views are counted</p>
        <p className="text-muted-foreground">
          Metricool · {SOCIAL_PLATFORMS.find(({ id }) => id === socialPlatform)?.label} · {rangeDescription}.
          {" "}{hasPartialViews ? "Where Metricool has no total, this adds up the available format views only. Impressions are listed separately."
            : socialPlatform === "youtube" ? "Views recorded during the reporting period." : "Metricool provides the total separately from the figures by format."}
        </p>
        <p className="font-medium">
          {hasPartialViews ? "Tracked views" : "Total"}: {socialCardValues?.get("social_views") == null ? "Not tracked" : socialInteger.format(socialCardValues.get("social_views")!)}
        </p>
        {viewBreakdown.length ? (
          <div className="space-y-1 border-t pt-2">
            {viewBreakdown.map(({ label, value }) => (
              <div key={label} className="flex justify-between gap-3">
                <span>{label}</span>
                <span className="tabular-nums">{socialInteger.format(value)}</span>
              </div>
            ))}
          </div>
        ) : <p className="border-t pt-2 text-muted-foreground">No breakdown by format was reported.</p>}
      </div>,
    );
    socialCardDetails.set(
      "social_publications",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">Publication count · {rangeDescription}</p>
        <p className="text-muted-foreground">Metricool counts content published during these calendar month(s).</p>
        <div className="space-y-1 border-t pt-2">
          {formatCounts.map(({ label, value: count }) => (
            <div key={label} className="flex justify-between gap-3">
              <span>{label}</span>
              <span className="tabular-nums">{count == null ? "Not tracked" : socialInteger.format(count)}</span>
            </div>
          ))}
        </div>
      </div>,
    );
    socialCardDetails.set(
      "social_audience_total",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">{audienceLabel} · {rangeDescription}</p>
        {audienceMonth ? <p className="text-muted-foreground">Latest count in this range, from {monthLabel(audienceMonth)}.</p> : null}
        {audience?.net != null && (audience.gained == null || audience.lost == null) ? (
          <p className="text-muted-foreground">
            Net change: <strong>{audience.net > 0 ? "+" : ""}{socialInteger.format(audience.net)}</strong>.
            Separate gains and losses require more detailed Metricool data.
          </p>
        ) : null}
        {audience?.estimated && (audience.gained != null || audience.lost != null) ? (
          <p className="text-muted-foreground">Estimated from daily audience changes. Follows and unfollows on the same day can cancel out.</p>
        ) : null}
        <div className="space-y-1 border-t pt-2">
          <div className="flex justify-between gap-3">
            <span>Gained during this period</span>
            <span className="font-semibold text-emerald-700">{audience?.gained == null ? "Not tracked" : (audience.gained > 0 ? "+" : "") + socialInteger.format(audience.gained)}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span>Lost during this period</span>
            <span className="font-semibold text-red-700">{audience?.lost == null ? "Not tracked" : (audience.lost > 0 ? "−" : "") + socialInteger.format(audience.lost)}</span>
          </div>
        </div>
      </div>,
    );
    socialCardDetails.set(
      "social_engagement",
      <div className="w-72 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">Engagement and impressions · {rangeDescription}</p>
        {engagement.incomplete && engagement.rate != null ? <p className="text-muted-foreground">Rate covers {engagement.count} publications with reported engagement.</p> : null}
        <p className="text-muted-foreground">The rate is weighted by publication count across formats with reported engagement.</p>
        <div className="space-y-1 border-t pt-2">
        {contentFormats.map(({ key, label }) => {
          if (sumValues(socialRangeMonths.map((period) => channelValue(period, key))) === 0) return null;
          const rate = engagementCoverage(socialRangeMonths, [{ key, label }]).rate;
          const impressions = sumValues(socialRangeMonths.map((selectedMonth) => formatImpressions(selectedMonth, key)));
          return (
            <div key={key} className="flex flex-wrap items-center justify-between gap-x-2">
              <span>{label}</span>
              <span className="text-right tabular-nums">
                {rate == null ? "Engagement not tracked" : `${socialDecimal.format(rate)}% engagement`} · {impressions == null ? "Impressions/views not tracked" : `${socialInteger.format(impressions)} ${formatImpressionLabel(key)}`}
              </span>
            </div>
          );
        })}
        </div>
      </div>,
    );
    socialCardDetails.set(
      "social_profile_views",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">Profile views · {rangeDescription}</p>
        <p className="text-muted-foreground">
          Metricool account or page views for {SOCIAL_PLATFORMS.find(({ id }) => id === socialPlatform)?.label}; this is separate from views on published content.
        </p>
      </div>,
    );
  }
  const series = growthMetrics(
    months.map((month) => ({ month })),
    fields.map(({ key, label, read }) => ({
      id: key,
      name: label,
      value: (row: { month: string }) => read(row.month),
      ...(key === "social_engagement" && !localo ? { type: "percentage", unit: "%" } : {}),
      ...(localo ? { compare: profiles.length === 1 } : {}),
      aggregation: (key === "social_engagement" || key === "social_audience_total") && !localo ? "average" as const : "sum" as const,
    })),
  );
  const primary = localo ? series.filter(({ id }) => main.some((metric) => metric.key === id))
    : series;
  const history = [...months]
    .reverse()
    .filter((month) => (!scope || includesMonth(scope.range, month)) && fields.some((field) => field.read(month) != null));
  return (
    <GrowthDashboard
      title={localo ? "Google Business Profile Growth" : "Social Media Growth"}
      subtitle="Approved source performance before and after onboarding with Alcor North Star."
      icon={localo ? <MapPin /> : <Users />}
      month={month}
      start={pipeline.data?.start ?? null}
      actions={
        localo ? actions : (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {actions}
            <Select value={socialPlatform} onValueChange={(value) => {
              if (SOCIAL_PLATFORMS.some((platform) => platform.id === value)) {
                setSocialPlatform(value as (typeof SOCIAL_PLATFORMS)[number]["id"]);
              }
            }}>
              <SelectTrigger className="w-full rounded-full sm:w-40" aria-label="Social media platform">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOCIAL_PLATFORMS.map((platform) => (
                  <SelectItem key={platform.id} value={platform.id}>{platform.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )
      }
      metrics={series}
      primary={primary}
      {...(!localo ? { missingCardValue: "Not tracked" } : {})}
      {...(socialCardValues ? { cardValues: socialCardValues } : {})}
      {...(socialCardDetails ? { cardDetails: socialCardDetails } : {})}
      {...(socialCardIndicators ? { cardIndicators: socialCardIndicators } : {})}
      status={
        q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Approved source history could not be loaded.
          </p>
        ) : q.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading synced source history…
          </p>
        ) : null
      }
    >
      {history.length ? (
        <GrowthDetails title="Monthly breakdown">
          <OwnerMonthlyTable
            rows={history}
            rowKey={(m) => m}
            columns={[
              { key: "month", header: "Month", render: (m) => monthLabel(m) },
              ...fields.map(({ key, label, read }) => ({
                key,
                header: label,
                render: (m: string) => {
                  const metricValue = read(m);
                  if (metricValue == null) return "—";
                  return key === "social_engagement" && !localo
                    ? `${socialDecimal.format(metricValue)}%`
                    : int(metricValue);
                },
              })),
            ]}
          />
        </GrowthDetails>
      ) : null}
      {children}
    </GrowthDashboard>
  );
}

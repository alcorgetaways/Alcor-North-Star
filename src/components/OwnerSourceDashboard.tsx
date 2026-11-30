import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, MapPin, Users } from "lucide-react";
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
import { ownerSourceProfiles, profilesOver, type OwnerSourceHistory } from "@/lib/source-analytics";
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
  actions,
  children,
}: {
  source: "localo" | "metricool";
  clientId: string;
  month: string;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const scope = useGrowthRange();
  const [socialPlatform, setSocialPlatform] = useState<(typeof SOCIAL_PLATFORMS)[number]["id"]>("facebook");
  const localo = source === "localo";
  const pipeline = useGrowthPipeline(clientId, localo ? "gbp" : "social_media");
  const q = useQuery({
    queryKey: ["owner-source-history", clientId, source],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_marketing_source_history", {
        _source: source,
      });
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
  const audienceLabel = socialPlatform === "youtube" ? "Subscribers" : "Followers";
  const contentFormats = socialPlatform === "instagram" || socialPlatform === "facebook"
    ? SOCIAL_CONTENT_FORMATS
    : [{ key: "posts", label: socialPlatform === "youtube" ? "Videos" : "Pins" }];
  const formatValue = (month: string, format: string, metric: string) =>
    value(month, `${socialPlatform}.${format}_${metric}`);
  const engagementRate = (month: string, format: string) => formatValue(month, format, "engagement");
  const monthlyEngagementRate = (month: string) => {
    const rates = contentFormats
      .map(({ key }) => engagementRate(month, key))
      .filter((rate): rate is number => rate != null);
    return rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
  };
  const socialFields = [
    {
      key: "social_publications",
      label: "Publications",
      read: (month: string) =>
        channelValue(month, "posts") ??
        channelValue(month, "publications_total") ??
        sumValues(contentFormats.map(({ key }) => channelValue(month, key))),
    },
    {
      key: "social_views",
      label: socialPlatform === "pinterest" ? "Total impressions" : "Total views",
      read: (month: string) =>
        channelValue(month, "content_views") ??
        channelValue(month, "publication_views") ??
        sumValues(contentFormats.map(({ key }) => formatValue(month, key, "views"))),
    },
    {
      key: "social_followers",
      label: audienceLabel,
      read: (month: string) => channelValue(month, "followers"),
    },
    {
      key: "social_engagement",
      label: "Engagement & impressions",
      type: "percentage",
      unit: "%",
      aggregation: "average" as const,
      read: (month: string) => monthlyEngagementRate(month),
    },
    {
      key: "social_profile_views",
      label: "Profile views",
      read: (month: string) =>
        channelValue(month, "profile_views") ?? channelValue(month, "account_views"),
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
  const formatImpressionLabel = (key: string) =>
    socialRangeMonths.some((selectedMonth) => formatValue(selectedMonth, key, "impressions") != null)
      ? "impressions"
      : "views";
  const formatImpressions = (selectedMonth: string, key: string) =>
    formatValue(selectedMonth, key, formatImpressionLabel(key));
  const socialCardValues = !localo
    ? new Map(
        socialFields.map(({ key, read }) => [
          key,
          key === "social_followers"
            ? [...socialRangeMonths].reverse().map(read).find((metricValue) => metricValue != null) ?? null
            : key === "social_engagement"
              ? (() => {
                  const rates = socialRangeMonths
                    .map(read)
                    .filter((rate): rate is number => rate != null);
                  return rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
                })()
              : sumValues(socialRangeMonths.map(read)),
        ]),
      )
    : undefined;
  const socialCardDetails = new Map<string, ReactNode>();
  const socialCardIndicators = new Map<string, ReactNode>();
  if (!localo) {
    const rangeDescription = socialRangeMonths.length === 1
      ? monthLabel(socialRangeMonths[0]!)
      : `${monthLabel(socialRangeMonths[0]!)} – ${monthLabel(socialRangeMonths.at(-1)!)}`;
    const formatCounts = contentFormats.map(({ key, label }) => ({
      label,
      value: sumValues(socialRangeMonths.map((selectedMonth) => channelValue(selectedMonth, key))),
    }));
    socialCardDetails.set(
      "social_views",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">How total views are counted</p>
        <p className="text-muted-foreground">
          Metricool · {SOCIAL_PLATFORMS.find(({ id }) => id === socialPlatform)?.label} · {rangeDescription}.
          This is content views for the selected calendar month(s), not profile views.
        </p>
        <p className="font-medium">
          Total: {socialCardValues?.get("social_views") == null ? "Not tracked" : socialInteger.format(socialCardValues.get("social_views")!)}
        </p>
        <div className="space-y-1 border-t pt-2">
          {contentFormats.map(({ key, label }) => {
            const impressions = sumValues(socialRangeMonths.map((selectedMonth) => formatImpressions(selectedMonth, key)));
            return (
              <div key={key} className="flex justify-between gap-3">
                <span>{label} {formatImpressionLabel(key)}</span>
                <span className="tabular-nums">{impressions == null ? "Not tracked" : socialInteger.format(impressions)}</span>
              </div>
            );
          })}
        </div>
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
    const followerChange = sumValues(
      socialRangeMonths.map(
        (selectedMonth) =>
          channelValue(selectedMonth, "new_subscribers") ?? channelValue(selectedMonth, "new_followers"),
      ),
    );
    const followerTotal = socialCardValues?.get("social_followers") ?? null;
    const positive = followerChange != null && followerChange > 0;
    const ChangeIcon = followerChange != null && followerChange < 0 ? ArrowDown : ArrowUp;
    const changeLabel = socialPlatform === "youtube" ? "New subscribers" : "New followers";
    const previousAudience = followerTotal == null || followerChange == null ? null : followerTotal - followerChange;
    const percentChange = previousAudience != null && previousAudience > 0 && followerChange != null
      ? (followerChange / previousAudience) * 100
      : null;
    if (followerChange != null && followerChange !== 0) {
      socialCardIndicators.set(
        "social_followers",
        <span
          aria-label={positive ? "Audience increased" : "Audience decreased"}
          className={positive ? "text-emerald-700" : followerChange < 0 ? "text-red-700" : "text-muted-foreground"}
        >
          <ChangeIcon className="size-4" aria-hidden="true" />
        </span>,
      );
    }
    socialCardDetails.set(
      "social_followers",
      <div className="w-64 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">Audience snapshot · {rangeDescription}</p>
        <p className="text-muted-foreground">The card total is the latest available Metricool audience count in this range.</p>
        <div className="flex justify-between gap-3 border-t pt-2">
          <span>{audienceLabel}</span>
          <span className="tabular-nums">{followerTotal == null ? "Snapshot not tracked" : socialInteger.format(followerTotal)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span>{changeLabel}</span>
          <span className={positive ? "font-semibold text-emerald-700" : followerChange != null && followerChange < 0 ? "font-semibold text-red-700" : "font-semibold"}>
            {followerChange == null ? "Not tracked" : `${followerChange > 0 ? "+" : ""}${socialInteger.format(followerChange)}${percentChange == null ? "" : ` (${socialDecimal.format(percentChange)}%)`}`}
          </span>
        </div>
      </div>,
    );
    socialCardDetails.set(
      "social_engagement",
      <div className="w-72 space-y-2 rounded-xl p-3 text-xs">
        <p className="font-semibold">Engagement and impressions · {rangeDescription}</p>
        <p className="text-muted-foreground">Rates are Metricool’s reported per-format engagement values; views or impressions are shown separately.</p>
        <div className="space-y-1 border-t pt-2">
        {contentFormats.map(({ key, label }) => {
          const rates = socialRangeMonths
            .map((selectedMonth) => engagementRate(selectedMonth, key))
            .filter((rate): rate is number => rate != null);
          const rate = rates.length ? rates.reduce((sum, item) => sum + item, 0) / rates.length : null;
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
      type: key === "social_engagement" && !localo ? "percentage" : undefined,
      unit: key === "social_engagement" && !localo ? "%" : undefined,
      compare: localo ? profiles.length === 1 : undefined,
      aggregation: key === "social_engagement" && !localo ? "average" as const : "sum" as const,
    })),
  );
  const primary = localo ? series.filter(({ id }) => main.some((metric) => metric.key === id)) : series;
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
      cardValues={socialCardValues}
      cardDetails={socialCardDetails}
      cardIndicators={socialCardIndicators}
      status={
        q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Approved source history could not be loaded.
          </p>
        ) : q.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading approved source history…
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

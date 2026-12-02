import type { ReactNode } from "react";
import { Mail, MessageCircle } from "lucide-react";
import { GrowthDashboard } from "@/components/GrowthDashboard";
import { GrowthDetails } from "@/components/OwnerGrowthPanels";
import { growthMetrics } from "@/lib/owner-monthly-performance";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { includesMonth } from "@/lib/reporting-range";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { DataTable } from "@/components/DataTable";
import { QueryError } from "@/components/Skeletons";
import { monthLabel } from "@/lib/kpi";
import {
  COMMUNICATION_LABELS,
  communicationMonths,
  communicationTotals,
  type CommunicationMonth,
  type CommunicationSource,
} from "@/lib/communication-growth";
import type { MonthValues } from "@/lib/source-analytics";

type PipelineGrowth = {
  client_pipeline_id: string;
  start_date: string | null;
  months: CommunicationMonth[];
};

const emailKpiKeys = ["emails_sent", "open_rate", "click_rate"];
const emailMetricKeys = [
  "open_rate",
  "emails_sent",
  "click_rate",
  "campaigns_count",
  "unique_opens",
  "unique_clicks",
  "unsubscribes",
  "bounces",
];
const emptyEmailPipeline: PipelineGrowth = { client_pipeline_id: "", start_date: null, months: [] };

export function OwnerCommunicationGrowth({
  source,
  month,
  clientId,
  staff = false,
  actions,
}: {
  source: CommunicationSource;
  month: string;
  clientId: string;
  staff?: boolean;
  actions: ReactNode;
}) {
  const query = useQuery({
    queryKey: [staff ? "staff-owner-communication-growth" : "owner-communication-growth", clientId, source],
    queryFn: async () => {
      const { data, error } = (staff
        ? await supabase.rpc("staff_growth_source_history", { _source: source, _client: clientId })
        : await supabase.rpc("my_communication_growth", { _source: source }));
      if (error) throw error;
      return (data ?? []) as unknown as PipelineGrowth[];
    },
  });
  const email = source === "mailchimp";
  if (email && (query.isLoading || query.isError || !query.data?.length)) {
    return (
      <CommunicationGrowth
        source={source}
        month={month}
        pipeline={emptyEmailPipeline}
        actions={actions}
        status={
          query.isError ? (
            <QueryError error={query.error} what="Travel Agent Connect results" />
          ) : query.isLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading synced Mailchimp results…
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Approved Mailchimp results will appear here once available.
            </p>
          )
        }
      />
    );
  }
  if (query.isLoading)
    return (
      <div className="space-y-3">
        {actions}
        <p className="text-sm text-muted-foreground">Loading synced monthly results…</p>
      </div>
    );
  if (query.error)
    return (
      <div className="space-y-3">
        {actions}
        <QueryError error={query.error} what="your communication growth" />
      </div>
    );
  return (
    <div className="space-y-8">
      {query.data?.length ? (
        query.data.map((pipeline) => (
          <CommunicationGrowth
            key={pipeline.client_pipeline_id}
            source={source}
            month={month}
            pipeline={pipeline}
            actions={actions}
          />
        ))
      ) : (
        <div className="space-y-3">
          {actions}
          <p className="text-sm text-muted-foreground">No active pipeline results available.</p>
        </div>
      )}
    </div>
  );
}

function CommunicationGrowth({
  source,
  month,
  pipeline,
  actions,
  status,
}: {
  source: CommunicationSource;
  month: string;
  pipeline: PipelineGrowth;
  actions: ReactNode;
  status?: ReactNode;
}) {
  const scope = useGrowthRange();
  const rows = communicationMonths(pipeline.months);
  const keys =
    source === "mailchimp"
      ? emailMetricKeys
      : [
          "messages_sent",
          "messages_delivered",
          "messages_read",
          "messages_failed",
          "delivery_rate",
          "read_rate",
        ];
  const metrics = growthMetrics(
    rows,
    keys.map((key) => ({
      id: key,
      name: (COMMUNICATION_LABELS[key] ?? key).replace(" (%)", ""),
      type: key.endsWith("_rate") ? "percentage" : "number",
      aggregation: key.endsWith("_rate") ? "average" : "sum",
      value: (row) => row.values[key],
      compare: new Set(pipeline.months.map((row) => row.mapping_id)).size <= 1,
    })),
  );
  const visible = scope ? rows.filter((row) => includesMonth(scope.range, row.month)) : rows.filter((row) => row.month === month);
  const totals = communicationTotals(visible);
  const email = source === "mailchimp";
  return (
    <GrowthDashboard
      title={email ? "Travel Agent Connect Growth" : "WhatsApp Marketing Growth"}
      subtitle={
        email
          ? "Email campaigns, engagement, and growth before and after onboarding."
          : "Approved communication performance before and after onboarding."
      }
      icon={email ? <Mail /> : <MessageCircle />}
      month={month}
      start={pipeline.start_date}
      actions={actions}
      metrics={metrics}
      cardValues={new Map(keys.map((key) => [key, totals[key] ?? null]))}
      primary={
        email
          ? emailKpiKeys.flatMap((key) => metrics.filter((metric) => metric.id === key))
          : metrics.slice(0, 4)
      }
      status={status}
    >
      {!email || rows.length ? (
        <GrowthDetails
          title={email ? "Monthly email marketing breakdown" : "Monthly source breakdown"}
        >
          <MonthlyHistory
            rows={visible}
            keys={keys}
            empty="No synced monthly results in this range."
          />
        </GrowthDetails>
      ) : null}
    </GrowthDashboard>
  );
}

function MonthlyHistory({
  rows,
  keys,
  empty,
}: {
  rows: MonthValues[];
  keys: string[];
  empty: string;
}) {
  return (
    <DataTable
      rows={[...rows].reverse()}
      rowKey={(r) => r.month}
      emptyMessage={empty}
      columns={[
        { key: "month", header: "Month", render: (r) => monthLabel(r.month) },
        ...keys.map((key) => ({
          key,
          header: COMMUNICATION_LABELS[key] ?? key,
          render: (r: MonthValues) => {
            const value = r.values[key];
            return value == null
              ? "Not tracked"
              : value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) +
                  (key.endsWith("_rate") ? "%" : "");
          },
        })),
      ]}
    />
  );
}

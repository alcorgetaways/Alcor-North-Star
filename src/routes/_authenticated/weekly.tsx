import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { CompletedPeriodScope, PeriodBar, usePeriod } from "@/components/PerformancePeriodBar";
import { PropertyFilter } from "@/components/PropertyFilter";
import { OwnerAdsGrowth, type OwnerAdsSource, type OwnerAdsSourceRow } from "@/components/OwnerGrowthPanels";
import { PageHeader } from "@/components/PageHeader";
import { PipelineRecurringChecklist } from "@/components/PipelineRecurringChecklist";
import { CardSkeleton, QueryError } from "@/components/Skeletons";
import { useAuth } from "@/hooks/useAuth";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { supabase } from "@/integrations/supabase/client";
import { demoIn } from "@/lib/demo";
import type { GoogleAdsExport } from "@/lib/google-ads-export";
import { monthStart } from "@/lib/reporting-range";
import { readStaffAdsExports } from "@/lib/staff-ads.functions";

export const Route = createFileRoute("/_authenticated/weekly")({
  head: () => ({ meta: [{ title: "Performance Marketing — Alcor North Star" }] }),
  component: PerformanceMarketing,
});

const pipelineCode = "performance_marketing";

function PerformanceMarketing() {
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState("");
  const period = usePeriod();
  const hotelsQ = useQuery({
    queryKey: ["performance-marketing-hotels", user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_pipelines")
        .select("id, client_id, clients!inner(hotel_name, city), pipelines!inner(code)")
        .eq("pipelines.code", pipelineCode)
        .neq("status", "ended")
        .not("client_id", "in", demoIn());
      if (error) throw error;
      return data.sort((a, b) => a.clients.hotel_name.localeCompare(b.clients.hotel_name));
    },
  });
  const hotels = hotelsQ.data ?? [];
  const selected = hotels.find((hotel) => hotel.id === selectedId) ?? hotels[0];

  return (
    <div className="min-w-0 space-y-8">
      <PageHeader title="Performance Marketing" description="Review each hotel's Google Ads and Meta Ads results as shown in My Growth." />
      <QueryError error={hotelsQ.error} what="performance marketing hotels" />
      {hotelsQ.isPending ? <CardSkeleton className="h-48" /> : null}
      {selected ? (
        <>
          <PeriodBar p={period} showComparison={false}>
            <PropertyFilter selectedId={selected.id} onSelect={setSelectedId} showInternalToggle={false}
              options={hotels.map((hotel) => ({ id: hotel.id, name: hotel.clients.hotel_name, internal: false }))} />
          </PeriodBar>
          <CompletedPeriodScope p={period}>
            <HotelAds key={selected.id} clientId={selected.client_id} clientPipelineId={selected.id} />
          </CompletedPeriodScope>
        </>
      ) : hotelsQ.isSuccess ? <EmptyState title="No performance marketing hotels assigned yet" /> : null}
      <PipelineRecurringChecklist code={pipelineCode} />
    </div>
  );
}

type VerifiedAds = {
  googleExports: GoogleAdsExport[];
  sources: Record<OwnerAdsSource, OwnerAdsSourceRow[]>;
};

function HotelAds({ clientId, clientPipelineId }: { clientId: string; clientPipelineId: string }) {
  const { user } = useAuth();
  const scope = useGrowthRange()!;
  const verifiedQ = useQuery({
    queryKey: ["staff-verified-ads", user?.id, clientPipelineId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("staff_verified_ads", { _client_pipeline_id: clientPipelineId });
      if (error?.code === "PGRST202") return readStaffAdsExports({ data: clientPipelineId });
      if (error) throw error;
      return data as unknown as VerifiedAds;
    },
  });
  const weeksQ = useQuery({
    queryKey: ["staff-ads-history", user?.id, clientPipelineId],
    queryFn: async () => {
      const readPage = (start: number) => supabase.from("weekly_kpi_entries")
        .select("week_start, channel, ad_spend, leads, campaigns_live, cost_per_lead")
        .eq("client_pipeline_id", clientPipelineId)
        .order("week_start")
        .order("id")
        .range(start, start + 999);
      const first = await readPage(0);
      if (first.error) throw first.error;
      const rows = [...first.data];
      for (let offset = 1000; rows.length === offset; offset += 1000) {
        const page = await readPage(offset);
        if (page.error) throw page.error;
        rows.push(...page.data);
      }
      return rows;
    },
  });

  if (verifiedQ.isPending || weeksQ.isPending) return <CardSkeleton className="h-48" />;
  return (
    <>
      <QueryError error={verifiedQ.error} what="verified advertising figures" />
      <QueryError error={weeksQ.error} what="advertising history" />
      <OwnerAdsGrowth clientId={clientId} month={monthStart(scope.range.to)}
        actions={null}
        weeks={weeksQ.data ?? []} googleExports={verifiedQ.data?.googleExports}
        approvedAds={verifiedQ.data?.sources} />
    </>
  );
}

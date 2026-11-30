import { Megaphone } from "lucide-react";
import { toast } from "sonner";
import { GrowthDashboard } from "@/components/GrowthDashboard";
import { useGrowthRange } from "@/hooks/use-growth-range";
import { includesDate } from "@/lib/reporting-range";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { InfluencerReportView } from "@/components/InfluencerReportView";
import { InfluencerSetupGuide } from "@/components/InfluencerSetupGuide";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { monthKey, monthLabel } from "@/lib/kpi";
import { useMyHotel } from "@/lib/my-hotel";
import { fmtDate } from "@/lib/launch";
import type { InfluencerWorkspace } from "@/lib/influencer-report";

export function OwnerInfluencerDashboard({
  clientId,
  month = monthKey(),
  actions,
}: {
  clientId: string;
  month?: string;
  actions?: ReactNode;
}) {
  const scope = useGrowthRange();
  const { data: hotel } = useMyHotel(clientId);
  const [selected, setSelected] = useState("");
  const query = useQuery({
    queryKey: ["influencer-reports", clientId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("influencer_report_workspace", {
        _client: clientId,
      });
      if (error) throw error;
      return data as InfluencerWorkspace | null;
    },
  });
  const approvedReports = query.data?.reports.filter((r) => r.status === "approved") ?? [];
  const reports = approvedReports.filter(
    (r) => !scope || includesDate(scope.range, r.as_of),
  );
  const report = reports.find((r) => r.id === selected) ?? reports[0];
  return (
    <GrowthDashboard
      title="Influencer Marketing"
      subtitle="Approved creator visits, deliverables and dated performance snapshots."
      icon={<Megaphone />}
      month={report?.month ?? month}
      start={null}
      showChart={false}
      metrics={[]}
      actions={
        <>
          {actions}
          {reports.length > 1 && report ? (
            <Select value={report.id} onValueChange={setSelected}>
              <SelectTrigger aria-label="Influencer report" className="w-full rounded-full sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reports.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.kind === "snapshot" ? "Snapshot · " + fmtDate(r.as_of) : monthLabel(r.month)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </>
      }
    >
      {report ? (
        <InfluencerReportView
          report={report}
          onDownload={() => {
            const hotelName = hotel?.hotel_name?.trim();
            if (!hotelName) {
              toast.error("The property name is unavailable. Please try again.");
              return;
            }
            void import("@/lib/influencer-report-pdf")
              .then(({ downloadInfluencerReportPdf }) =>
                downloadInfluencerReportPdf(report, hotelName),
              )
              .catch(() =>
                toast.error("The report PDF could not be downloaded. Please try again."),
              );
          }}
        />
      ) : (
        query.isPending || query.isError ? (
          <p role={query.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
            {query.isPending ? "Loading influencer reports…" : "Influencer reports could not be loaded."}
          </p>
        ) : approvedReports.length > 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            No approved influencer reports fall within these dates. Adjust the reporting range to
            view earlier reports.
          </p>
        ) : null
      )}
      {!query.isPending && !query.isError && approvedReports.length === 0 ? (
        <InfluencerSetupGuide clientId={clientId} />
      ) : null}
    </GrowthDashboard>
  );
}

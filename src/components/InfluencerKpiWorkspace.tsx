import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { InfluencerReportEditor } from "@/components/InfluencerReportEditor";
import { PageHeader } from "@/components/PageHeader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { demoIn } from "@/lib/demo";
import { previousReportingMonth } from "@/lib/influencer-report";

type InfluencerAssignment = {
  id: string;
  client_id: string;
  clients: { hotel_name: string; city: string | null } | null;
};

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function InfluencerKpiWorkspace() {
  const today = todayInIndia();
  const [selectedPipeline, setSelectedPipeline] = useState("");
  const [month, setMonth] = useState(() => previousReportingMonth(today));
  const assignmentsQuery = useQuery({
    queryKey: ["influencer-report-assignments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_pipelines")
        .select("id, client_id, clients(hotel_name, city), pipelines!inner(code)")
        .eq("pipelines.code", "influencer")
        .neq("status", "ended")
        .not("client_id", "in", demoIn());
      if (error) throw error;
      return (data ?? []) as unknown as InfluencerAssignment[];
    },
  });
  const assignments = assignmentsQuery.data ?? [];
  const selected =
    assignments.find((assignment) => assignment.id === selectedPipeline) ?? assignments[0];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Influencer monthly reports"
        description="Prepare a property report, save it as a draft, then submit it for management approval. Clients only see approved reports."
      />

      <section className="card-surface grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="influencer-report-property">Property</Label>
          <Select
            value={selected?.id ?? ""}
            onValueChange={setSelectedPipeline}
            disabled={assignments.length === 0}
          >
            <SelectTrigger id="influencer-report-property" aria-label="Select hotel">
              <SelectValue placeholder="Select a property" />
            </SelectTrigger>
            <SelectContent>
              {assignments.map((assignment) => (
                <SelectItem key={assignment.id} value={assignment.id}>
                  {assignment.clients?.hotel_name ?? "Unnamed property"}
                  {assignment.clients?.city ? ` · ${assignment.clients.city}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="influencer-report-month">Reporting month</Label>
          <Input
            id="influencer-report-month"
            type="month"
            max={today.slice(0, 7)}
            value={month.slice(0, 7)}
            onChange={(event) => {
              if (event.target.value) setMonth(`${event.target.value}-01`);
            }}
          />
          <p className="text-xs text-muted-foreground">
            Monthly reports cover the selected calendar month. Submit after that month ends.
          </p>
        </div>
      </section>

      {assignmentsQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading assigned influencer properties…
        </p>
      ) : assignmentsQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Influencer assignments could not be loaded: {assignmentsQuery.error.message}
        </p>
      ) : !selected ? (
        <EmptyState
          title="No influencer properties assigned"
          description="Only properties visible to your influencer team assignment appear here."
        />
      ) : (
        <section className="min-w-0 space-y-4">
          <InfluencerReportEditor
            key={`${selected.client_id}-${month}`}
            clientId={selected.client_id}
            selectedMonth={month}
            fullDashboard
          />
        </section>
      )}
    </div>
  );
}

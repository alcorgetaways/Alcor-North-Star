import { PropertyFilter } from "@/components/PropertyFilter";
import { SharedStaffGrowth, hasSharedGrowth } from "@/components/SharedStaffGrowth";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActivityWorkspace, type RecurringTask } from "@/lib/activity-plans";
import { demoIn } from "@/lib/demo";
import { monthKey, monthLabel, previousMonthKey } from "@/lib/kpi";
import { MainKpis, AllKpis } from "@/components/MainKpis";
import { RecurringTasks } from "@/components/RecurringTasks";
import { PipelineRecurringChecklist } from "@/components/PipelineRecurringChecklist";
import { QueryError } from "@/components/Skeletons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function DashboardPipelinePanel({ code, name }: { code: string; name: string }) {
  const { user, isManager } = useAuth();
  const [property, setProperty] = useState("");
  const [month, setMonth] = useState(previousMonthKey(monthKey()));
  const currentMonth = monthKey();
  const properties = useQuery({
    queryKey: ["dashboard-pipeline-properties", user?.id, code],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_pipelines")
        .select("id, client_id, clients!inner(hotel_name), pipelines!inner(code)")
        .eq("pipelines.code", code).neq("status", "ended").not("client_id", "in", demoIn());
      if (error) throw error;
      return (data ?? []).sort((a, b) => a.clients.hotel_name.localeCompare(b.clients.hotel_name));
    },
  });
  const selectedProperty = properties.data?.find((row) => row.id === property) ?? properties.data?.[0];
  const activity = useActivityWorkspace(currentMonth, undefined, code, !isManager);
  const department = useQuery({
    queryKey: ["department-recurring-tasks", user?.id, !isManager],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("department_recurring_workspace", { _mine: !isManager });
      if (error) throw error;
      return (data ?? []) as unknown as RecurringTask[];
    },
  });
  const tasks = [
    ...(activity.data?.tasks ?? []),
    ...(department.data ?? []).filter((task) => task.pipeline === name),
  ];

  return <section aria-label={`${name} dashboard`} className="space-y-5">
    <div className="card-surface space-y-4 p-5">
      <h2 className="text-section-title font-semibold">{name} · Property KPIs</h2>
      {!hasSharedGrowth(code) ? <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-56 space-y-2">
          <Label htmlFor="dashboard-property">Property</Label>
          <Select value={selectedProperty?.id ?? ""} onValueChange={setProperty}>
            <SelectTrigger id="dashboard-property"><SelectValue placeholder="Select a property" /></SelectTrigger>
            <SelectContent>{properties.data?.map((row) => <SelectItem key={row.id} value={row.id}>{row.clients.hotel_name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="dashboard-kpi-month">KPI month</Label>
          <Input id="dashboard-kpi-month" type="month" className="w-44" value={month.slice(0, 7)} onChange={(event) => {
            if (event.target.value) setMonth(`${event.target.value}-01`);
          }} />
        </div>
      </div> : null}
      <QueryError error={properties.error} what="pipeline properties" />
      {properties.isLoading ? <p className="text-sm text-muted-foreground">Loading properties…</p> : selectedProperty && hasSharedGrowth(code) ? <SharedStaffGrowth code={code} clientId={selectedProperty.client_id} month={month} propertyPicker={<PropertyFilter selectedId={selectedProperty.id} onSelect={setProperty} showInternalToggle={false} options={(properties.data ?? []).map((row) => ({ id: row.id, name: row.clients.hotel_name, internal: false }))} />} /> : selectedProperty ? <>
        <MainKpis clientPipelineId={selectedProperty.id} month={month} />
        <h3 className="text-sm font-semibold text-foreground">All KPIs</h3>
        <AllKpis clientPipelineId={selectedProperty.id} month={month} />
      </> : !properties.error ? <p className="text-sm text-muted-foreground">No visible property assignments for this pipeline.</p> : null}
    </div>
    <div className="card-surface space-y-4 p-5">
      <h2 className="text-section-title font-semibold">{name} · Recurring work · {monthLabel(currentMonth)}</h2>
      <QueryError error={activity.error} what="recurring activity tasks" />
      <QueryError error={department.error} what="department recurring tasks" />
      {activity.isLoading || department.isLoading ? <p className="text-sm text-muted-foreground">Loading recurring tasks…</p> : <RecurringTasks key={code} tasks={tasks} />}
    </div>
    <PipelineRecurringChecklist code={code} />
  </section>;
}

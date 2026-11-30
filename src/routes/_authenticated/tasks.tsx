import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { useActivityWorkspace } from "@/lib/activity-plans";
import { monthKey } from "@/lib/kpi";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedPill } from "@/components/SegmentedPill";
import { TaskBoard } from "@/components/team-tasks/TaskBoard";
import {
  RecurringRules,
  TaskActivity,
  TaskDashboard,
  TaskSettings,
  TaskTemplates,
} from "@/components/team-tasks/TaskInsights";

const VIEWS = ["list", "recurring", "dashboard", "activity", "templates", "settings"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = {
  list: "Tasks",
  recurring: "Recurring",
  dashboard: "Dashboard",
  activity: "Activity",
  templates: "Templates",
  settings: "Settings",
};

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — Alcor North Star" },
      { name: "description", content: "Delegate tasks, recurring KRAs, checklists and reminders." },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { view?: View; task?: string } => ({
    ...(VIEWS.includes(search["view"] as View) ? { view: search["view"] as View } : {}),
    ...(typeof search["task"] === "string" && /^[0-9a-f-]{36}$/i.test(search["task"])
      ? { task: search["task"] }
      : {}),
  }),
  component: TasksPage,
});

function TasksPage() {
  const { isManager } = useAuth();
  const { view = "list", task } = Route.useSearch();
  const navigate = useNavigate({ from: "/tasks" });
  // Hotel pipelines this person works on (for hotel tasks); internal tasks need none.
  const activity = useActivityWorkspace(monthKey(), undefined, undefined, true);
  const pipelines = activity.data?.pipelines ?? [];
  const views = VIEWS.filter((v) => v !== "settings" || isManager);
  const go = (next: { view?: View; task?: string }) => void navigate({ search: next });
  return (
    <div className="space-y-5">
      <PageHeader
        title="Tasks"
        description="Assign work to anyone, repeat KRAs, tick checklists and see who is on track."
        tabs={
          <SegmentedPill
            ariaLabel="Task sections"
            value={view}
            onChange={(v) => go({ view: v as View })}
            items={views.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
          />
        }
      />
      {view === "list" ? <TaskBoard pipelines={pipelines} focusTaskId={task} /> : null}
      {view === "recurring" ? <RecurringRules pipelines={pipelines} /> : null}
      {view === "dashboard" ? <TaskDashboard pipelines={pipelines} /> : null}
      {view === "activity" ? (
        <TaskActivity pipelines={pipelines} onOpen={(id) => go({ view: "list", task: id })} />
      ) : null}
      {view === "templates" ? <TaskTemplates /> : null}
      {view === "settings" ? <TaskSettings /> : null}
    </div>
  );
}

import type { ActivityPipeline } from "@/lib/activity-plans";
import { TaskBoard } from "@/components/team-tasks/TaskBoard";

/** My Tasks page: open delegated tasks assigned to me. The full module lives on /tasks. */
export function ManualTasks({ pipelines }: { pipelines: ActivityPipeline[] }) {
  return <TaskBoard pipelines={pipelines} compact />;
}

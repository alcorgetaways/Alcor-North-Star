/** GMB launch checklist items intentionally retired from the onboarding workflow. */
const REMOVED_GMB_ONBOARDING_NAMES = new Set([
  "Seed the Q&A section with the top guest questions",
  "Complete the onboarding report and share it with the client",
  "Hand over to the monthly GBP routine",
]);

type OnboardingTaskIdentity = {
  module_code?: string | null;
  code?: string | null;
  name?: string | null;
  phase?: string | null;
  assignee_id?: string | null;
};

export function isRemovedGmbOnboardingTask(task: OnboardingTaskIdentity): boolean {
  if (task.module_code?.toUpperCase() !== "GMB") return false;
  if (task.phase != null && task.phase !== "onboarding") return false;
  return REMOVED_GMB_ONBOARDING_NAMES.has(task.name ?? "");
}

/** BD's finance-owned handoff items now live under the FIN module. */
const MOVED_BD_FINANCE_CODES = new Set(["BD.01", "BD.04", "BD.08", "BD.09"]);

export function isMovedBdFinanceOnboardingTask(task: OnboardingTaskIdentity): boolean {
  if (task.module_code?.toUpperCase() !== "BD") return false;
  if (task.phase != null && task.phase !== "onboarding") return false;
  return MOVED_BD_FINANCE_CODES.has(task.code ?? "");
}

/** Assigned specialist tasks stay in the assignee's My Tasks list, but are
 * omitted from the shared launch module checklist. */
export function isSpecialistAssignedCoreTask(task: OnboardingTaskIdentity): boolean {
  if (task.phase != null && task.phase !== "onboarding") return false;
  const moduleCode = task.module_code?.toUpperCase();
  return (moduleCode === "AM" && task.code === "AM.10") ||
    (moduleCode === "BD" && task.code === "BD.06");
}

/** The old AM.09 row is retired; its replacement is the Day 0 GMB.N01 task. */
export function isRetiredAm09Task(task: OnboardingTaskIdentity): boolean {
  return task.phase == null || task.phase === "onboarding"
    ? task.module_code?.toUpperCase() === "AM" && task.code === "AM.09"
    : false;
}

/** These onboarding rows stay in the assigned specialist's task scope. */
export function isAssignedOnboardingTaskOwnedBySomeoneElse(task: OnboardingTaskIdentity, userId: string | undefined): boolean {
  if (task.phase != null && task.phase !== "onboarding") return false;
  const moduleCode = task.module_code?.toUpperCase();
  const assignedOnly = moduleCode === "INF" || (moduleCode === "GMB" && task.code === "GMB.N01");
  return assignedOnly && task.assignee_id !== userId;
}

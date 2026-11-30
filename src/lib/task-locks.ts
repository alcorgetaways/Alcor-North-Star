/**
 * Gate A lock state for task lists (QA-22). Every screen derives the "Locked"
 * chip from the same tasks_gate_a_locked RPC result through this helper, so a
 * chip can never disagree with the lock. On error we fail closed (locked) so
 * work beyond Gate A is never opened by a failed check.
 */
export function isGateLocked(
  rows: Map<string, boolean> | Array<{ task_id: string; locked: boolean }> | null | undefined,
  taskId: string,
  errored: boolean,
): boolean {
  if (errored) return true;
  if (!rows) return false;
  if (rows instanceof Map) return Boolean(rows.get(taskId));
  return Boolean(rows.find((r) => r.task_id === taskId)?.locked);
}

export function gateLockMessage(code: string): string {
  return isCoreGateTask(code)
    ? "Locked: waiting for Day 0 and Gate A"
    : "Locked: waiting for Gate A";
}

export function canOverrideGateLock(code: string): boolean {
  return !isCoreGateTask(code);
}

function isCoreGateTask(code: string): boolean {
  return code === "AM.10" || code === "BD.06";
}

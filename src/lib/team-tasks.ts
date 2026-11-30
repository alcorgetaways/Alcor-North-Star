/**
 * Task Delegation rules shared by the Tasks screens (pure functions, unit-tested).
 * The database enforces access, remarks and completion gates; these only shape the UI.
 */

export type TeamTask = {
  id: string;
  client_pipeline_id: string | null;
  department_pipeline_id: string | null;
  parent_task_id: string | null;
  recurrence_id: string | null;
  title: string;
  description: string | null;
  assignee_id: string;
  assigned_by: string;
  subscriber_ids: string[];
  due_date: string;
  due_time: string | null;
  end_date: string | null;
  frequency: string;
  category: string | null;
  priority: string;
  tags: string[];
  status: string;
  requires_photo: boolean;
  reopened_count: number;
  completion_note: string | null;
  completed_at: string | null;
  completed_by: string | null;
  created_at: string;
  updated_at: string;
};

export const TASK_STATUS: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  waiting: "Waiting",
  done: "Done",
  cancelled: "Cancelled",
};
export const OPEN_STATUSES = ["not_started", "in_progress", "waiting"] as const;
export const isOpen = (t: Pick<TeamTask, "status">) =>
  t.status !== "done" && t.status !== "cancelled";

export type TaskTab = "mine" | "delegated" | "loop" | "all";
export const TAB_LABEL: Record<TaskTab, string> = {
  mine: "My tasks",
  delegated: "Delegated",
  loop: "In the loop",
  all: "All tasks",
};

/** Which tasks belong in a tab. "all" = everything the database lets this person read. */
export function tasksForTab(tasks: TeamTask[], tab: TaskTab, me: string): TeamTask[] {
  if (tab === "mine") return tasks.filter((t) => t.assignee_id === me);
  if (tab === "delegated") return tasks.filter((t) => t.assigned_by === me && t.assignee_id !== me);
  if (tab === "loop")
    return tasks.filter((t) => t.subscriber_ids.includes(me) && t.assignee_id !== me);
  return tasks;
}

/** "All tasks" only makes sense when the person can read someone else's tasks beyond delegated/loop. */
export function showsAllTab(tasks: TeamTask[], me: string, isManagement: boolean) {
  return (
    isManagement ||
    tasks.some(
      (t) => t.assignee_id !== me && t.assigned_by !== me && !t.subscriber_ids.includes(me),
    )
  );
}

/** Overdue is derived: open and past its due date (and due time, when set) in IST. */
export function isTaskOverdue(
  t: Pick<TeamTask, "status" | "due_date" | "due_time">,
  now = new Date(),
) {
  if (!isOpen(t)) return false;
  const istNow = new Date(now.getTime() + 330 * 60_000).toISOString();
  const today = istNow.slice(0, 10);
  if (t.due_date < today) return true;
  if (t.due_date > today || !t.due_time) return false;
  return istNow.slice(11, 16) > t.due_time.slice(0, 5);
}

export type TaskFilters = {
  q: string;
  status: string;
  priority: string;
  person: string;
  tag: string;
  from: string;
  to: string;
};
export const NO_FILTERS: TaskFilters = {
  q: "",
  status: "open",
  priority: "all",
  person: "all",
  tag: "",
  from: "",
  to: "",
};

export function applyFilters(tasks: TeamTask[], f: TaskFilters, now = new Date()): TeamTask[] {
  const q = f.q.trim().toLowerCase();
  const tag = f.tag.trim().toLowerCase();
  return tasks.filter((t) => {
    if (f.status === "open" && !isOpen(t)) return false;
    if (f.status === "overdue" && !isTaskOverdue(t, now)) return false;
    if (!["open", "overdue", "all"].includes(f.status) && t.status !== f.status) return false;
    if (f.priority !== "all" && t.priority !== f.priority) return false;
    if (f.person !== "all" && t.assignee_id !== f.person && t.assigned_by !== f.person)
      return false;
    if (tag && !t.tags.some((x) => x.toLowerCase() === tag)) return false;
    if (f.from && t.due_date < f.from) return false;
    if (f.to && t.due_date > f.to) return false;
    if (
      q &&
      !`${t.title} ${t.description ?? ""} ${t.category ?? ""} ${t.tags.join(" ")}`
        .toLowerCase()
        .includes(q)
    )
      return false;
    return true;
  });
}

/** Traffic light per person for a month (AB rule): green = every task done, yellow = some, red = none. */
export type Light = "green" | "yellow" | "red";
export type PersonScore = {
  person: string;
  total: number;
  done: number;
  overdue: number;
  light: Light;
};
export function trafficLight(tasks: TeamTask[], month: string, now = new Date()): PersonScore[] {
  const rows = new Map<string, PersonScore>();
  for (const t of tasks) {
    if (!t.due_date.startsWith(month) || t.status === "cancelled") continue;
    const r = rows.get(t.assignee_id) ?? {
      person: t.assignee_id,
      total: 0,
      done: 0,
      overdue: 0,
      light: "red" as Light,
    };
    r.total += 1;
    if (t.status === "done") r.done += 1;
    if (isTaskOverdue(t, now)) r.overdue += 1;
    rows.set(t.assignee_id, r);
  }
  return [...rows.values()]
    .map((r) => ({
      ...r,
      light: (r.done === r.total ? "green" : r.done > 0 ? "yellow" : "red") as Light,
    }))
    .sort((a, b) => a.done / a.total - b.done / b.total || b.overdue - a.overdue);
}

export type RecurrenceKind =
  "daily" | "weekly" | "monthly" | "yearly" | "every_n_days" | "every_n_weeks" | "every_n_months";
export const RECURRENCE_LABEL: Record<RecurrenceKind, string> = {
  daily: "Daily (skips week-offs and holidays)",
  weekly: "Weekly on chosen days",
  monthly: "Monthly on chosen dates",
  yearly: "Every year on the start date",
  every_n_days: "Every N days",
  every_n_weeks: "Every N weeks on chosen days",
  every_n_months: "Every N months on the start date",
};
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type RecurrenceDraft = {
  kind: RecurrenceKind;
  weekdays: number[];
  month_days: number[];
  interval_n: number;
  start_date: string;
  end_date: string;
};
export function recurrenceError(r: RecurrenceDraft): string | null {
  if (!r.start_date) return "Choose a start date.";
  if (r.end_date && r.end_date < r.start_date) return "End date cannot be before the start date.";
  if ((r.kind === "weekly" || r.kind === "every_n_weeks") && !r.weekdays.length)
    return "Pick at least one weekday.";
  if (r.kind === "monthly" && !r.month_days.length) return "Pick at least one date of the month.";
  if (
    r.kind.startsWith("every_n") &&
    (!Number.isInteger(r.interval_n) || r.interval_n < 1 || r.interval_n > 365)
  )
    return "Repeat interval must be 1–365.";
  return null;
}
export function describeRecurrence(
  r: Pick<RecurrenceDraft, "kind" | "weekdays" | "month_days" | "interval_n">,
): string {
  const days = [...r.weekdays]
    .sort()
    .map((d) => WEEKDAYS[d])
    .join(", ");
  const dates = [...r.month_days]
    .sort((a, b) => a - b)
    .map((d) => (d === 0 ? "last day" : String(d)))
    .join(", ");
  switch (r.kind) {
    case "daily":
      return "Every working day";
    case "weekly":
      return `Every ${days}`;
    case "monthly":
      return `Monthly on ${dates}`;
    case "yearly":
      return "Every year";
    case "every_n_days":
      return `Every ${r.interval_n} days`;
    case "every_n_weeks":
      return `Every ${r.interval_n} weeks on ${days}`;
    case "every_n_months":
      return `Every ${r.interval_n} months`;
  }
}

/** Reminder offset → words. Negative = before the due time. */
export function reminderLabel(offsetMinutes: number): string {
  const abs = Math.abs(offsetMinutes);
  const [n, unit] =
    abs % 1440 === 0 && abs
      ? [abs / 1440, "day"]
      : abs % 60 === 0 && abs
        ? [abs / 60, "hour"]
        : [abs, "minute"];
  if (!abs) return "At the due time";
  return `${n} ${unit}${n === 1 ? "" : "s"} ${offsetMinutes < 0 ? "before" : "after"} due`;
}
export function reminderOffset(
  amount: number,
  unit: "minutes" | "hours" | "days",
  when: "before" | "after",
) {
  const mins = amount * (unit === "days" ? 1440 : unit === "hours" ? 60 : 1);
  return when === "before" ? -mins : mins;
}

/** CSV export (Excel-safe: quoted, formula-looking cells prefixed with '). */
export function toCsv(rows: string[][]): string {
  const cell = (v: string) => {
    const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n");
}

/** Minimal RFC-4180 parser for bulk import. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cur = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export const IMPORT_HEADERS = [
  "title",
  "assignee_email",
  "due_date",
  "priority",
  "description",
  "tags",
] as const;
export type ImportRow = {
  title: string;
  assignee_id: string;
  due_date: string;
  priority: string;
  description: string | null;
  tags: string[];
};
/** Validate an import sheet. Returns good rows and per-line problems (line numbers are 1-based incl. header). */
export function validateImport(
  rows: string[][],
  emailToId: Map<string, string>,
): { ok: ImportRow[]; problems: string[] } {
  const problems: string[] = [];
  const ok: ImportRow[] = [];
  if (!rows.length) return { ok, problems: ["The file is empty."] };
  const head = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (name: string) => head.indexOf(name);
  for (const need of ["title", "assignee_email", "due_date"])
    if (col(need) < 0) problems.push(`Missing column "${need}".`);
  if (problems.length) return { ok, problems };
  if (rows.length > 501) return { ok, problems: ["Import at most 500 tasks at a time."] };
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");
    const title = get("title");
    const id = emailToId.get(get("assignee_email").toLowerCase());
    const due = get("due_date");
    const priority = (get("priority") || "medium").toLowerCase();
    if (!title) return problems.push(`Line ${line}: title is empty.`);
    if (!id)
      return problems.push(
        `Line ${line}: no active team member with email "${get("assignee_email")}".`,
      );
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)))
      return problems.push(`Line ${line}: due_date must be YYYY-MM-DD.`);
    if (!["low", "medium", "high"].includes(priority))
      return problems.push(`Line ${line}: priority must be low, medium or high.`);
    ok.push({
      title: title.slice(0, 180),
      assignee_id: id,
      due_date: due,
      priority,
      description: get("description") || null,
      tags: get("tags")
        .split(/[;|]/)
        .map((x) => x.trim())
        .filter(Boolean),
    });
    return undefined;
  });
  return { ok, problems };
}

export function cleanTags(input: string): string[] {
  return [
    ...new Set(
      input
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].slice(0, 10);
}

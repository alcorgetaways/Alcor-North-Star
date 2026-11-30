import { describe, expect, it } from "vitest";
import {
  applyFilters,
  describeRecurrence,
  isTaskOverdue,
  NO_FILTERS,
  parseCsv,
  recurrenceError,
  reminderLabel,
  reminderOffset,
  showsAllTab,
  tasksForTab,
  toCsv,
  trafficLight,
  validateImport,
  cleanTags,
  type TeamTask,
} from "./team-tasks";

const base: TeamTask = {
  id: "t",
  client_pipeline_id: null,
  department_pipeline_id: null,
  parent_task_id: null,
  recurrence_id: null,
  title: "Post reel",
  description: null,
  assignee_id: "a",
  assigned_by: "b",
  subscriber_ids: [],
  due_date: "2026-11-19",
  due_time: null,
  end_date: null,
  frequency: "One-time",
  category: null,
  priority: "medium",
  tags: [],
  status: "not_started",
  requires_photo: false,
  reopened_count: 0,
  completion_note: null,
  completed_at: null,
  completed_by: null,
  created_at: "",
  updated_at: "",
};
const t = (o: Partial<TeamTask>): TeamTask => ({ ...base, ...o });
// 19 Nov 2026 12:00 IST
const NOW = new Date("2026-11-19T06:30:00Z");

describe("tabs", () => {
  const list = [
    t({ id: "1", assignee_id: "me" }),
    t({ id: "2", assigned_by: "me" }),
    t({ id: "3", subscriber_ids: ["me"] }),
    t({ id: "4" }),
  ];
  it("splits my / delegated / in the loop", () => {
    expect(tasksForTab(list, "mine", "me").map((x) => x.id)).toEqual(["1"]);
    expect(tasksForTab(list, "delegated", "me").map((x) => x.id)).toEqual(["2"]);
    expect(tasksForTab(list, "loop", "me").map((x) => x.id)).toEqual(["3"]);
    expect(tasksForTab(list, "all", "me")).toHaveLength(4);
  });
  it("shows All only when someone else's task is readable", () => {
    expect(showsAllTab(list.slice(0, 3), "me", false)).toBe(false);
    expect(showsAllTab(list, "me", false)).toBe(true);
    expect(showsAllTab([], "me", true)).toBe(true);
  });
});

describe("overdue", () => {
  it("uses IST date and due time", () => {
    expect(isTaskOverdue(t({ due_date: "2026-11-18" }), NOW)).toBe(true);
    expect(isTaskOverdue(t({ due_date: "2026-11-19" }), NOW)).toBe(false);
    expect(isTaskOverdue(t({ due_date: "2026-11-19", due_time: "11:00:00" }), NOW)).toBe(true);
    expect(isTaskOverdue(t({ due_date: "2026-11-19", due_time: "13:00" }), NOW)).toBe(false);
    expect(isTaskOverdue(t({ due_date: "2026-11-01", status: "done" }), NOW)).toBe(false);
  });
});

describe("filters", () => {
  it("filters by status, tag, person and text", () => {
    const list = [
      t({ id: "1", tags: ["GBP"] }),
      t({ id: "2", status: "done" }),
      t({ id: "3", due_date: "2026-11-10", title: "Audit" }),
    ];
    expect(applyFilters(list, NO_FILTERS, NOW).map((x) => x.id)).toEqual(["1", "3"]);
    expect(applyFilters(list, { ...NO_FILTERS, status: "overdue" }, NOW).map((x) => x.id)).toEqual([
      "3",
    ]);
    expect(applyFilters(list, { ...NO_FILTERS, tag: "gbp" }, NOW).map((x) => x.id)).toEqual(["1"]);
    expect(
      applyFilters(list, { ...NO_FILTERS, status: "all", q: "audit" }, NOW).map((x) => x.id),
    ).toEqual(["3"]);
  });
});

describe("traffic light", () => {
  it("green all done, yellow some, red none; cancelled ignored", () => {
    const rows = trafficLight(
      [
        t({ assignee_id: "g", status: "done" }),
        t({ assignee_id: "y", status: "done" }),
        t({ assignee_id: "y" }),
        t({ assignee_id: "r" }),
        t({ assignee_id: "r", status: "cancelled" }),
        t({ assignee_id: "x", due_date: "2026-10-01" }),
      ],
      "2026-11",
      NOW,
    );
    expect(Object.fromEntries(rows.map((r) => [r.person, r.light]))).toEqual({
      g: "green",
      y: "yellow",
      r: "red",
    });
    expect(rows[0]!.person).toBe("r");
  });
});

describe("recurrence", () => {
  it("validates and describes", () => {
    const r = {
      kind: "weekly" as const,
      weekdays: [],
      month_days: [],
      interval_n: 1,
      start_date: "2026-11-19",
      end_date: "",
    };
    expect(recurrenceError(r)).toMatch(/weekday/);
    expect(recurrenceError({ ...r, weekdays: [1] })).toBeNull();
    expect(recurrenceError({ ...r, kind: "monthly" })).toMatch(/date/);
    expect(recurrenceError({ ...r, weekdays: [1], end_date: "2026-11-01" })).toMatch(/End date/);
    expect(describeRecurrence({ ...r, weekdays: [5, 1] })).toBe("Every Mon, Fri");
    expect(describeRecurrence({ ...r, kind: "monthly", month_days: [0, 15] })).toBe(
      "Monthly on last day, 15",
    );
  });
});

describe("reminders", () => {
  it("round-trips offsets", () => {
    expect(reminderOffset(2, "hours", "before")).toBe(-120);
    expect(reminderLabel(-120)).toBe("2 hours before due");
    expect(reminderLabel(1440)).toBe("1 day after due");
    expect(reminderLabel(-30)).toBe("30 minutes before due");
    expect(reminderLabel(0)).toBe("At the due time");
  });
});

describe("csv", () => {
  it("escapes and neutralises formulas", () => {
    expect(toCsv([["a,b", "=SUM(1)", 'say "hi"']])).toBe('"a,b",\'=SUM(1),"say ""hi"""');
  });
  it("parses quoted cells and CRLF", () => {
    expect(parseCsv('title,x\r\n"a, b","c""d"\r\n\r\n')).toEqual([
      ["title", "x"],
      ["a, b", 'c"d'],
    ]);
  });
  it("validates import rows", () => {
    const ids = new Map([["ravi@alcor.in", "u1"]]);
    const { ok, problems } = validateImport(
      parseCsv(
        "title,assignee_email,due_date,priority,tags\nCall,RAVI@alcor.in,2026-11-20,high,a;b\n,ravi@alcor.in,2026-11-20,,\nX,nobody@x.in,2026-11-20,,\nY,ravi@alcor.in,20-11-2026,,",
      ),
      ids,
    );
    expect(ok).toEqual([
      {
        title: "Call",
        assignee_id: "u1",
        due_date: "2026-11-20",
        priority: "high",
        description: null,
        tags: ["a", "b"],
      },
    ]);
    expect(problems).toHaveLength(3);
    expect(validateImport([["title"]], ids).problems[0]).toMatch(/assignee_email/);
  });
  it("cleans tags", () => {
    expect(cleanTags(" a, b ,a,,")).toEqual(["a", "b"]);
  });
});

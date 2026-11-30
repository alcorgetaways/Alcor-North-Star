import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { ActivityPipeline } from "@/lib/activity-plans";
import {
  cleanTags,
  describeRecurrence,
  isTaskOverdue,
  TASK_STATUS,
  trafficLight,
  WEEKDAYS,
  type RecurrenceKind,
  type TeamTask,
} from "@/lib/team-tasks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { TASKS_KEY, useStaffEmails, useTeamTasks, useTemplates } from "./data";
import { useTaskNames } from "./TaskBoard";
import { Field } from "./TaskForm";

const LIGHT = { green: "bg-emerald-500", yellow: "bg-amber-400", red: "bg-red-500" } as const;
const thisMonth = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);

/** Month dashboard: totals, per-person traffic light, category table. */
export function TaskDashboard({
  pipelines,
  onPerson,
}: {
  pipelines: ActivityPipeline[];
  onPerson?: (id: string) => void;
}) {
  const tasks = useTeamTasks();
  const { name } = useTaskNames(pipelines);
  const [month, setMonth] = useState(thisMonth);
  const inMonth = (tasks.data ?? []).filter(
    (t) => t.due_date.startsWith(month) && t.status !== "cancelled",
  );
  const rows = trafficLight(inMonth, month);
  const done = inMonth.filter((t) => t.status === "done").length;
  const overdue = inMonth.filter((t) => isTaskOverdue(t)).length;
  const onTime = inMonth.filter(
    (t) => t.status === "done" && t.completed_at && t.completed_at.slice(0, 10) <= t.due_date,
  ).length;
  const cats = new Map<string, { total: number; done: number }>();
  for (const t of inMonth) {
    const k = t.category || "Uncategorised";
    const c = cats.get(k) ?? { total: 0, done: 0 };
    c.total++;
    if (t.status === "done") c.done++;
    cats.set(k, c);
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-section-title font-semibold">Task dashboard</h2>
          <p className="text-label text-muted-foreground">
            Green = all tasks done, yellow = some, red = none.
          </p>
        </div>
        <Input
          type="month"
          className="w-44"
          value={month}
          onChange={(e) => setMonth(e.target.value || thisMonth())}
          aria-label="Month"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Tasks due", inMonth.length],
          ["Done", done],
          ["Done on time", onTime],
          ["Overdue now", overdue],
        ].map(([l, v]) => (
          <div key={String(l)} className="rounded-xl border bg-card p-4">
            <p className="text-label text-muted-foreground">{l}</p>
            <p className="text-2xl font-semibold">{v}</p>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="grid grid-cols-[1.5rem_minmax(0,2fr)_repeat(3,minmax(4rem,1fr))] gap-3 border-b bg-muted/40 px-4 py-2 text-label font-medium text-muted-foreground">
          <span />
          <span>Person</span>
          <span>Done</span>
          <span>Total</span>
          <span>Overdue</span>
        </div>
        {rows.map((r) => (
          <button
            key={r.person}
            type="button"
            onClick={() => onPerson?.(r.person)}
            className="grid w-full grid-cols-[1.5rem_minmax(0,2fr)_repeat(3,minmax(4rem,1fr))] items-center gap-3 border-b px-4 py-2 text-left text-sm last:border-b-0 hover:bg-muted/30"
          >
            <span className={cn("h-3 w-3 rounded-full", LIGHT[r.light])} aria-label={r.light} />
            <span className="truncate">{name(r.person)}</span>
            <span>{r.done}</span>
            <span>{r.total}</span>
            <span className={r.overdue ? "text-destructive" : ""}>{r.overdue}</span>
          </button>
        ))}
        {!rows.length ? (
          <p className="p-4 text-sm text-muted-foreground">No tasks due this month.</p>
        ) : null}
      </div>
      {cats.size ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(4rem,1fr))] gap-3 border-b bg-muted/40 px-4 py-2 text-label font-medium text-muted-foreground">
            <span>Category</span>
            <span>Done</span>
            <span>Total</span>
            <span>% done</span>
          </div>
          {[...cats]
            .sort((a, b) => b[1].total - a[1].total)
            .map(([k, c]) => (
              <div
                key={k}
                className="grid grid-cols-[minmax(0,2fr)_repeat(3,minmax(4rem,1fr))] gap-3 border-b px-4 py-2 text-sm last:border-b-0"
              >
                <span>{k}</span>
                <span>{c.done}</span>
                <span>{c.total}</span>
                <span>{Math.round((c.done / c.total) * 100)}%</span>
              </div>
            ))}
        </div>
      ) : null}
    </section>
  );
}

type Hist = {
  id: string;
  task_id: string;
  actor_id: string | null;
  event: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown>;
  created_at: string;
};
/** Activity feed: every change on tasks this person can see (history follows task visibility). */
export function TaskActivity({
  pipelines,
  onOpen,
}: {
  pipelines: ActivityPipeline[];
  onOpen?: (taskId: string) => void;
}) {
  const { name } = useTaskNames(pipelines);
  const feed = useQuery({
    queryKey: ["task-activity"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("manual_task_history")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as Hist[];
    },
  });
  const label = (h: Hist) => {
    const title = String(h.after_state["title"] ?? "Task");
    if (h.event === "created")
      return `${name(h.actor_id ?? (h.after_state["assigned_by"] as string))} assigned “${title}” to ${name(h.after_state["assignee_id"] as string)}`;
    if (h.event === "status_changed")
      return `${name(h.actor_id)} moved “${title}” to ${TASK_STATUS[String(h.after_state["status"])] ?? h.after_state["status"]}${h.after_state["completion_note"] ? ` — “${String(h.after_state["completion_note"])}”` : ""}`;
    return `${name(h.actor_id)} updated “${title}”`;
  };
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-section-title font-semibold">Activity</h2>
        <p className="text-label text-muted-foreground">Latest 200 changes on tasks you can see.</p>
      </div>
      {feed.error ? (
        <p role="alert" className="text-sm text-destructive">
          {(feed.error as Error).message}
        </p>
      ) : null}
      <div className="space-y-2">
        {(feed.data ?? []).map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => onOpen?.(h.task_id)}
            className="block w-full border-l-2 border-primary/30 pl-3 text-left hover:bg-muted/30"
          >
            <p className="text-sm">{label(h)}</p>
            <p className="text-label text-muted-foreground">
              {new Date(h.created_at).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </p>
          </button>
        ))}
        {feed.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !(feed.data ?? []).length ? (
          <p className="text-sm text-muted-foreground">No activity yet.</p>
        ) : null}
      </div>
    </section>
  );
}

type Rule = {
  id: string;
  title: string;
  assignee_id: string;
  assigned_by: string;
  kind: RecurrenceKind;
  weekdays: number[];
  month_days: number[];
  interval_n: number;
  start_date: string;
  end_date: string | null;
  due_time: string | null;
  active: boolean;
  checklist: string[];
};
/** Recurring tasks (KRAs): list, pause/resume, end. Copies are generated daily at 00:05 IST. */
export function RecurringRules({ pipelines }: { pipelines: ActivityPipeline[] }) {
  const qc = useQueryClient();
  const { user, isManager } = useAuth();
  const { name } = useTaskNames(pipelines);
  const rules = useQuery({
    queryKey: ["task-recurrences"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("manual_task_recurrences")
        .select("*")
        .order("active", { ascending: false })
        .order("title");
      if (error) throw error;
      return (data ?? []) as unknown as Rule[];
    },
  });
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["task-recurrences"] });
      void qc.invalidateQueries({ queryKey: TASKS_KEY });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-section-title font-semibold">Recurring tasks (KRAs)</h2>
        <p className="text-label text-muted-foreground">
          Create one with “Assign task” → Repeat. A copy appears on each due day (00:05 IST); daily
          ones skip week-offs and holidays.
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        {(rules.data ?? []).map((r) => {
          const canEdit = isManager || r.assigned_by === user?.id;
          return (
            <div
              key={r.id}
              className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className={cn("font-medium", !r.active && "text-muted-foreground line-through")}>
                  {r.title}
                </p>
                <p className="text-label text-muted-foreground">
                  {describeRecurrence(r)}
                  {r.due_time ? ` · ${r.due_time.slice(0, 5)} IST` : ""} · {name(r.assignee_id)} ·
                  from {r.start_date}
                  {r.end_date ? ` to ${r.end_date}` : ""}
                  {r.checklist.length ? ` · ${r.checklist.length} checklist items` : ""}
                </p>
              </div>
              {canEdit ? (
                <label className="flex items-center gap-2 text-label">
                  {r.active ? "Active" : "Paused"}
                  <Switch
                    checked={r.active}
                    onCheckedChange={(v) =>
                      run.mutate(() =>
                        supabase
                          .from("manual_task_recurrences")
                          .update({ active: v })
                          .eq("id", r.id),
                      )
                    }
                  />
                </label>
              ) : (
                <span className="text-label">{r.active ? "Active" : "Paused"}</span>
              )}
            </div>
          );
        })}
        {!(rules.data ?? []).length ? (
          <p className="p-4 text-sm text-muted-foreground">
            {rules.isLoading ? "Loading…" : "No recurring tasks yet."}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** Task templates: reusable title + checklist. Shared ones are visible to the whole team. */
export function TaskTemplates() {
  const qc = useQueryClient();
  const { user, isManager } = useAuth();
  const templates = useTemplates();
  const [d, setD] = useState({
    title: "",
    description: "",
    checklist: "",
    priority: "medium",
    category: "",
    tags: "",
    shared: true,
  });
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["task-templates"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-section-title font-semibold">Templates</h2>
        <p className="text-label text-muted-foreground">
          Pick a template when assigning a task to fill the title, checklist and tags.
        </p>
      </div>
      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2">
        <Field label="Title *">
          <Input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
        </Field>
        <Field label="Category">
          <Input value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })} />
        </Field>
        <Field label="Description" className="sm:col-span-2">
          <Textarea
            rows={2}
            value={d.description}
            onChange={(e) => setD({ ...d, description: e.target.value })}
          />
        </Field>
        <Field label="Checklist (one per line)" className="sm:col-span-2">
          <Textarea
            rows={3}
            value={d.checklist}
            onChange={(e) => setD({ ...d, checklist: e.target.value })}
          />
        </Field>
        <Field label="Tags (comma separated)">
          <Input value={d.tags} onChange={(e) => setD({ ...d, tags: e.target.value })} />
        </Field>
        <Field label="Priority">
          <Select value={d.priority} onValueChange={(v) => setD({ ...d, priority: v })}>
            <SelectTrigger aria-label="Priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="high">High</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={d.shared}
            onCheckedChange={(v) => setD({ ...d, shared: v === true })}
          />
          Share with the team
        </label>
        <div className="flex justify-end">
          <Button
            disabled={!d.title.trim() || run.isPending}
            onClick={() =>
              run.mutate(async () => {
                const r = await supabase.from("manual_task_templates").insert({
                  title: d.title.trim(),
                  description: d.description.trim() || null,
                  checklist: d.checklist
                    .split("\n")
                    .map((x) => x.trim())
                    .filter(Boolean),
                  priority: d.priority,
                  category: d.category.trim() || null,
                  tags: cleanTags(d.tags),
                  shared: d.shared,
                  created_by: user!.id,
                });
                if (!r.error)
                  setD({
                    title: "",
                    description: "",
                    checklist: "",
                    priority: "medium",
                    category: "",
                    tags: "",
                    shared: true,
                  });
                return r;
              })
            }
          >
            Save template
          </Button>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        {(templates.data ?? []).map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-3 border-b px-4 py-3 text-sm last:border-b-0"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t.title}</p>
              <p className="text-label text-muted-foreground">
                {t.checklist.length} checklist items · {t.priority}
                {t.category ? ` · ${t.category}` : ""}
                {t.shared ? " · shared" : " · private"}
              </p>
            </div>
            {t.created_by === user?.id || isManager ? (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Delete ${t.title}`}
                onClick={() =>
                  run.mutate(() => supabase.from("manual_task_templates").delete().eq("id", t.id))
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        ))}
        {!(templates.data ?? []).length ? (
          <p className="p-4 text-sm text-muted-foreground">No templates yet.</p>
        ) : null}
      </div>
    </section>
  );
}

type WeekOff = { id: string; user_id: string | null; weekdays: number[] };
/** Admin/management: company weekly offs, personal overrides and who reports to whom. */
export function TaskSettings() {
  const qc = useQueryClient();
  const { isManager } = useAuth();
  const people = useStaffEmails(true);
  const offs = useQuery({
    queryKey: ["staff-week-offs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("staff_week_offs")
        .select("id, user_id, weekdays");
      if (error) throw error;
      return (data ?? []) as unknown as WeekOff[];
    },
  });
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["staff-week-offs"] });
      void qc.invalidateQueries({ queryKey: ["staff-emails"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!isManager)
    return (
      <p className="text-sm text-muted-foreground">
        Only admin / management can change task settings.
      </p>
    );
  const company = offs.data?.find((o) => o.user_id === null);
  const personal = (id: string) => offs.data?.find((o) => o.user_id === id);
  const flip = (days: number[], d: number) =>
    days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
  const setPersonal = (uid: string, days: number[] | null) =>
    run.mutate(() => {
      const existing = personal(uid);
      if (days === null)
        return existing
          ? supabase.from("staff_week_offs").delete().eq("id", existing.id)
          : Promise.resolve({ error: null });
      return existing
        ? supabase.from("staff_week_offs").update({ weekdays: days }).eq("id", existing.id)
        : supabase.from("staff_week_offs").insert({ user_id: uid, weekdays: days });
    });
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-section-title font-semibold">Weekly offs & reporting</h2>
        <p className="text-label text-muted-foreground">
          Weekly offs stop reminders and daily recurring tasks, and are used by Leave & Attendance.
          Reporting managers see their team's tasks.
        </p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className="mb-2 text-sm font-medium">Company weekly off</p>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((w, i) => (
            <Button
              key={w}
              size="sm"
              variant={company?.weekdays.includes(i) ? "default" : "outline"}
              disabled={!company}
              onClick={() =>
                company &&
                run.mutate(() =>
                  supabase
                    .from("staff_week_offs")
                    .update({ weekdays: flip(company.weekdays, i) })
                    .eq("id", company.id),
                )
              }
            >
              {w}
            </Button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(10rem,1.5fr)_minmax(0,2fr)] gap-3 border-b bg-muted/40 px-4 py-2 text-label font-medium text-muted-foreground">
          <span>Person</span>
          <span>Reports to</span>
          <span>Own weekly off (blank = company)</span>
        </div>
        {(people.data ?? []).map((p) => {
          const mine = personal(p.id);
          return (
            <div
              key={p.id}
              className="grid grid-cols-1 items-center gap-2 border-b px-4 py-2 text-sm last:border-b-0 sm:grid-cols-[minmax(0,1.5fr)_minmax(10rem,1.5fr)_minmax(0,2fr)] sm:gap-3"
            >
              <span className="truncate">{p.full_name}</span>
              <Select
                value={p.reporting_manager_id ?? "none"}
                onValueChange={(v) =>
                  run.mutate(() =>
                    supabase
                      .from("profiles")
                      .update({ reporting_manager_id: v === "none" ? null : v })
                      .eq("id", p.id),
                  )
                }
              >
                <SelectTrigger aria-label={`${p.full_name} reports to`} className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No one</SelectItem>
                  {(people.data ?? [])
                    .filter((x) => x.id !== p.id)
                    .map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.full_name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <div className="flex flex-wrap items-center gap-1">
                {WEEKDAYS.map((w, i) => (
                  <Button
                    key={w}
                    size="sm"
                    className="h-7 px-2"
                    variant={mine?.weekdays.includes(i) ? "default" : "outline"}
                    onClick={() =>
                      setPersonal(p.id, flip(mine?.weekdays ?? company?.weekdays ?? [0], i))
                    }
                  >
                    {w}
                  </Button>
                ))}
                {mine ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7"
                    onClick={() => setPersonal(p.id, null)}
                  >
                    Use company
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export type { TeamTask };

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Download, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { ActivityPipeline } from "@/lib/activity-plans";
import {
  applyFilters,
  isOpen,
  isTaskOverdue,
  NO_FILTERS,
  parseCsv,
  showsAllTab,
  TAB_LABEL,
  TASK_STATUS,
  tasksForTab,
  toCsv,
  validateImport,
  IMPORT_HEADERS,
  type TaskFilters,
  type TaskTab,
  type TeamTask,
} from "@/lib/team-tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SegmentedPill } from "@/components/SegmentedPill";
import { cn } from "@/lib/utils";
import { TASKS_KEY, useDepartments, useStaff, useStaffEmails, useTeamTasks } from "./data";
import { TaskForm } from "./TaskForm";
import { TaskDetail } from "./TaskDetail";

const FILTER_KEY = "ns.tasks.filters.v1";
function loadFilters(): TaskFilters {
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    return raw ? { ...NO_FILTERS, ...(JSON.parse(raw) as Partial<TaskFilters>) } : NO_FILTERS;
  } catch {
    return NO_FILTERS;
  }
}

export function useTaskNames(pipelines: ActivityPipeline[]) {
  const staff = useStaff();
  const departments = useDepartments();
  const names = useMemo(
    () =>
      new Map([
        ...(staff.data ?? []).map((p) => [p.id, p.full_name] as const),
        ...pipelines.flatMap((p) => p.people.map((x) => [x.id, x.name] as const)),
      ]),
    [staff.data, pipelines],
  );
  const name = (id: string | null | undefined) =>
    id ? (names.get(id) ?? "Former staff member") : "—";
  const whereLabel = (t: TeamTask) => {
    if (!t.client_pipeline_id) {
      const dept = departments.data?.find((x) => x.id === t.department_pipeline_id)?.name;
      return `Internal${dept ? ` · ${dept}` : ""}`;
    }
    const p = pipelines.find((x) => x.id === t.client_pipeline_id);
    return p ? `${p.name} · ${p.hotel}` : "Hotel task";
  };
  return { name, whereLabel, staff: staff.data ?? [] };
}

/** The task list with tabs, filters, export/import and the detail + form dialogs. compact = My Tasks page summary. */
export function TaskBoard({
  pipelines,
  compact = false,
  focusTaskId,
}: {
  pipelines: ActivityPipeline[];
  compact?: boolean;
  focusTaskId?: string | undefined;
}) {
  const { user, isManager } = useAuth();
  const qc = useQueryClient();
  const me = user?.id ?? "";
  const tasks = useTeamTasks(Boolean(user));
  const { name, whereLabel, staff } = useTaskNames(pipelines);
  const emails = useStaffEmails(!compact);
  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const [tab, setTab] = useState<TaskTab>("mine");
  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [detail, setDetail] = useState<TeamTask | null>(null);
  const [form, setForm] = useState<{
    open: boolean;
    parent?: TeamTask | undefined;
    edit?: TeamTask | undefined;
  }>({ open: false });
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!compact) setFilters(loadFilters());
  }, [compact]);
  useEffect(() => {
    if (!compact) {
      try {
        localStorage.setItem(FILTER_KEY, JSON.stringify(filters));
      } catch {
        /* storage unavailable */
      }
    }
  }, [filters, compact]);
  useEffect(() => {
    if (!focusTaskId || !all.length) return;
    const t = all.find((x) => x.id === focusTaskId);
    if (t) setDetail(t);
  }, [focusTaskId, all]);
  // Keep the open dialog in step with fresh data.
  useEffect(() => {
    if (detail) {
      const fresh = all.find((x) => x.id === detail.id);
      if (fresh && fresh !== detail) setDetail(fresh);
    }
  }, [all, detail]);

  const tabs: TaskTab[] = [
    "mine",
    "delegated",
    "loop",
    ...(showsAllTab(all, me, isManager) ? (["all"] as TaskTab[]) : []),
  ];
  const inTab = tasksForTab(all, compact ? "mine" : tab, me);
  const shown = compact ? inTab.filter(isOpen) : applyFilters(inTab, filters);
  const tags = [...new Set(all.flatMap((t) => t.tags))].sort();
  const subCount = (t: TeamTask) => {
    const s = all.filter((x) => x.parent_task_id === t.id);
    return s.length ? `${s.filter((x) => x.status === "done").length}/${s.length} subtasks` : "";
  };

  const exportCsv = () => {
    const rows = [
      [
        "Title",
        "Hotel / internal",
        "Assigned to",
        "Assigned by",
        "Due date",
        "Due time",
        "Status",
        "Overdue",
        "Priority",
        "Category",
        "Tags",
        "Latest remark",
        "Completed at",
      ],
      ...shown.map((t) => [
        t.title,
        whereLabel(t),
        name(t.assignee_id),
        name(t.assigned_by),
        t.due_date,
        t.due_time?.slice(0, 5) ?? "",
        TASK_STATUS[t.status] ?? t.status,
        isTaskOverdue(t) ? "Yes" : "No",
        t.priority,
        t.category ?? "",
        t.tags.join("; "),
        t.completion_note ?? "",
        t.completed_at ?? "",
      ]),
    ];
    const blob = new Blob([`\uFEFF${toCsv(rows)}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tasks-${TAB_LABEL[tab].toLowerCase().replace(/\s+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const downloadTemplate = () => {
    const blob = new Blob(
      [
        `${IMPORT_HEADERS.join(",")}\nCall the GM about the rate grid,teammate@alcorgetaways.com,2026-11-25,high,Share the new weekend rates,rates;urgent\n`,
      ],
      { type: "text/csv" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "task-import-template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importCsv = async (file: File) => {
    const map = new Map(
      (emails.data ?? [])
        .filter((p) => p.email)
        .map((p) => [p.email!.toLowerCase(), p.id] as const),
    );
    const { ok, problems } = validateImport(parseCsv(await file.text()), map);
    if (problems.length) {
      toast.error(
        `${problems.length} problem(s): ${problems.slice(0, 3).join(" ")}${problems.length > 3 ? " …" : ""}`,
      );
      if (!ok.length) return;
    }
    const { error } = await supabase
      .from("manual_tasks")
      .insert(ok.map((r) => ({ ...r, assigned_by: me, frequency: "One-time" })));
    if (error) {
      toast.error(`Import stopped: ${error.message}`);
      return;
    }
    toast.success(`${ok.length} internal task(s) imported`);
    void qc.invalidateQueries({ queryKey: TASKS_KEY });
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-section-title font-semibold">
            {compact ? "Assigned tasks" : "Tasks"}
          </h2>
          <p className="text-label text-muted-foreground">
            {compact
              ? "Your open delegated tasks."
              : "Give anyone a task, keep people in the loop, and track every change."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {compact ? (
            <Button variant="outline" asChild>
              <Link to="/tasks">Open all tasks</Link>
            </Button>
          ) : null}
          <Button onClick={() => setForm({ open: true })}>Assign task</Button>
        </div>
      </div>

      {!compact ? (
        <>
          <SegmentedPill
            ariaLabel="Task views"
            value={tab}
            onChange={(v) => setTab(v as TaskTab)}
            items={tabs.map((t) => ({
              value: t,
              label: TAB_LABEL[t],
              count: tasksForTab(all, t, me).filter(isOpen).length,
            }))}
          />
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
            <Input
              className="lg:col-span-2"
              placeholder="Search title, description, tag"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              aria-label="Search tasks"
            />
            <Select
              value={filters.status}
              onValueChange={(v) => setFilters({ ...filters, status: v })}
            >
              <SelectTrigger aria-label="Status filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="all">All statuses</SelectItem>
                {Object.entries(TASK_STATUS).map(([k, l]) => (
                  <SelectItem key={k} value={k}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.priority}
              onValueChange={(v) => setFilters({ ...filters, priority: v })}
            >
              <SelectTrigger aria-label="Priority filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any priority</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filters.person}
              onValueChange={(v) => setFilters({ ...filters, person: v })}
            >
              <SelectTrigger aria-label="Person filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Anyone</SelectItem>
                {staff.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.tag || "any"}
              onValueChange={(v) => setFilters({ ...filters, tag: v === "any" ? "" : v })}
            >
              <SelectTrigger aria-label="Tag filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any tag</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-1">
              <Input
                type="date"
                value={filters.from}
                onChange={(e) => setFilters({ ...filters, from: e.target.value })}
                aria-label="Due from"
              />
              <Input
                type="date"
                value={filters.to}
                onChange={(e) => setFilters({ ...filters, to: e.target.value })}
                aria-label="Due to"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-label text-muted-foreground">
            <span>{shown.length} task(s) · filters are remembered on this device</span>
            <Button size="sm" variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
              Clear filters
            </Button>
            <Button size="sm" variant="outline" onClick={exportCsv} disabled={!shown.length}>
              <Download className="mr-1 h-4 w-4" />
              Export CSV
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importCsv(f);
              }}
            />
            <Button size="sm" variant="outline" onClick={() => importRef.current?.click()}>
              <Upload className="mr-1 h-4 w-4" />
              Bulk import
            </Button>
            <Button size="sm" variant="ghost" onClick={downloadTemplate}>
              Import template
            </Button>
          </div>
        </>
      ) : null}

      {tasks.error ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load tasks: {(tasks.error as Error).message}
        </p>
      ) : null}
      {tasks.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading tasks…</p>
      ) : shown.length ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(8rem,1fr)_minmax(7rem,1fr)_minmax(7rem,0.8fr)] gap-3 border-b bg-muted/40 px-4 py-3 text-label font-medium text-muted-foreground max-sm:hidden">
            <span>Task</span>
            <span>Hotel / internal</span>
            <span>Due</span>
            <span>Status</span>
          </div>
          {shown.slice(0, compact ? 10 : 500).map((t) => {
            const late = isTaskOverdue(t);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetail(t)}
                className="grid w-full grid-cols-1 items-center gap-2 border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/30 sm:grid-cols-[minmax(0,2fr)_minmax(8rem,1fr)_minmax(7rem,1fr)_minmax(7rem,0.8fr)] sm:gap-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {t.parent_task_id ? "↳ " : ""}
                    {t.title}
                  </span>
                  <span className="block text-label text-muted-foreground">
                    {name(t.assignee_id)} · by {name(t.assigned_by)} · {t.priority}
                    {t.recurrence_id ? ` · ${t.frequency}` : ""}
                    {subCount(t) ? ` · ${subCount(t)}` : ""}
                    {t.tags.length ? ` · #${t.tags.join(" #")}` : ""}
                  </span>
                </span>
                <span className="text-small">{whereLabel(t)}</span>
                <span className={cn("text-small", late && "font-medium text-destructive")}>
                  {new Date(`${t.due_date}T00:00:00`).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                  })}
                  {t.due_time ? ` ${t.due_time.slice(0, 5)}` : ""}
                  {late ? " · overdue" : ""}
                </span>
                <span className="text-small">{TASK_STATUS[t.status] ?? t.status}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          {compact ? "No open assigned tasks." : "No tasks match this view."}
        </div>
      )}

      <TaskDetail
        task={detail}
        allTasks={all}
        name={name}
        whereLabel={whereLabel}
        onClose={() => setDetail(null)}
        onEdit={(t) => {
          setDetail(null);
          setForm({ open: true, edit: t });
        }}
        onAddSubtask={(t) => {
          setDetail(null);
          setForm({ open: true, parent: t });
        }}
        onOpenTask={(t) => setDetail(t)}
      />
      <TaskForm
        open={form.open}
        onOpenChange={(o) => setForm(o ? form : { open: false })}
        pipelines={pipelines}
        parent={form.parent}
        edit={form.edit}
      />
    </section>
  );
}

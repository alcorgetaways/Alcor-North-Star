import { quickStatusError } from "@/lib/form-rules";
import { gateLockMessage, isGateLocked } from "@/lib/task-locks";
import { useActivityWorkspace, type RecurringTask } from "@/lib/activity-plans";
import { RecurringTasks } from "@/components/RecurringTasks";
import { BlockedTasks } from "@/components/BlockedTasks";
import { InfluencerPrograms } from "@/components/InfluencerPrograms";
import { monthKey } from "@/lib/kpi";
import { demoIn } from "@/lib/demo";
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchActiveStaff } from "@/lib/staff";
import { launchPhaseNamesQuery } from "@/lib/launch-phases";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { EmptyState } from "@/components/EmptyState";
import { StatusBadge } from "@/components/StatusBadge";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { TaskSheet, type BoardTask } from "@/components/TaskSheet";
import { TASK_CHIP, TASK_STATUSES, TASK_STATUS_LABEL, fmtDate, isOverdue } from "@/lib/launch";
import { cn } from "@/lib/utils";
import { MetricCard } from "@/components/MetricCard";
import { SegmentedPill } from "@/components/SegmentedPill";
import { CardSkeleton, QueryError } from "@/components/Skeletons";
import { Board, BoardColumn, Chip, Legend, ProgressBar, TaskCard, type ColumnTone } from "@/components/tasks/TaskBoard";
import { useViewPref } from "@/hooks/use-view-pref";
import { shareOf } from "@/lib/task-board";
import { isAssignedOnboardingTaskOwnedBySomeoneElse, isMovedBdFinanceOnboardingTask, isRemovedGmbOnboardingTask, isRetiredAm09Task } from "@/lib/removed-onboarding-tasks";
import { ManualTasks } from "@/components/ManualTasks";
import { Button } from "@/components/ui/button";
import {
  ANJU_RECURRING_CADENCE_BY_PIPELINE,
  ANJU_RECURRING_CHECKLIST_TITLES_BY_PIPELINE,
  GBP_DM_RECURRING_CHECKLIST_EMAIL,
} from "@/lib/pipeline-recurring-checklists";

export const Route = createFileRoute("/_authenticated/my-tasks")({
  head: () => ({
    meta: [
      { title: "My Tasks — Alcor North Star" },
      { name: "description", content: "Your assigned tasks across client launches — overdue, this week, waiting on client and done." },
      { property: "og:title", content: "My Tasks — Alcor North Star" },
      { property: "og:description", content: "Your launch tasks across every hotel." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyTasks,
});

type Row = BoardTask & {
  phase: string;
  locked: boolean;
  client_launches: { status: string; clients: { hotel_name: string } | null } | null;
};

function MyTasks() {
  const { user, roles } = useAuth();
  const activity = useActivityWorkspace(monthKey(), undefined, undefined, true);
  const departmentRecurring = useQuery({
    queryKey: ["department-recurring-tasks", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("department_recurring_workspace", { _mine: true });
      if (error) throw error;
      return (data ?? []) as unknown as RecurringTask[];
    },
  });
  const isAnjuAccount = user?.email?.trim().toLowerCase() === GBP_DM_RECURRING_CHECKLIST_EMAIL;
  const recurringTasks = activity.data?.tasks ?? [];
  const visibleActivityRecurringTasks = isAnjuAccount
    ? recurringTasks.filter((task) =>
        task.due_date.slice(0, 7) === monthKey().slice(0, 7) &&
        task.status !== "superseded" &&
        (ANJU_RECURRING_CHECKLIST_TITLES_BY_PIPELINE[task.pipeline]?.has(task.name) ?? false),
      )
    : recurringTasks;
  const visibleRecurringTasks = [...visibleActivityRecurringTasks, ...(departmentRecurring.data ?? [])];
  const qc = useQueryClient();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [openDone, setOpenDone] = useState(false);
  const [focus, setFocus] = useState<"all" | GroupKey>("all");
  const [showAllDone, setShowAllDone] = useState(false);
  const [listPage, setListPage] = useState(1);
  const [view, setView] = useViewPref("my-tasks");
  const show = (k: GroupKey) => focus === "all" || focus === k;

  useEffect(() => {
    setListPage(1);
  }, [focus, view, openDone]);

  const tasks = useQuery({
    queryKey: ["my-tasks", user?.id],
    enabled: !!user,
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("client_tasks")
        .select("id, launch_id, module_code, code, name, standard, week_label, week_due, due_date, status, assignee_id, backup_id, evidence_url, notes, blocker_reason, blocker_impact, escalation_level, requires_client_approval, client_approved_at, carried_from_task_id, phase, phase_code, client_launches!inner(status, clients(hotel_name))").not("client_id", "in", demoIn())
        .or(`assignee_id.eq.${user.id},backup_id.eq.${user.id}`)
        .in("client_launches.status", ["draft", "awaiting_day0", "active", "live", "on_hold", "offboarding"])
        .order("due_date");
      if (error) throw error;
      const list = (data as unknown as Row[]).filter((task) =>
        !isRetiredAm09Task({ module_code: task.module_code, code: task.code, phase: task.phase }) &&
        !isRemovedGmbOnboardingTask({ module_code: task.module_code, code: task.code, name: task.name, phase: task.phase }) &&
        !isMovedBdFinanceOnboardingTask({ module_code: task.module_code, code: task.code, phase: task.phase }) &&
        !isAssignedOnboardingTaskOwnedBySomeoneElse({ module_code: task.module_code, code: task.code, phase: task.phase, assignee_id: task.assignee_id }, user.id),
      );
      if (!list.length) return [];
      // QA-10: one call for every task's Gate A lock; a failure keeps the list (shown unlocked-unknown → locked for safety).
      const { data: locks, error: lockErr } = await supabase.rpc("tasks_gate_a_locked", { _tasks: list.map((t) => t.id) });
      const lockMap = new Map((locks ?? []).map((l: { task_id: string; locked: boolean }) => [l.task_id, l.locked]));
      return list.map((task) => ({ ...task, locked: isGateLocked(lockMap, task.id, Boolean(lockErr)) }));
    },
  });

  const staff = useQuery({
    queryKey: ["staff-names"],
    queryFn: fetchActiveStaff,
  });

  const phases = useQuery(launchPhaseNamesQuery());
  const phaseName = (code: string | null | undefined) => (code ? phases.data?.get(code) : undefined);

  const rows = tasks.data ?? [];
  // A task appears in exactly one group: waiting-on-client wins over due-date groups.
  const groupRows = (source: Row[]) => {
    const open = source.filter((t) => t.status !== "done" && t.status !== "not_applicable");
    const actionable = open.filter((t) => t.status !== "waiting_client");
    return {
      overdue: actionable.filter((t) => isOverdue(t)),
      thisWeek: actionable.filter((t) => !isOverdue(t) && t.due_date <= plusDays(7)),
      waiting: open.filter((t) => t.status === "waiting_client"),
      later: actionable.filter((t) => t.due_date > plusDays(7)),
      done: source.filter((t) => t.status === "done" || t.status === "not_applicable"),
    };
  };
  const groups = groupRows(rows);
  const listPageSize = 10;
  const listGroupOrder: GroupKey[] = ["overdue", "thisWeek", "waiting", "later", "done"];
  const visibleListGroups = listGroupOrder.filter(
    (key) => show(key) && (key !== "done" || openDone || focus === "done"),
  );
  const allVisibleListRows = visibleListGroups.flatMap((group) =>
    groups[group].map((task) => ({ group, task })),
  );
  const listPageCount = Math.max(1, Math.ceil(allVisibleListRows.length / listPageSize));
  const safeListPage = Math.min(listPage, listPageCount);
  const pageRows = allVisibleListRows.slice(
    (safeListPage - 1) * listPageSize,
    safeListPage * listPageSize,
  );
  const renderListPagination = () => allVisibleListRows.length > listPageSize ? (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card px-4 py-2.5 text-label text-muted-foreground">
      <span className="tabular-nums">
        Showing {(safeListPage - 1) * listPageSize + 1}–{Math.min(safeListPage * listPageSize, allVisibleListRows.length)} of {allVisibleListRows.length} tasks
      </span>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={safeListPage <= 1} onClick={() => setListPage((page) => Math.max(1, page - 1))}>
          <ChevronLeft className="mr-1 h-4 w-4" /> Previous
        </Button>
        <span aria-live="polite" className="min-w-14 text-center tabular-nums">{safeListPage} / {listPageCount}</span>
        <Button type="button" variant="outline" size="sm" disabled={safeListPage >= listPageCount} onClick={() => setListPage((page) => Math.min(listPageCount, page + 1))}>
          Next <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    </div>
  ) : null;
  const openTask = rows.find((t) => t.id === taskId) ?? null;

  async function setStatus(t: Row, status: string) {
    const rule = quickStatusError(t, status);
    if (rule) {
      toast.error(rule);
      return;
    }
    const { error } = await supabase.from("client_tasks").update({ status }).eq("id", t.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${t.code}: ${TASK_STATUS_LABEL[status]}`);
    qc.invalidateQueries({ queryKey: ["my-tasks"] });
    qc.invalidateQueries({ queryKey: ["launch-tasks", t.launch_id] });
  }

  return (
    <div className="space-y-6">
      <PageHeader title="My Tasks" description="Everything assigned to you across client launches." />
      {tasks.error ? <QueryError error={tasks.error} what="your tasks" /> : null}
      {departmentRecurring.error ? <QueryError error={departmentRecurring.error} what="department recurring tasks" /> : null}
      <ManualTasks pipelines={activity.data?.pipelines ?? []} />
      {tasks.isLoading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <CardSkeleton key={i} />)}</div>
      ) : rows.length ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {COUNT_CARDS.map((c) => {
            const n = c.key === "all" ? rows.length : groups[c.key].length;
            const active = c.key !== "all" && focus === c.key;
            return (
              <button key={c.key} type="button" onClick={() => setFocus(active ? "all" : c.key)} aria-pressed={active} className={cn("rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", active && "ring-2 ring-gold")}>
                <MetricCard id={`mytasks-${c.key}`} className="h-full" label={c.label} value={n} tone={c.tone} footer={c.key === "all" ? "Across your hotels" : `${shareOf(n, rows.length)}% of your tasks`} />
              </button>
            );
          })}
        </div>
      ) : null}
      {!tasks.isLoading && !rows.length ? (
        <EmptyState title="Nothing assigned to you right now." />
      ) : null}
      {rows.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedPill ariaLabel="Task view" value={view} onChange={setView} items={[{ value: "list", label: "List" }, { value: "board", label: "Board" }]} />
          <SegmentedPill
            ariaLabel="Task group"
            value={focus}
            onChange={(v) => setFocus(focus === v ? "all" : (v as GroupKey))}
            items={BOARD_COLS.map((c) => ({ value: c.key, label: c.label, count: groups[c.key].length }))}
          />
          {focus !== "all" ? <button type="button" className="text-label text-primary hover:underline" onClick={() => setFocus("all")}>Show all groups</button> : null}
        </div>
      ) : null}
      {rows.length && view === "board" ? (
        <>
          <Board>
          {BOARD_COLS.filter((c) => focus === "all" || focus === c.key).map((c) => {
              const list = c.key === "done" ? groups.done.slice(0, showAllDone ? undefined : 5) : groups[c.key];
              return (
                <BoardColumn key={c.key} title={c.label} count={groups[c.key].length} tone={c.tone}
                  footer={c.key === "done" && groups.done.length > 5 ? <button type="button" className="w-full text-center text-label text-primary hover:underline" onClick={() => setShowAllDone((v) => !v)}>{showAllDone ? "Show fewer" : `View all (${groups.done.length})`}</button> : undefined}>
                  {list.map((t) => (
                    <TaskCard key={t.id} code={t.code} title={t.name} subtitle={t.client_launches?.clients?.hotel_name} due={fmtDate(t.due_date)} status={t.status} overdue={c.key === "overdue"} locked={t.locked} onOpen={() => setTaskId(t.id)}
                      chips={<Chip className={TASK_CHIP[t.status]}>{TASK_STATUS_LABEL[t.status] ?? t.status}</Chip>} />
                  ))}
                </BoardColumn>
              );
            })}
          </Board>
          <Legend items={BOARD_COLS.map((c) => ({ label: c.label, tone: c.tone }))} />
        </>
      ) : null}
      {rows.length && view === "list" ? (
        <>
          {visibleListGroups.map((group) => {
            const visibleRows = pageRows.filter((row) => row.group === group).map((row) => row.task);
            if (!visibleRows.length) return null;
            const groupProps = {
              rows: visibleRows,
              totalCount: groups[group].length,
              onPick: setTaskId,
              onStatus: setStatus,
              phaseName,
            };
            if (group === "done") {
              return (
                <section key={group} className="space-y-2">
                  <button onClick={() => setOpenDone((v) => !v)} className="flex items-center gap-1.5 text-section-title font-semibold">
                    {openDone || focus === "done" ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    Done <span className="text-sm text-muted-foreground">({groups.done.length})</span>
                  </button>
                  {openDone || focus === "done" ? <Group title="" bare {...groupProps} /> : null}
                </section>
              );
            }
            const title: Record<Exclude<GroupKey, "done">, string> = {
              overdue: "Overdue",
              thisWeek: "This week",
              waiting: "Waiting on client",
              later: "Later",
            };
            return (
              <Group
                key={group}
                title={title[group]}
                {...(group === "overdue" ? { tone: "text-destructive" } : {})}
                overdue={group === "overdue"}
                {...groupProps}
              />
            );
          })}
          {renderListPagination()}
        </>
      ) : null}
      <BlockedTasks />
      <RecurringTasks
        tasks={visibleRecurringTasks}
        {...(isAnjuAccount ? { cadenceByPipeline: ANJU_RECURRING_CADENCE_BY_PIPELINE } : {})}
      />
      <TaskSheet task={openTask} staff={staff.data ?? []} canEditPlan={Boolean(openTask && roles.includes("finance") && openTask.module_code === "FIN" && openTask.phase === "onboarding")} onClose={() => setTaskId(null)} invalidateKeys={[["my-tasks"]]} />
      <InfluencerPrograms mine />
    </div>
  );
}

type GroupKey = "overdue" | "thisWeek" | "waiting" | "later" | "done";
const COUNT_CARDS: Array<{ key: "all" | GroupKey; label: string; tone: "default" | "gold" | "success" | "danger" }> = [
  { key: "all", label: "Total tasks", tone: "default" },
  { key: "overdue", label: "Overdue", tone: "danger" },
  { key: "thisWeek", label: "Due this week", tone: "gold" },
  { key: "waiting", label: "Waiting on client", tone: "default" },
  { key: "done", label: "Done", tone: "success" },
];
const BOARD_COLS: Array<{ key: GroupKey; label: string; tone: ColumnTone }> = [
  { key: "overdue", label: "Overdue", tone: "danger" },
  { key: "thisWeek", label: "This week", tone: "navy" },
  { key: "waiting", label: "Waiting on client", tone: "warning" },
  { key: "later", label: "Later", tone: "muted" },
  { key: "done", label: "Done", tone: "success" },
];

function plusDays(d: number): string {
  const t = new Date();
  t.setDate(t.getDate() + d);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

type GRow = Row;
function Group({ title, rows, totalCount, tone, onPick, onStatus, bare, phaseName, overdue = false }: {
  title: string; rows: GRow[]; totalCount?: number; tone?: string; bare?: boolean; overdue?: boolean;
  onPick: (id: string) => void;
  onStatus: (t: GRow, s: string) => void;
  phaseName: (code: string | null | undefined) => string | undefined;
}) {
  if (!rows.length && !bare) return null;
  return (
    <section className="space-y-2">
      {title ? <h2 className={cn("text-section-title font-semibold", tone)}>{title} <span className="text-small text-muted-foreground">({totalCount ?? rows.length})</span></h2> : null}
      {rows.length ? (
        <DataTable<GRow>
          rows={rows}
          rowKey={(t) => t.id}
          columns={[
            {
              key: "hotel",
              header: "Hotel",
              render: (t) => <span className="font-medium">{t.client_launches?.clients?.hotel_name}</span>,
            },
            {
              key: "task",
              header: "Task",
              render: (t) => (
                <>
                  <button onClick={() => onPick(t.id)} className="text-left hover:underline">
                    <span className="text-muted-foreground">{t.code}</span> · {t.name}
                  </button>
                  {t.locked ? <p className="text-label text-warning-foreground">{gateLockMessage(t.code)}</p> : null}
                  {phaseName(t.phase_code) ? <p className="text-label text-muted-foreground">{phaseName(t.phase_code)}</p> : null}
                </>
              ),
            },
            {
              key: "due",
              header: "Due",
              render: (t) => <span className="whitespace-nowrap text-muted-foreground">{fmtDate(t.due_date)}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (t) => (
                <Select disabled={t.locked} value={t.status} onValueChange={(v) => onStatus(t, v)}>
                  <SelectTrigger className="h-7 w-40 text-label" aria-label={`Status for ${t.code}`}>
                    <StatusBadge status={t.status} label={TASK_STATUS_LABEL[t.status] ?? t.status} />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              ),
            },
            {
              key: "progress",
              header: "Progress",
              render: (t) => <div className="w-32"><ProgressBar status={t.status} overdue={overdue} /></div>,
            },
            {
              key: "board",
              header: "",
              align: "right",
              render: (t) => (
                <Link to="/launches/$launchId" params={{ launchId: t.launch_id }} className="text-label text-primary hover:underline">
                  Launch board
                </Link>
              ),
            },
          ]}
        />
      ) : (
        <p className="text-small text-muted-foreground">Nothing here.</p>
      )}
    </section>
  );
}

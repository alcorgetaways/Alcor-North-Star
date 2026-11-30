import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { ActivityPipeline } from "@/lib/activity-plans";
import { manualTaskDraftError } from "@/lib/form-rules";
import {
  cleanTags,
  recurrenceError,
  reminderLabel,
  reminderOffset,
  RECURRENCE_LABEL,
  WEEKDAYS,
  type RecurrenceKind,
  type TeamTask,
} from "@/lib/team-tasks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { TASKS_KEY, useDepartments, useStaff, useTemplates } from "./data";

const INTERNAL = "internal";
const NONE = "none";
type Reminder = {
  amount: number;
  unit: "minutes" | "hours" | "days";
  when: "before" | "after";
  channel: "app" | "email";
};

function emptyDraft() {
  return {
    scope: INTERNAL,
    client_pipeline_id: "",
    department_pipeline_id: NONE,
    title: "",
    description: "",
    assignee_id: "",
    due_date: "",
    due_time: "",
    priority: "medium",
    category: "",
    tags: "",
    subscriber_ids: [] as string[],
    checklist: [] as string[],
    reminders: [] as Reminder[],
    requires_photo: false,
    repeat: false,
    kind: "weekly" as RecurrenceKind,
    weekdays: [1] as number[],
    month_days: [1] as number[],
    interval_n: 1,
    end_date: "",
  };
}

export function TaskForm({
  open,
  onOpenChange,
  pipelines,
  parent,
  edit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipelines: ActivityPipeline[];
  parent?: TeamTask | undefined;
  edit?: TeamTask | undefined;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const staff = useStaff();
  const departments = useDepartments();
  const templates = useTemplates();
  const [d, setD] = useState(emptyDraft);
  const [newItem, setNewItem] = useState("");
  const [rem, setRem] = useState<Reminder>({
    amount: 1,
    unit: "hours",
    when: "before",
    channel: "app",
  });

  useEffect(() => {
    if (!open) return;
    const base = emptyDraft();
    if (edit) {
      setD({
        ...base,
        scope: edit.client_pipeline_id ? "hotel" : INTERNAL,
        client_pipeline_id: edit.client_pipeline_id ?? "",
        department_pipeline_id: edit.department_pipeline_id ?? NONE,
        title: edit.title,
        description: edit.description ?? "",
        assignee_id: edit.assignee_id,
        due_date: edit.due_date,
        due_time: edit.due_time?.slice(0, 5) ?? "",
        priority: edit.priority,
        category: edit.category ?? "",
        tags: edit.tags.join(", "),
        subscriber_ids: edit.subscriber_ids,
        requires_photo: edit.requires_photo,
      });
    } else if (parent) {
      setD({
        ...base,
        scope: parent.client_pipeline_id ? "hotel" : INTERNAL,
        client_pipeline_id: parent.client_pipeline_id ?? "",
        department_pipeline_id: parent.department_pipeline_id ?? NONE,
        due_date: parent.due_date,
      });
    } else setD(base);
  }, [open, edit, parent]);

  const isInternal = d.scope === INTERNAL;
  const pipeline = isInternal ? undefined : pipelines.find((p) => p.id === d.client_pipeline_id);
  const people = useMemo(
    () =>
      isInternal
        ? (staff.data ?? []).map((p) => ({ id: p.id, name: p.full_name, role: "" }))
        : (pipeline?.people ?? []),
    [isInternal, staff.data, pipeline],
  );
  const locked = Boolean(parent || edit?.parent_task_id);

  const save = useMutation({
    mutationFn: async () => {
      const problem = manualTaskDraftError({
        scope: isInternal ? "internal" : "hotel",
        client_pipeline_id: d.client_pipeline_id,
        assignee_id: d.assignee_id,
        title: d.title,
        due_date: d.repeat ? d.due_date || "x" : d.due_date,
      });
      if (problem) throw new Error(problem);
      const common = {
        title: d.title.trim(),
        description: d.description.trim() || null,
        assignee_id: d.assignee_id,
        subscriber_ids: d.subscriber_ids.filter((id) => id !== user!.id),
        priority: d.priority,
        category: d.category.trim() || null,
        tags: cleanTags(d.tags),
        requires_photo: d.requires_photo,
      };
      const where = {
        client_pipeline_id: isInternal ? null : d.client_pipeline_id,
        department_pipeline_id:
          isInternal && d.department_pipeline_id !== NONE ? d.department_pipeline_id : null,
      };
      if (edit) {
        const { error } = await supabase
          .from("manual_tasks")
          .update({
            ...common,
            ...(locked ? {} : where),
            due_date: d.due_date,
            due_time: d.due_time || null,
          })
          .eq("id", edit.id);
        if (error) throw error;
        return "Task updated";
      }
      if (d.repeat) {
        const rule = {
          kind: d.kind,
          weekdays: d.weekdays,
          month_days: d.month_days,
          interval_n: d.interval_n,
          start_date: d.due_date,
          end_date: d.end_date,
        };
        const bad = recurrenceError(rule);
        if (bad) throw new Error(bad);
        const { error } = await supabase.from("manual_task_recurrences").insert({
          ...common,
          ...where,
          assigned_by: user!.id,
          checklist: d.checklist,
          kind: d.kind,
          weekdays: ["weekly", "every_n_weeks"].includes(d.kind) ? d.weekdays : [],
          month_days: d.kind === "monthly" ? d.month_days : [],
          interval_n: d.interval_n,
          start_date: d.due_date,
          end_date: d.end_date || null,
          due_time: d.due_time || null,
        });
        if (error) throw error;
        return "Recurring task saved — copies appear on each due day";
      }
      const { data, error } = await supabase
        .from("manual_tasks")
        .insert({
          ...common,
          ...where,
          assigned_by: user!.id,
          due_date: d.due_date,
          due_time: d.due_time || null,
          parent_task_id: parent?.id ?? null,
          frequency: "One-time",
        })
        .select("id")
        .single();
      if (error) throw error;
      const id = (data as { id: string }).id;
      if (d.checklist.length) {
        const { error: e2 } = await supabase
          .from("manual_task_checklist_items")
          .insert(d.checklist.map((label, i) => ({ task_id: id, label, sort: i + 1 })));
        if (e2) throw new Error(`Task saved, but the checklist failed: ${e2.message}`);
      }
      if (d.reminders.length) {
        const { error: e3 } = await supabase
          .from("manual_task_reminders")
          .insert(
            d.reminders.map((r) => ({
              task_id: id,
              offset_minutes: reminderOffset(r.amount, r.unit, r.when),
              channel: r.channel,
            })),
          );
        if (e3) throw new Error(`Task saved, but reminders failed: ${e3.message}`);
      }
      return parent ? "Subtask assigned" : "Task assigned";
    },
    onSuccess: (msg) => {
      toast.success(msg);
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: TASKS_KEY });
      void qc.invalidateQueries({ queryKey: ["task-recurrences"] });
      void qc.invalidateQueries({ queryKey: ["task-detail"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const applyTemplate = (id: string) => {
    const t = templates.data?.find((x) => x.id === id);
    if (!t) return;
    setD((cur) => ({
      ...cur,
      title: t.title,
      description: t.description ?? "",
      priority: t.priority,
      category: t.category ?? "",
      tags: t.tags.join(", "),
      checklist: t.checklist,
    }));
  };
  const toggle = (list: number[], v: number) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {edit ? "Edit task" : parent ? `Subtask of “${parent.title}”` : "Assign a task"}
          </DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {!edit && !parent && templates.data?.length ? (
            <Field label="Start from a template" className="sm:col-span-2">
              <Select onValueChange={applyTemplate}>
                <SelectTrigger aria-label="Template">
                  <SelectValue placeholder="Optional" />
                </SelectTrigger>
                <SelectContent>
                  {templates.data.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          {!locked ? (
            <Field label="Task for *">
              <Select
                value={isInternal ? INTERNAL : d.client_pipeline_id}
                onValueChange={(v) =>
                  setD({
                    ...d,
                    scope: v === INTERNAL ? INTERNAL : "hotel",
                    client_pipeline_id: v === INTERNAL ? "" : v,
                    department_pipeline_id: NONE,
                    assignee_id: "",
                    subscriber_ids: [],
                  })
                }
              >
                <SelectTrigger aria-label="Task for">
                  <SelectValue placeholder="Internal or a hotel" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={INTERNAL}>Internal (no hotel)</SelectItem>
                  {pipelines.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} · {p.hotel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          {!locked && isInternal ? (
            <Field label="Department (its head can see it)">
              <Select
                value={d.department_pipeline_id}
                onValueChange={(v) => setD({ ...d, department_pipeline_id: v })}
              >
                <SelectTrigger aria-label="Department">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No department</SelectItem>
                  {(departments.data ?? []).map((x) => (
                    <SelectItem key={x.id} value={x.id}>
                      {x.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <Field label="Assigned to *">
            <Select
              value={d.assignee_id}
              onValueChange={(v) => setD({ ...d, assignee_id: v })}
              disabled={!people.length}
            >
              <SelectTrigger aria-label="Assigned to">
                <SelectValue placeholder="Choose a team member" />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                    {p.id === user?.id ? " (me)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
          <Field label="Task title *" className="sm:col-span-2">
            <Input
              value={d.title}
              maxLength={180}
              onChange={(e) => setD({ ...d, title: e.target.value })}
              placeholder="What needs to be done?"
            />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea
              value={d.description}
              rows={3}
              onChange={(e) => setD({ ...d, description: e.target.value })}
              placeholder="Instructions or context"
            />
          </Field>
          <Field label={d.repeat ? "Start date *" : "Due date *"}>
            <Input
              type="date"
              value={d.due_date}
              onChange={(e) => setD({ ...d, due_date: e.target.value })}
            />
          </Field>
          <Field label="Due time (IST)">
            <Input
              type="time"
              value={d.due_time}
              onChange={(e) => setD({ ...d, due_time: e.target.value })}
            />
          </Field>
          <Field label="Category">
            <Input
              value={d.category}
              onChange={(e) => setD({ ...d, category: e.target.value })}
              placeholder="e.g. Marketing"
            />
          </Field>
          <Field label="Tags (comma separated)">
            <Input
              value={d.tags}
              onChange={(e) => setD({ ...d, tags: e.target.value })}
              placeholder="e.g. GBP, urgent"
            />
          </Field>

          {!edit && !parent ? (
            <div className="space-y-3 rounded-lg border p-3 sm:col-span-2">
              <label className="flex items-center justify-between gap-3 text-sm font-medium">
                Repeat this task (KRA)
                <Switch checked={d.repeat} onCheckedChange={(v) => setD({ ...d, repeat: v })} />
              </label>
              {d.repeat ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Repeats">
                    <Select
                      value={d.kind}
                      onValueChange={(v) => setD({ ...d, kind: v as RecurrenceKind })}
                    >
                      <SelectTrigger aria-label="Repeats">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(RECURRENCE_LABEL).map(([k, l]) => (
                          <SelectItem key={k} value={k}>
                            {l}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="End date (optional)">
                    <Input
                      type="date"
                      min={d.due_date || undefined}
                      value={d.end_date}
                      onChange={(e) => setD({ ...d, end_date: e.target.value })}
                    />
                  </Field>
                  {d.kind.startsWith("every_n") ? (
                    <Field label="Every N">
                      <Input
                        type="number"
                        min={1}
                        max={365}
                        value={d.interval_n}
                        onChange={(e) => setD({ ...d, interval_n: Number(e.target.value) })}
                      />
                    </Field>
                  ) : null}
                  {d.kind === "weekly" || d.kind === "every_n_weeks" ? (
                    <div className="flex flex-wrap gap-2 sm:col-span-2">
                      {WEEKDAYS.map((w, i) => (
                        <Button
                          key={w}
                          type="button"
                          size="sm"
                          variant={d.weekdays.includes(i) ? "default" : "outline"}
                          onClick={() => setD({ ...d, weekdays: toggle(d.weekdays, i) })}
                        >
                          {w}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                  {d.kind === "monthly" ? (
                    <div className="flex flex-wrap gap-1 sm:col-span-2">
                      {[...Array.from({ length: 31 }, (_, i) => i + 1), 0].map((n) => (
                        <Button
                          key={n}
                          type="button"
                          size="sm"
                          className="h-7 min-w-8 px-2"
                          variant={d.month_days.includes(n) ? "default" : "outline"}
                          onClick={() => setD({ ...d, month_days: toggle(d.month_days, n) })}
                        >
                          {n === 0 ? "Last" : n}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {!edit ? (
            <div className="space-y-2 sm:col-span-2">
              <Label>Checklist (all items must be ticked before the task can be completed)</Label>
              {d.checklist.map((item, i) => (
                <div key={`${item}-${i}`} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 rounded border px-2 py-1">{item}</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${item}`}
                    onClick={() => setD({ ...d, checklist: d.checklist.filter((_, j) => j !== i) })}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex gap-2">
                <Input
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  placeholder="Add a checklist item"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newItem.trim()) {
                      e.preventDefault();
                      setD({ ...d, checklist: [...d.checklist, newItem.trim()] });
                      setNewItem("");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (newItem.trim()) {
                      setD({ ...d, checklist: [...d.checklist, newItem.trim()] });
                      setNewItem("");
                    }
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : null}

          {!edit && !d.repeat ? (
            <div className="space-y-2 sm:col-span-2">
              <Label>Reminders to the assignee (up to 5; none on week-offs or holidays)</Label>
              {d.reminders.map((r, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="flex-1">
                    {reminderLabel(reminderOffset(r.amount, r.unit, r.when))} ·{" "}
                    {r.channel === "email" ? "App + email" : "App"}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Remove reminder"
                    onClick={() => setD({ ...d, reminders: d.reminders.filter((_, j) => j !== i) })}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              {d.reminders.length < 5 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    max={30}
                    className="w-20"
                    value={rem.amount}
                    onChange={(e) =>
                      setRem({ ...rem, amount: Math.max(1, Number(e.target.value) || 1) })
                    }
                    aria-label="Reminder amount"
                  />
                  <Select
                    value={rem.unit}
                    onValueChange={(v) => setRem({ ...rem, unit: v as Reminder["unit"] })}
                  >
                    <SelectTrigger className="w-28" aria-label="Unit">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="minutes">minutes</SelectItem>
                      <SelectItem value="hours">hours</SelectItem>
                      <SelectItem value="days">days</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={rem.when}
                    onValueChange={(v) => setRem({ ...rem, when: v as Reminder["when"] })}
                  >
                    <SelectTrigger className="w-28" aria-label="Before or after">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="before">before</SelectItem>
                      <SelectItem value="after">after</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={rem.channel}
                    onValueChange={(v) => setRem({ ...rem, channel: v as Reminder["channel"] })}
                  >
                    <SelectTrigger className="w-32" aria-label="Channel">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="app">App</SelectItem>
                      <SelectItem value="email">App + email</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setD({ ...d, reminders: [...d.reminders, rem] })}
                  >
                    Add reminder
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox
              checked={d.requires_photo}
              onCheckedChange={(v) => setD({ ...d, requires_photo: v === true })}
            />
            Photo proof required to complete
          </label>

          <div className="space-y-2 sm:col-span-2">
            <Label>Keep in the loop (optional)</Label>
            <div className="grid max-h-48 gap-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
              {people
                .filter((p) => p.id !== user?.id)
                .map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={d.subscriber_ids.includes(p.id)}
                      onCheckedChange={(c) =>
                        setD({
                          ...d,
                          subscriber_ids: c
                            ? [...d.subscriber_ids, p.id]
                            : d.subscriber_ids.filter((x) => x !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))}
              {!people.length ? (
                <span className="text-label text-muted-foreground">
                  {isInternal ? "Loading the team…" : "Choose a hotel to see its team."}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending
                ? "Saving…"
                : edit
                  ? "Save changes"
                  : d.repeat
                    ? "Save recurring task"
                    : "Assign task"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

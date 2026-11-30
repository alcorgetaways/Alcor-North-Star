import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Mic, Paperclip, Square, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  isOpen,
  isTaskOverdue,
  reminderLabel,
  reminderOffset,
  TASK_STATUS,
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
import { Textarea } from "@/components/ui/textarea";
import { TASKS_KEY, TASK_FILES_BUCKET } from "./data";

type Item = {
  id: string;
  label: string;
  sort: number;
  done: boolean;
  done_by: string | null;
  done_at: string | null;
};
type FileRow = {
  id: string;
  path: string;
  file_name: string;
  kind: string;
  mime: string | null;
  size_bytes: number | null;
  uploaded_by: string;
  created_at: string;
};
type Rem = { id: string; offset_minutes: number; channel: string; sent_at: string | null };
type Hist = {
  id: string;
  actor_id: string | null;
  event: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown>;
  created_at: string;
};

const MAX_BYTES = 10 * 1024 * 1024;
const dt = (v: string) =>
  new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const day = (v: string | null) =>
  v
    ? new Date(`${v}T00:00:00`).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "—";

export function TaskDetail({
  task,
  allTasks,
  name,
  whereLabel,
  onClose,
  onEdit,
  onAddSubtask,
  onOpenTask,
}: {
  task: TeamTask | null;
  allTasks: TeamTask[];
  name: (id: string | null | undefined) => string;
  whereLabel: (t: TeamTask) => string;
  onClose: () => void;
  onEdit: (t: TeamTask) => void;
  onAddSubtask: (t: TeamTask) => void;
  onOpenTask: (t: TeamTask) => void;
}) {
  const { user, isManager } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [remark, setRemark] = useState("");
  const [newItem, setNewItem] = useState("");
  const [remAmount, setRemAmount] = useState(1);
  const [remUnit, setRemUnit] = useState<"minutes" | "hours" | "days">("hours");
  const [remWhen, setRemWhen] = useState<"before" | "after">("before");
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileKind, setFileKind] = useState<"file" | "proof">("file");
  const [recording, setRecording] = useState<MediaRecorder | null>(null);
  const id = task?.id;

  useEffect(() => {
    setStatus("");
    setRemark("");
    setNewItem("");
  }, [id]);

  const detail = useQuery({
    queryKey: ["task-detail", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const [items, files, rems, hist, manage] = await Promise.all([
        supabase.from("manual_task_checklist_items").select("*").eq("task_id", id!).order("sort"),
        supabase.from("manual_task_files").select("*").eq("task_id", id!).order("created_at"),
        supabase
          .from("manual_task_reminders")
          .select("*")
          .eq("task_id", id!)
          .order("offset_minutes"),
        supabase
          .from("manual_task_history")
          .select("*")
          .eq("task_id", id!)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.rpc("manual_task_manage_id", { _task: id! }),
      ]);
      for (const r of [items, files, rems, hist]) if (r.error) throw r.error;
      return {
        items: (items.data ?? []) as unknown as Item[],
        files: (files.data ?? []) as unknown as FileRow[],
        rems: (rems.data ?? []) as unknown as Rem[],
        hist: (hist.data ?? []) as unknown as Hist[],
        canManage: Boolean(manage.data),
      };
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["task-detail", id] });
    void qc.invalidateQueries({ queryKey: TASKS_KEY });
    void qc.invalidateQueries({ queryKey: ["task-activity"] });
  };
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await fn();
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  if (!task) return null;
  const canManage = detail.data?.canManage ?? isManager;
  const isAssignee = task.assignee_id === user?.id;
  const open = isOpen(task);
  const subtasks = allTasks.filter((t) => t.parent_task_id === task.id);
  const parent = task.parent_task_id
    ? allTasks.find((t) => t.id === task.parent_task_id)
    : undefined;
  const statusOptions = Object.keys(TASK_STATUS).filter(
    (s) => s !== task.status && (open ? s !== "cancelled" || canManage : canManage),
  );
  const canChangeStatus = (isAssignee && open) || canManage;
  const items = detail.data?.items ?? [];
  const canAddFiles = isAssignee || canManage;

  const upload = async (file: Blob, fileName: string, kind: "file" | "voice" | "proof") => {
    if (file.size > MAX_BYTES) {
      toast.error("Files must be 10 MB or smaller");
      return;
    }
    const safe = fileName.replace(/[^\w.-]+/g, "_").slice(-80);
    const path = `${task.id}/${crypto.randomUUID()}-${safe}`;
    const up = await supabase.storage
      .from(TASK_FILES_BUCKET)
      .upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (up.error) {
      toast.error(up.error.message);
      return;
    }
    const { error } = await supabase
      .from("manual_task_files")
      .insert({
        task_id: task.id,
        path,
        file_name: fileName,
        kind,
        mime: file.type || null,
        size_bytes: file.size,
        uploaded_by: user!.id,
      });
    if (error) {
      await supabase.storage.from(TASK_FILES_BUCKET).remove([path]);
      toast.error(error.message);
      return;
    }
    toast.success(kind === "voice" ? "Voice note added" : "File added");
    refresh();
  };
  const openFile = async (f: FileRow) => {
    const { data, error } = await supabase.storage
      .from(TASK_FILES_BUCKET)
      .createSignedUrl(f.path, 300);
    if (error || !data) {
      toast.error(error?.message ?? "Could not open file");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const removeFile = (f: FileRow) =>
    run.mutate(async () => {
      const r = await supabase.from("manual_task_files").delete().eq("id", f.id);
      if (!r.error) await supabase.storage.from(TASK_FILES_BUCKET).remove([f.path]);
      return r;
    });
  const startVoice = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        void upload(
          blob,
          `voice-note-${new Date().toISOString().slice(0, 16).replace(":", "")}.webm`,
          "voice",
        );
        setRecording(null);
      };
      rec.start();
      setRecording(rec);
      window.setTimeout(() => {
        if (rec.state === "recording") rec.stop();
      }, 120_000);
    } catch {
      toast.error("Microphone not available");
    }
  };

  const histLabel = (h: Hist) => {
    if (h.event === "created") return `Created by ${name(h.actor_id)}`;
    const note = h.after_state["completion_note"];
    if (h.event === "status_changed")
      return `${TASK_STATUS[String(h.before_state?.["status"])] ?? h.before_state?.["status"]} → ${TASK_STATUS[String(h.after_state["status"])] ?? h.after_state["status"]} · ${name(h.actor_id)}${note ? ` · “${String(note)}”` : ""}`;
    const keys: Record<string, string> = {
      title: "title",
      description: "description",
      assignee_id: "assignee",
      subscriber_ids: "people in the loop",
      due_date: "due date",
      due_time: "due time",
      priority: "priority",
      category: "category",
      tags: "tags",
      requires_photo: "photo proof",
    };
    const changed = Object.entries(keys)
      .filter(([k]) => JSON.stringify(h.before_state?.[k]) !== JSON.stringify(h.after_state[k]))
      .map(([, l]) => l);
    return `Updated ${changed.join(", ") || "details"} · ${name(h.actor_id)}`;
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{task.title}</DialogTitle>
        </DialogHeader>
        {parent ? (
          <button
            type="button"
            className="text-left text-label text-primary underline"
            onClick={() => onOpenTask(parent)}
          >
            Subtask of “{parent.title}”
          </button>
        ) : null}
        <div className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Info
            label="Status"
            value={`${TASK_STATUS[task.status] ?? task.status}${isTaskOverdue(task) ? " · Overdue" : ""}${task.reopened_count ? ` · reopened ${task.reopened_count}×` : ""}`}
          />
          <Info label="Hotel / internal" value={whereLabel(task)} />
          <Info label="Assigned to" value={name(task.assignee_id)} />
          <Info label="Assigned by" value={name(task.assigned_by)} />
          <Info
            label="Due"
            value={`${day(task.due_date)}${task.due_time ? ` · ${task.due_time.slice(0, 5)} IST` : ""}`}
          />
          <Info label="Priority / category" value={`${task.priority} / ${task.category || "—"}`} />
          <Info label="In the loop" value={task.subscriber_ids.map(name).join(", ") || "—"} />
          <Info label="Tags" value={task.tags.join(", ") || "—"} />
          {task.recurrence_id ? <Info label="Repeats" value={task.frequency} /> : null}
          {task.requires_photo ? (
            <Info label="Completion rule" value="Photo proof required" />
          ) : null}
          {task.description ? (
            <div className="sm:col-span-2">
              <Info label="Description" value={task.description} />
            </div>
          ) : null}
          {task.completion_note ? (
            <div className="sm:col-span-2">
              <Info label="Latest remark" value={task.completion_note} />
            </div>
          ) : null}
        </div>
        {canManage ? (
          <div className="flex justify-end">
            <Button size="sm" variant="outline" onClick={() => onEdit(task)}>
              Edit details
            </Button>
          </div>
        ) : null}

        {canChangeStatus && statusOptions.length ? (
          <section className="space-y-2 rounded-lg border p-3">
            <h3 className="font-semibold">Update status</h3>
            <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger aria-label="New status">
                  <SelectValue placeholder="New status" />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((s) => (
                    <SelectItem key={s} value={s}>
                      {!open ? `Reopen as ${TASK_STATUS[s]}` : TASK_STATUS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Textarea
                rows={2}
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Remark (required) — what happened?"
                aria-label="Remark"
              />
            </div>
            <Button
              disabled={!status || !remark.trim() || run.isPending}
              onClick={() =>
                run.mutate(() =>
                  supabase.rpc("manual_task_set_status", {
                    _task: task.id,
                    _status: status,
                    _remark: remark.trim(),
                  }),
                )
              }
            >
              Save status
            </Button>
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-semibold">
            Checklist{" "}
            {items.length ? (
              <span className="text-label text-muted-foreground">
                ({items.filter((i) => i.done).length}/{items.length})
              </span>
            ) : null}
          </h3>
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={i.done}
                disabled={!(isAssignee || canManage) || !open}
                onCheckedChange={(v) =>
                  run.mutate(() =>
                    supabase
                      .from("manual_task_checklist_items")
                      .update({ done: v === true })
                      .eq("id", i.id),
                  )
                }
                aria-label={i.label}
              />
              <span className={i.done ? "flex-1 text-muted-foreground line-through" : "flex-1"}>
                {i.label}
              </span>
              {i.done && i.done_by ? (
                <span className="text-label text-muted-foreground">{name(i.done_by)}</span>
              ) : null}
              {canManage && open ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${i.label}`}
                  onClick={() =>
                    run.mutate(() =>
                      supabase.from("manual_task_checklist_items").delete().eq("id", i.id),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {!items.length ? <p className="text-label text-muted-foreground">No checklist.</p> : null}
          {canManage && open ? (
            <div className="flex gap-2">
              <Input
                value={newItem}
                onChange={(e) => setNewItem(e.target.value)}
                placeholder="Add a checklist item"
              />
              <Button
                variant="outline"
                disabled={!newItem.trim()}
                onClick={() => {
                  const label = newItem.trim();
                  setNewItem("");
                  run.mutate(() =>
                    supabase
                      .from("manual_task_checklist_items")
                      .insert({ task_id: task.id, label, sort: items.length + 1 }),
                  );
                }}
              >
                Add
              </Button>
            </div>
          ) : null}
        </section>

        {!task.parent_task_id && !task.recurrence_id ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">
                Subtasks{" "}
                {subtasks.length ? (
                  <span className="text-label text-muted-foreground">
                    ({subtasks.filter((s) => s.status === "done").length}/{subtasks.length})
                  </span>
                ) : null}
              </h3>
              {open && (isAssignee || canManage) ? (
                <Button size="sm" variant="outline" onClick={() => onAddSubtask(task)}>
                  Add subtask
                </Button>
              ) : null}
            </div>
            {subtasks.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onOpenTask(s)}
                className="flex w-full items-center justify-between rounded border px-3 py-2 text-left text-sm hover:bg-muted/40"
              >
                <span>
                  {s.title} · {name(s.assignee_id)}
                </span>
                <span className="text-label text-muted-foreground">
                  {TASK_STATUS[s.status]} · {day(s.due_date)}
                </span>
              </button>
            ))}
            {!subtasks.length ? (
              <p className="text-label text-muted-foreground">
                No subtasks. The task can only be completed once every subtask is done.
              </p>
            ) : null}
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-semibold">Files & voice notes</h3>
          {(detail.data?.files ?? []).map((f) => (
            <div key={f.id} className="flex items-center gap-2 text-sm">
              <button
                type="button"
                className="flex-1 truncate text-left text-primary underline"
                onClick={() => void openFile(f)}
              >
                {f.kind === "voice" ? "🎙 " : f.kind === "proof" ? "📷 " : ""}
                {f.file_name}
              </button>
              <span className="text-label text-muted-foreground">{name(f.uploaded_by)}</span>
              {f.uploaded_by === user?.id || canManage ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${f.file_name}`}
                  onClick={() => removeFile(f)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {canAddFiles ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={fileKind} onValueChange={(v) => setFileKind(v as "file" | "proof")}>
                <SelectTrigger className="w-36" aria-label="File type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="file">Attachment</SelectItem>
                  <SelectItem value="proof">Photo proof</SelectItem>
                </SelectContent>
              </Select>
              <input
                ref={fileInput}
                type="file"
                className="hidden"
                accept={fileKind === "proof" ? "image/*" : undefined}
                capture={fileKind === "proof" ? "environment" : undefined}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void upload(f, f.name, fileKind);
                }}
              />
              <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
                <Paperclip className="mr-1 h-4 w-4" />
                Upload
              </Button>
              {recording ? (
                <Button size="sm" variant="destructive" onClick={() => recording.stop()}>
                  <Square className="mr-1 h-4 w-4" />
                  Stop recording
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => void startVoice()}>
                  <Mic className="mr-1 h-4 w-4" />
                  Voice note
                </Button>
              )}
              <span className="text-label text-muted-foreground">
                Max 10 MB · voice up to 2 min
              </span>
            </div>
          ) : null}
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">Reminders</h3>
          {(detail.data?.rems ?? []).map((r) => (
            <div key={r.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">
                {reminderLabel(r.offset_minutes)} · {r.channel === "email" ? "App + email" : "App"}
                {r.sent_at ? ` · sent ${dt(r.sent_at)}` : ""}
              </span>
              {canManage ? (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Remove reminder"
                  onClick={() =>
                    run.mutate(() => supabase.from("manual_task_reminders").delete().eq("id", r.id))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {!(detail.data?.rems ?? []).length ? (
            <p className="text-label text-muted-foreground">
              No reminders. The daily task digest still lists overdue work.
            </p>
          ) : null}
          {canManage && open && (detail.data?.rems.length ?? 0) < 5 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                min={1}
                max={30}
                className="w-20"
                value={remAmount}
                onChange={(e) => setRemAmount(Math.max(1, Number(e.target.value) || 1))}
                aria-label="Reminder amount"
              />
              <Select value={remUnit} onValueChange={(v) => setRemUnit(v as typeof remUnit)}>
                <SelectTrigger className="w-28" aria-label="Unit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="minutes">minutes</SelectItem>
                  <SelectItem value="hours">hours</SelectItem>
                  <SelectItem value="days">days</SelectItem>
                </SelectContent>
              </Select>
              <Select value={remWhen} onValueChange={(v) => setRemWhen(v as typeof remWhen)}>
                <SelectTrigger className="w-28" aria-label="Before or after">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="before">before</SelectItem>
                  <SelectItem value="after">after</SelectItem>
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  run.mutate(() =>
                    supabase
                      .from("manual_task_reminders")
                      .insert({
                        task_id: task.id,
                        offset_minutes: reminderOffset(remAmount, remUnit, remWhen),
                      }),
                  )
                }
              >
                Add reminder
              </Button>
            </div>
          ) : null}
        </section>

        <section className="space-y-2 border-t pt-4">
          <h3 className="font-semibold">History</h3>
          {detail.isLoading ? (
            <p className="text-label text-muted-foreground">Loading…</p>
          ) : (
            (detail.data?.hist ?? []).map((h) => (
              <div key={h.id} className="border-l-2 border-primary/30 pl-3">
                <p className="text-sm">{histLabel(h)}</p>
                <p className="text-label text-muted-foreground">{dt(h.created_at)}</p>
              </div>
            ))
          )}
          {detail.error ? (
            <p role="alert" className="text-sm text-destructive">
              {(detail.error as Error).message}
            </p>
          ) : null}
        </section>
        <Label className="sr-only">End of task</Label>
      </DialogContent>
    </Dialog>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-label text-muted-foreground">{label}</p>
      <p className="break-words">{value}</p>
    </div>
  );
}

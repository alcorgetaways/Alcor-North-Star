import { taskBlockerFields, taskDateError } from "@/lib/form-rules";
import { canOverrideGateLock, gateLockMessage } from "@/lib/task-locks";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, FileText, Loader2, X } from "lucide-react";
import { FormSection } from "@/components/FormSection";
import { StatusBadge } from "@/components/StatusBadge";
import { escalationLabel } from "@/components/BlockedTasks";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TASK_STATUSES, TASK_STATUS_LABEL, fmtDate, fmtDateTime, isOverdue } from "@/lib/launch";
import { openEvidenceUrl } from "@/lib/evidence";

export type BoardTask = {
  id: string;
  launch_id: string;
  module_code: string;
  code: string;
  name: string;
  standard: string | null;
  week_label: string | null;
  week_due: number;
  due_date: string;
  status: string;
  assignee_id: string | null;
  backup_id: string | null;
  evidence_url: string | null;
  notes: string | null;
  requires_client_approval: boolean;
  client_approved_at: string | null;
  carried_from_task_id: string | null;
  gate_a_override_at?: string | null;
  phase_code?: string | null;
  blocker_reason?: string | null;
  blocker_impact?: string | null;
  escalation_level?: number;
};

type Staff = { id: string; full_name: string };

function evidenceDisplayName(path: string, index: number) {
  const storedName = path.split("/").pop() ?? path;
  const withOriginalName = storedName.match(/^[0-9a-f-]{36}[-_](.+)$/i);
  if (withOriginalName?.[1]) return withOriginalName[1];
  if (/^[0-9a-f-]{36}\.(pdf|png|jpg|jpeg)$/i.test(storedName)) {
    const type = storedName.split(".").pop()?.toUpperCase() ?? "FILE";
    return `Earlier upload ${index + 1} · ${type}`;
  }
  return storedName;
}

export function TaskSheet({
  task,
  staff,
  canEditPlan,
  onClose,
  invalidateKeys,
}: {
  task: BoardTask | null;
  staff: Staff[];
  canEditPlan: boolean;
  onClose: () => void;
  invalidateKeys: unknown[][];
}) {
  const qc = useQueryClient();
  const { isManager, roles } = useAuth();
  const isFinanceCalendarTask = task?.module_code === "FIN" && task.code === "FIN.ONB.05" && roles.includes("finance");
  const contractDates = useQuery({
    queryKey: ["finance-onboarding-contract-dates", task?.launch_id],
    enabled: Boolean(task && isFinanceCalendarTask),
    queryFn: async () => {
      if (!task) return { contract_start: null, contract_end: null };
      const { data, error } = await supabase.from("client_launches").select("contract_start, contract_end").eq("id", task.launch_id).single();
      if (error) throw error;
      return data;
    },
  });
  const [overrideReason, setOverrideReason] = useState("");
  const lock = useQuery({ queryKey: ["task-lock", task?.id], enabled: Boolean(task), queryFn: async () => {
    if (!task) return false;
    const { data, error } = await supabase.rpc("task_gate_a_locked", { _task: task.id });
    if (error) throw error;
    return data;
  }});
  const locked = lock.data === true;
  async function override() {
    if (!task) return;
    const { error } = await supabase.rpc("override_gate_a_task", { _task: task.id, _reason: overrideReason });
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: ["task-lock", task.id] });
    for (const k of invalidateKeys) qc.invalidateQueries({ queryKey: k });
    toast.success("Task override recorded");
  }
  const [form, setForm] = useState({ status: "", evidence_url: "", evidence_files: [] as string[], contract_start: "", contract_end: "", notes: "", assignee_id: "", backup_id: "", due_date: "", blocker_reason: "", blocker_impact: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!task) return;
    const evidenceEntries = (task.evidence_url ?? "").split("\n").map((entry) => entry.trim()).filter(Boolean);
    setForm({
      status: task.status,
      evidence_url: evidenceEntries.filter((entry) => !entry.includes("/task-evidence/")).join("\n"),
      evidence_files: evidenceEntries.filter((entry) => entry.includes("/task-evidence/")),
      contract_start: "",
      contract_end: "",
      notes: task.notes ?? "",
      assignee_id: task.assignee_id ?? "",
      backup_id: task.backup_id ?? "",
      due_date: task.due_date,
      blocker_reason: task.blocker_reason ?? "Other blocker",
      blocker_impact: task.blocker_impact ?? "",
    });
  }, [task]);

  useEffect(() => {
    if (!contractDates.data) return;
    setForm((prev) => ({ ...prev, contract_start: contractDates.data.contract_start ?? "", contract_end: contractDates.data.contract_end ?? "" }));
  }, [contractDates.data]);

  const activity = useQuery({
    queryKey: ["task-activity", task?.id],
    enabled: !!task,
    queryFn: async () => {
      if (!task) return [];
      const { data, error } = await supabase
        .from("task_activity")
        .select("id, user_id, action, from_status, to_status, note, created_at")
        .eq("task_id", task.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const lastChangeRequest = (activity.data ?? []).find((a) => a.action === "client_changes_requested");
  const name = (id: string | null | undefined) => staff.find((s) => s.id === id)?.full_name ?? (id ? "Unknown" : "—");

  async function save() {
    if (!task || locked) return;
    const combinedEvidence = [form.evidence_url.trim(), ...form.evidence_files].filter(Boolean).join("\n");
    if (
      task.requires_client_approval &&
      form.status === "waiting_client" &&
      task.status !== "waiting_client" &&
      !combinedEvidence
    ) {
      toast.error("Add the evidence link first — the hotel owner must see the work before approving.");
      return;
    }
    const dateError = taskDateError(canEditPlan, form.due_date);
    if (dateError) { toast.error(dateError); return; }
    setSaving(true);
    if (isFinanceCalendarTask && contractDates.data &&
      (form.contract_start !== (contractDates.data.contract_start ?? "") || form.contract_end !== (contractDates.data.contract_end ?? ""))) {
      const { error: datesError } = await supabase.rpc("set_finance_onboarding_contract_dates", {
        _launch_id: task.launch_id,
        // The RPC accepts SQL NULL to clear dates; generated argument types omit nullability.
        _contract_start: (form.contract_start || null) as unknown as string,
        _contract_end: (form.contract_end || null) as unknown as string,
      });
      if (datesError) {
        setSaving(false);
        toast.error(datesError.message);
        return;
      }
      qc.invalidateQueries({ queryKey: ["finance-onboarding-contract-dates", task.launch_id] });
      qc.invalidateQueries({ queryKey: ["client-commercials"] });
      qc.invalidateQueries({ queryKey: ["finance-overview"] });
    }
    const patch = {
      status: form.status as typeof task.status,
      evidence_url: combinedEvidence || null,
      notes: form.notes || null,
      ...taskBlockerFields(form.status, form.blocker_reason, form.blocker_impact),
      ...(canEditPlan
        ? { assignee_id: form.assignee_id || null, backup_id: form.backup_id || null, due_date: form.due_date }
        : {}),
    };
    const { data: updated, error } = await supabase
      .from("client_tasks")
      .update(patch)
      .eq("id", task.id)
      .select("id, status")
      .maybeSingle();
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (!updated || updated.status !== form.status) {
      toast.error("The task update was not confirmed. Check your access, then refresh and try again.");
      return;
    }
    const removedFiles = (task.evidence_url ?? "").split("\n").map((e) => e.trim())
      .filter((e) => e.includes("/task-evidence/") && !form.evidence_files.includes(e));
    if (removedFiles.length) {
      const { error: removeError } = await supabase.storage.from("client-files").remove(removedFiles);
      if (removeError) toast.error(`Task saved, but an old file could not be deleted: ${removeError.message}`);
    }
    toast.success(`${task.code} saved`);
    for (const k of invalidateKeys) qc.invalidateQueries({ queryKey: k });
    qc.invalidateQueries({ queryKey: ["task-activity", task.id] });
    qc.invalidateQueries({ queryKey: ["my-tasks"] });
    onClose();
  }

  return (
    <Sheet open={!!task} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {task ? (
          <>
            <SheetHeader>
              <SheetTitle className="text-card-title font-semibold">
                <span className="text-muted-foreground">{task.code}</span> · {task.name}
              </SheetTitle>
              <SheetDescription>
                {task.week_label ?? `Week ${task.week_due}`} · due {fmtDate(task.due_date)}
                {isOverdue(task) ? <span className="ml-2 font-medium text-destructive">Overdue</span> : null}
              </SheetDescription>
            </SheetHeader>

            <div className="mt-5 space-y-5 px-4 pb-6 text-sm">
              {task.carried_from_task_id ? <Badge variant="outline">Carried over</Badge> : null}
              {task.notes && task.notes.startsWith("Carried over from") ? (
                <p className="rounded-lg border border-gold/40 bg-gold/10 p-2 text-xs">{task.notes}</p>
              ) : null}
              {task.standard ? (
                <div>
                  <p className="text-label-muted">How to do it</p>
                  <p className="mt-1 whitespace-pre-line">{task.standard}</p>
                </div>
              ) : null}

              {isFinanceCalendarTask ? (
                <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="finance-contract-start">Contract start date</Label>
                    <Input id="finance-contract-start" type="date" value={form.contract_start} disabled={locked || saving || contractDates.isLoading} onChange={(e) => setForm({ ...form, contract_start: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="finance-contract-end">Contract end date</Label>
                    <Input id="finance-contract-end" type="date" min={form.contract_start || undefined} value={form.contract_end} disabled={locked || saving || contractDates.isLoading} onChange={(e) => setForm({ ...form, contract_end: e.target.value })} />
                  </div>
                  {contractDates.error ? <p className="col-span-2 text-xs text-destructive">Could not load contract dates: {contractDates.error.message}</p> : null}
                </div>
              ) : null}

              {task.requires_client_approval ? (
                <div className="rounded-lg border border-warning/50 bg-warning/10 p-3">
                  <p className="font-medium">Needs the hotel's approval</p>
                  <p className="text-xs text-muted-foreground">
                    {task.client_approved_at
                      ? `Approved by the owner on ${fmtDateTime(task.client_approved_at)}`
                      : "Not approved yet — set the status to “Waiting on client” to ask the hotel owner (an evidence link is required)."}
                  </p>
                  {!task.client_approved_at && lastChangeRequest ? (
                    <p className="mt-1 text-xs font-medium text-warning-foreground">
                      Owner asked for changes: {lastChangeRequest.note}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {locked ? <div className="space-y-2 border-l-2 border-warning pl-3"><p className="font-medium">{gateLockMessage(task.code)}</p>{isManager && canOverrideGateLock(task.code) ? <><Label>Override reason</Label><Textarea value={overrideReason} onChange={e => setOverrideReason(e.target.value)} /><Button variant="outline" onClick={override} disabled={!overrideReason.trim()}>Override this task</Button></> : null}</div> : null}
              <fieldset disabled={locked || lock.isLoading} className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Assignee</Label>
                  {canEditPlan ? (
                    <StaffSelect staff={staff} value={form.assignee_id} onChange={(v) => setForm({ ...form, assignee_id: v })} exclude={form.backup_id} />
                  ) : (
                    <p>{name(task.assignee_id)}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label>Backup</Label>
                  {canEditPlan ? (
                    <StaffSelect staff={staff} value={form.backup_id} onChange={(v) => setForm({ ...form, backup_id: v })} exclude={form.assignee_id} />
                  ) : (
                    <p>{name(task.backup_id)}</p>
                  )}
                </div>
                {canEditPlan ? (
                  <div className="space-y-1.5">
                    <Label>Due date</Label>
                    <Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                    <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TASK_STATUSES.map((s) => (
                        <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Evidence link</Label>
                <Input placeholder="https://…" value={form.evidence_url} onChange={(e) => setForm({ ...form, evidence_url: e.target.value })} />
                {form.evidence_files.length ? (
                  <ul className="space-y-2 rounded-xl border bg-muted/20 p-2" aria-label="Attached evidence files">
                    {form.evidence_files.map((path, index) => {
                      const fileName = evidenceDisplayName(path, index);
                      return (
                        <li key={path} className="flex min-w-0 items-center gap-3 rounded-lg border bg-background px-3 py-2.5 shadow-sm">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/5 text-primary"><FileText className="h-4 w-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium" title={fileName}>{fileName}</span>
                            <span className="block text-xs text-muted-foreground">Evidence attachment</span>
                          </span>
                          <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" disabled={saving} onClick={async () => {
                            const tab = window.open("about:blank", "_blank");
                            if (!tab) { toast.error("Allow pop-ups to open the evidence file."); return; }
                            tab.opener = null;
                            const url = await openEvidenceUrl(path);
                            if (!url) { tab.close(); toast.error("Could not open this evidence file. Check your access and try again."); return; }
                            tab.location.href = url;
                          }}><ExternalLink className="h-3.5 w-3.5" /> Open</Button>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${fileName}`} disabled={saving} onClick={() => {
                            // Only detach here; the stored file is deleted after Save succeeds.
                            setForm((prev) => ({ ...prev, evidence_files: prev.evidence_files.filter((item) => item !== path) }));
                            toast.success(`${fileName} will be removed when you save`);
                          }}><X className="h-4 w-4" /></Button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <Label htmlFor="task-evidence-file">Upload evidence</Label>
                <Input id="task-evidence-file" type="file" multiple accept="application/pdf,image/png,image/jpeg" disabled={saving} onChange={async e => {
                  const files=Array.from(e.target.files ?? []);if(!files.length||!task)return;
                  const invalid=files.find(file=>file.size>10*1024*1024||!['application/pdf','image/png','image/jpeg'].includes(file.type));
                  if(invalid){toast.error(invalid.size>10*1024*1024?'Each file must be 10 MB or smaller':'Choose PDF, PNG or JPEG files');e.target.value='';return;}
                  setSaving(true);
                  // QA-19: any failure (network, storage) must release the sheet.
                  try{
                    const {data:row,error:readError}=await supabase.from('client_tasks').select('client_id').eq('id',task.id).maybeSingle();
                    if(readError||!row){toast.error(readError?.message??'Task not found');return;}
                    const uploaded:string[]=[];
                    for(const file of files){
                      const extension=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg';
                      const safeName=file.name.normalize('NFKD').replace(/[^\w.-]+/g,'_').replace(/^[_-]+|[_-]+$/g,'').slice(-100)||`evidence.${extension}`;
                      const path=`${row.client_id}/task-evidence/${task.id}/${crypto.randomUUID()}-${safeName}`;
                      const {error}=await supabase.storage.from('client-files').upload(path,file,{contentType:file.type});
                      if(error)throw error;
                      uploaded.push(path);
                    }
                    setForm(prev=>({...prev,evidence_files:[...prev.evidence_files,...uploaded]}));
                    toast.success(`${uploaded.length} evidence file${uploaded.length===1?'':'s'} uploaded`);
                  }catch(err){toast.error(err instanceof Error?err.message:'Upload failed');}
                  finally{setSaving(false);e.target.value='';}
                }}/>
              </div>
              {['blocked','waiting_client'].includes(form.status) ? <FormSection title="Blocker"><StatusBadge status="blocked" label={escalationLabel(task.escalation_level ?? 0)}/><Label>Reason</Label><Select value={form.status==='waiting_client'?'Waiting on client approval':form.blocker_reason} onValueChange={v=>setForm({...form,blocker_reason:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="Other blocker">Other blocker</SelectItem>{task.requires_client_approval?<SelectItem value="Waiting on client approval">Waiting on client approval</SelectItem>:null}</SelectContent></Select><Label>Impact on progress</Label><Textarea value={form.blocker_impact} onChange={e=>setForm({...form,blocker_impact:e.target.value})}/></FormSection>:null}
              <div className="space-y-1.5">
                <Label>Notes</Label>
                <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>

              <Button onClick={save} disabled={saving} className="w-full">
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Save task
              </Button>

              </fieldset>
              <div>
                <p className="text-label-muted">History</p>
                <ul className="mt-2 space-y-2">
                  {(activity.data ?? []).map((a) => (
                    <li key={a.id} className="border-l-2 border-border pl-3">
                      <p>
                        <span className="font-medium">{name(a.user_id) === "—" ? "System" : name(a.user_id)}</span>{" "}
                        {a.action === "status"
                          ? `moved ${TASK_STATUS_LABEL[a.from_status ?? ""] ?? a.from_status ?? "—"} → ${TASK_STATUS_LABEL[a.to_status ?? ""] ?? a.to_status}`
                          : a.action.replace(/_/g, " ")}
                      </p>
                      {a.note ? <p className="text-xs text-muted-foreground">{a.note}</p> : null}
                      <p className="text-label text-muted-foreground">{fmtDateTime(a.created_at)}</p>
                    </li>
                  ))}
                  {activity.data && !activity.data.length ? <li className="text-muted-foreground">No activity yet.</li> : null}
                </ul>
              </div>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function StaffSelect({ staff, value, onChange, exclude }: { staff: Staff[]; value: string; onChange: (v: string) => void; exclude?: string }) {
  const options = exclude ? staff.filter((s) => s.id !== exclude) : staff;
  return (
    <Select value={value || "none"} onValueChange={(v) => onChange(v === "none" ? "" : v)}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Unassigned</SelectItem>
        {(value && exclude === value ? staff : options).map((s) => (
          <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

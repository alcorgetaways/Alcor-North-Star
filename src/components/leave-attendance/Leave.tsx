import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { buildDays, countedDays, isOffDay, LEAVE_STATUS, UNIT_LABEL, unitsFor, type LeaveDayDraft, type LeaveUnit } from "@/lib/leave-attendance";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStaff } from "@/components/team-tasks/data";
import { SELFIE_BUCKET } from "./Punch";

export type LeaveType = { id: string; code: string; name: string; description: string | null; allotted_per_year: number; paid: boolean; backdated_days: number; advance_days: number; include_holidays: boolean; include_week_offs: boolean; allow_half: boolean; allow_quarter: boolean; active: boolean; sort: number };
type Req = { id: string; user_id: string; leave_type_id: string; from_date: string; to_date: string; reason: string; status: string; decision_remark: string | null; created_at: string; attachment_path: string | null };
type Day = { id: string; request_id: string; day: string; unit: LeaveUnit; amount: number; counted: boolean; status: string };
const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

export function useLeaveTypes() {
  return useQuery({
    queryKey: ["leave-types"],
    queryFn: async () => {
      const { data, error } = await supabase.from("leave_types").select("*").order("sort");
      if (error) throw error;
      return (data ?? []) as unknown as LeaveType[];
    },
  });
}
function useOffDays() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["off-days", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const [w, h] = await Promise.all([supabase.from("staff_week_offs").select("user_id, weekdays"), supabase.from("activity_holidays").select("day")]);
      const rows = (w.data ?? []) as { user_id: string | null; weekdays: number[] }[];
      const weekOffs = rows.find((r) => r.user_id === user?.id)?.weekdays ?? rows.find((r) => r.user_id === null)?.weekdays ?? [0];
      return { weekOffs, holidays: new Set(((h.data ?? []) as { day: string }[]).map((x) => x.day)) };
    },
  });
}
function useRequests(scope: "mine" | "others") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["leave-requests", scope, user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      let q = supabase.from("leave_requests").select("*").order("created_at", { ascending: false }).limit(300);
      q = scope === "mine" ? q.eq("user_id", user!.id) : q.neq("user_id", user!.id).eq("status", "pending");
      const { data, error } = await q;
      if (error) throw error;
      const reqs = (data ?? []) as unknown as Req[];
      const ids = reqs.map((r) => r.id);
      const days = ids.length ? await supabase.from("leave_request_days").select("*").in("request_id", ids).order("day") : { data: [], error: null };
      if (days.error) throw days.error;
      return { reqs, days: (days.data ?? []) as unknown as Day[] };
    },
  });
}

/** Balances + apply form + my requests. */
export function MyLeave() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const types = useLeaveTypes();
  const off = useOffDays();
  const mine = useRequests("mine");
  const balances = useQuery({
    queryKey: ["leave-balances", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("leave_balances", {});
      if (error) throw error;
      return data ?? [];
    },
  });
  const [typeId, setTypeId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [units, setUnits] = useState<Record<string, LeaveUnit>>({});
  const type = types.data?.find((t) => t.id === typeId);
  const days: LeaveDayDraft[] = useMemo(() => {
    const offFn = (d: string) => isOffDay(d, off.data?.weekOffs ?? [0], off.data?.holidays ?? new Set());
    return buildDays(from, to || from, offFn).map((d) => ({ ...d, unit: units[d.day] ?? "full" }));
  }, [from, to, units, off.data]);
  const bal = balances.data?.find((b) => b.leave_type_id === typeId);
  const preview = type ? countedDays(days, type) : 0;

  const apply = useMutation({
    mutationFn: async () => {
      if (!type) throw new Error("Choose a leave type");
      if (!days.length) throw new Error("Choose the dates");
      if (!reason.trim()) throw new Error("A reason is required");
      let path: string | null = null;
      if (file) {
        if (file.size > 5 * 1024 * 1024) throw new Error("Attachment must be 5 MB or smaller");
        path = `${user!.id}/leave-${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_").slice(-60)}`;
        const up = await supabase.storage.from(SELFIE_BUCKET).upload(path, file);
        if (up.error) throw up.error;
      }
      const { error } = await supabase.rpc("apply_leave", { _leave_type: type.id, _days: days.map((d) => ({ day: d.day, unit: d.unit })), _reason: reason.trim(), ...(path ? { _attachment_path: path } : {}) });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Leave request sent to your manager");
      setFrom(""); setTo(""); setReason(""); setFile(null); setUnits({});
      void qc.invalidateQueries({ queryKey: ["leave-requests"] });
      void qc.invalidateQueries({ queryKey: ["leave-balances"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const withdraw = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.rpc("cancel_leave", { _request: id }); if (error) throw new Error(error.message); },
    onSuccess: () => { toast.success("Request withdrawn"); void qc.invalidateQueries({ queryKey: ["leave-requests"] }); void qc.invalidateQueries({ queryKey: ["leave-balances"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const typeName = (id: string) => types.data?.find((t) => t.id === id)?.name ?? "Leave";

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(balances.data ?? []).map((b) => (
          <div key={b.leave_type_id} className="rounded-xl border bg-card p-4">
            <p className="text-label text-muted-foreground">{b.name}{b.paid ? "" : " · unpaid"}</p>
            <p className="text-2xl font-semibold">{Number(b.balance)}<span className="text-sm font-normal text-muted-foreground"> / {Number(b.allotted)}</span></p>
            <p className="text-label text-muted-foreground">{Number(b.used)} used · {Number(b.pending)} pending</p>
          </div>
        ))}
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">Apply for leave</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label>Leave type *</Label>
            <Select value={typeId} onValueChange={setTypeId}><SelectTrigger aria-label="Leave type"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{(types.data ?? []).filter((t) => t.active).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label>From *</Label><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></div>
          <div className="space-y-1"><Label>To *</Label><Input type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        {type ? <p className="text-label text-muted-foreground">Balance {bal ? Number(bal.balance) : "—"} · up to {type.backdated_days} days back and {type.advance_days} days ahead{type.include_week_offs ? " · weekly offs count" : " · weekly offs and holidays don't count"}</p> : null}
        {days.length && type ? (
          <div className="divide-y rounded-lg border">
            {days.map((d) => (
              <div key={d.day} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>{fmt(d.day)}{d.off ? <span className="ml-2 text-label text-muted-foreground">week off / holiday</span> : null}</span>
                <Select value={d.unit} onValueChange={(v) => setUnits({ ...units, [d.day]: v as LeaveUnit })}>
                  <SelectTrigger className="h-8 w-40" aria-label={`Unit for ${d.day}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{unitsFor(type).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            ))}
            <p className="px-3 py-2 text-sm font-medium">Counts as about {preview} day(s)</p>
          </div>
        ) : null}
        <div className="space-y-1"><Label>Reason *</Label><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do you need leave?" /></div>
        <div className="flex flex-wrap items-center gap-3">
          <Input type="file" className="max-w-xs" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Attachment (optional)" />
          <Button disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? "Sending…" : "Send request"}</Button>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-section-title font-semibold">My requests</h2>
        <div className="overflow-hidden rounded-xl border bg-card">
          {(mine.data?.reqs ?? []).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-b-0">
              <div className="min-w-0 flex-1"><p className="font-medium">{typeName(r.leave_type_id)} · {fmt(r.from_date)}{r.to_date !== r.from_date ? ` – ${fmt(r.to_date)}` : ""}</p>
                <p className="text-label text-muted-foreground">{(mine.data?.days ?? []).filter((d) => d.request_id === r.id && d.counted).reduce((s, d) => s + Number(d.amount), 0)} day(s) · {r.reason}{r.decision_remark ? ` · Manager: “${r.decision_remark}”` : ""}</p></div>
              <span className="text-label">{LEAVE_STATUS[r.status] ?? r.status}</span>
              {r.status === "pending" ? <Button size="sm" variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(r.id)}>Withdraw</Button> : null}
            </div>
          ))}
          {!(mine.data?.reqs ?? []).length ? <p className="p-4 text-sm text-muted-foreground">{mine.isLoading ? "Loading…" : "No leave requests yet."}</p> : null}
        </div>
      </section>
    </div>
  );
}

type Reg = { id: string; user_id: string; day: string; login_time: string; logout_time: string; reason: string; status: string; decision_remark: string | null };
/** Pending leave + regularizations for the people I can approve (reporting chain, HR, management). */
export function Approvals() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const staff = useStaff();
  const types = useLeaveTypes();
  const pending = useRequests("others");
  const regs = useQuery({
    queryKey: ["regularizations", "others", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.from("attendance_regularizations").select("*").neq("user_id", user!.id).eq("status", "pending").order("day");
      if (error) throw error;
      return (data ?? []) as unknown as Reg[];
    },
  });
  const [remark, setRemark] = useState<Record<string, string>>({});
  const [rejectDays, setRejectDays] = useState<Record<string, string[]>>({});
  const name = (id: string) => staff.data?.find((s) => s.id === id)?.full_name ?? "Team member";
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["leave-requests"] }); void qc.invalidateQueries({ queryKey: ["regularizations"] }); void qc.invalidateQueries({ queryKey: ["attendance-summary"] }); };
  const decide = useMutation({
    mutationFn: async (a: { kind: "leave" | "reg"; id: string; approve: boolean }) => {
      const r = (remark[a.id] ?? "").trim();
      if (!r) throw new Error("Add a remark");
      const { error } = a.kind === "leave"
        ? await supabase.rpc("decide_leave", { _request: a.id, _decision: a.approve ? "approve" : "reject", _remark: r, _rejected_days: rejectDays[a.id] ?? [] })
        : await supabase.rpc("decide_regularization", { _id: a.id, _approve: a.approve, _remark: r });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Decision saved"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const reqs = pending.data?.reqs ?? [];
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h2 className="text-section-title font-semibold">Leave to approve</h2>
        {reqs.map((r) => {
          const days = (pending.data?.days ?? []).filter((d) => d.request_id === r.id);
          return (
            <div key={r.id} className="space-y-2 rounded-xl border bg-card p-4">
              <p className="font-medium">{name(r.user_id)} · {types.data?.find((t) => t.id === r.leave_type_id)?.name ?? "Leave"}</p>
              <p className="text-sm text-muted-foreground">{r.reason}</p>
              <div className="divide-y rounded-lg border">
                {days.map((d) => (
                  <label key={d.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                    <span>{fmt(d.day)} · {UNIT_LABEL[d.unit]}{d.counted ? "" : " · not counted"}</span>
                    <span className="flex items-center gap-2 text-label">Reject this day
                      <Checkbox checked={(rejectDays[r.id] ?? []).includes(d.id)} onCheckedChange={(c) => setRejectDays({ ...rejectDays, [r.id]: c ? [...(rejectDays[r.id] ?? []), d.id] : (rejectDays[r.id] ?? []).filter((x) => x !== d.id) })} /></span>
                  </label>
                ))}
              </div>
              <Textarea rows={2} placeholder="Remark (required)" value={remark[r.id] ?? ""} onChange={(e) => setRemark({ ...remark, [r.id]: e.target.value })} />
              <div className="flex gap-2">
                <Button disabled={decide.isPending} onClick={() => decide.mutate({ kind: "leave", id: r.id, approve: true })}>{(rejectDays[r.id] ?? []).length ? "Approve the rest" : "Approve"}</Button>
                <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ kind: "leave", id: r.id, approve: false })}>Reject</Button>
              </div>
            </div>
          );
        })}
        {!reqs.length ? <p className="text-sm text-muted-foreground">{pending.isLoading ? "Loading…" : "Nothing waiting for you."}</p> : null}
      </section>
      <section className="space-y-2">
        <h2 className="text-section-title font-semibold">Attendance regularizations</h2>
        {(regs.data ?? []).map((g) => (
          <div key={g.id} className="space-y-2 rounded-xl border bg-card p-4">
            <p className="font-medium">{name(g.user_id)} · {fmt(g.day)} · {g.login_time.slice(0, 5)}–{g.logout_time.slice(0, 5)}</p>
            <p className="text-sm text-muted-foreground">{g.reason}</p>
            <Textarea rows={2} placeholder="Remark (required)" value={remark[g.id] ?? ""} onChange={(e) => setRemark({ ...remark, [g.id]: e.target.value })} />
            <div className="flex gap-2">
              <Button disabled={decide.isPending} onClick={() => decide.mutate({ kind: "reg", id: g.id, approve: true })}>Approve</Button>
              <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ kind: "reg", id: g.id, approve: false })}>Reject</Button>
            </div>
          </div>
        ))}
        {!(regs.data ?? []).length ? <p className="text-sm text-muted-foreground">{regs.isLoading ? "Loading…" : "Nothing waiting for you."}</p> : null}
      </section>
    </div>
  );
}

/** Ask for a missed / wrong punch to be corrected. */
export function Regularize() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [d, setD] = useState({ day: "", login: "10:00", logout: "18:30", reason: "" });
  const mine = useQuery({
    queryKey: ["regularizations", "mine", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase.from("attendance_regularizations").select("*").eq("user_id", user!.id).order("day", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []) as unknown as Reg[];
    },
  });
  const send = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("request_regularization", { _day: d.day, _login: d.login, _logout: d.logout, _reason: d.reason.trim() });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success("Sent to your manager"); setD({ ...d, day: "", reason: "" }); void qc.invalidateQueries({ queryKey: ["regularizations"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">Regularize a day</h2>
        <p className="text-label text-muted-foreground">Forgot to punch, or were outside the office for work? Ask your manager to accept the real times (within 30 days).</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label>Date *</Label><Input type="date" value={d.day} onChange={(e) => setD({ ...d, day: e.target.value })} /></div>
          <div className="space-y-1"><Label>Login *</Label><Input type="time" value={d.login} onChange={(e) => setD({ ...d, login: e.target.value })} /></div>
          <div className="space-y-1"><Label>Logout *</Label><Input type="time" value={d.logout} onChange={(e) => setD({ ...d, logout: e.target.value })} /></div>
        </div>
        <Textarea rows={2} placeholder="Reason (required)" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />
        <Button disabled={!d.day || !d.reason.trim() || send.isPending} onClick={() => send.mutate()}>Send request</Button>
      </section>
      <div className="overflow-hidden rounded-xl border bg-card">
        {(mine.data ?? []).map((g) => (
          <div key={g.id} className="flex items-center justify-between gap-3 border-b px-4 py-3 text-sm last:border-b-0">
            <span>{fmt(g.day)} · {g.login_time.slice(0, 5)}–{g.logout_time.slice(0, 5)} · {g.reason}{g.decision_remark ? ` · “${g.decision_remark}”` : ""}</span>
            <span className="text-label">{LEAVE_STATUS[g.status] ?? g.status}</span>
          </div>
        ))}
        {!(mine.data ?? []).length ? <p className="p-4 text-sm text-muted-foreground">No regularizations yet.</p> : null}
      </div>
    </div>
  );
}

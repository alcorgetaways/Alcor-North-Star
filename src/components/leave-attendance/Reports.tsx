import { useEffect,useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { DAY_STATUS, hours, istTime, MODE_LABEL, monthRange, totals, type SummaryRow } from "@/lib/leave-attendance";
import { toCsv } from "@/lib/team-tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useStaffEmails } from "@/components/team-tasks/data";
import { useLeaveTypes } from "./Leave";

const thisMonth = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);
const TONE: Record<string, string> = { present: "text-emerald-700", regularized: "text-sky-700", leave: "text-violet-700", half_leave: "text-violet-700", absent: "text-destructive", holiday: "text-muted-foreground", week_off: "text-muted-foreground" };

/** Month report: per-person totals and a day-by-day view for one person. Scope = what the database lets me see. */
export function AttendanceReport() {
  const [month, setMonth] = useState(thisMonth);
  const [person, setPerson] = useState("all");
  const { from, to } = monthRange(month);
  const summary = useQuery({
    queryKey: ["attendance-summary", from, to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("attendance_summary", { _from: from, _to: to });
      if (error) throw error;
      return (data ?? []) as SummaryRow[];
    },
  });
  const rows = summary.data ?? [];
  const t = totals(rows);
  const mine = person === "all" ? [] : rows.filter((r) => r.user_id === person);
  const exportCsv = () => {
    const data = [["Person", "Date", "Status", "First in", "Last out", "Hours", "Late", "Verified", "Regularized", "Leave days"],
      ...rows.map((r) => [r.full_name, r.day, DAY_STATUS[r.status] ?? r.status, istTime(r.first_in), istTime(r.last_out), r.worked_minutes ? hours(r.worked_minutes) : "", r.late ? "Yes" : "", r.verified ? "Yes" : "", r.regularized ? "Yes" : "", String(r.leave_amount || "")])];
    const blob = new Blob([`\uFEFF${toCsv(data)}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `attendance-${month}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-section-title font-semibold">Attendance report</h2><p className="text-label text-muted-foreground">Verified = app punch inside the rules · Regularized = approved correction · Late = first login after shift start + grace.</p></div>
        <div className="flex flex-wrap gap-2">
          <Input type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value || thisMonth())} aria-label="Month" />
          <Select value={person} onValueChange={setPerson}><SelectTrigger className="w-48" aria-label="Person"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Everyone (totals)</SelectItem>{t.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.full_name}</SelectItem>)}</SelectContent></Select>
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download className="mr-1 h-4 w-4" />CSV</Button>
        </div>
      </div>
      {summary.error ? <p role="alert" className="text-sm text-destructive">{(summary.error as Error).message}</p> : null}
      {person === "all" ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-label text-muted-foreground"><tr>{["Person", "Present", "Verified", "Regularized", "Late", "Leave", "Absent", "Hours"].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{t.map((p) => (
              <tr key={p.user_id} className="cursor-pointer border-t hover:bg-muted/30" onClick={() => setPerson(p.user_id)}>
                <td className="px-3 py-2">{p.full_name}</td><td className="px-3 py-2">{p.present}</td><td className="px-3 py-2">{p.verified}</td><td className="px-3 py-2">{p.regularized}</td>
                <td className={cn("px-3 py-2", p.late && "text-amber-700")}>{p.late}</td><td className="px-3 py-2">{p.leave}</td><td className={cn("px-3 py-2", p.absent && "text-destructive")}>{p.absent}</td><td className="px-3 py-2">{hours(p.minutes)}</td>
              </tr>
            ))}</tbody>
          </table>
          {!t.length ? <p className="p-4 text-sm text-muted-foreground">{summary.isLoading ? "Loading…" : "No data."}</p> : null}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-label text-muted-foreground"><tr>{["Date", "Status", "In", "Out", "Hours", "Late"].map((h) => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{mine.map((r) => (
              <tr key={r.day} className="border-t"><td className="px-3 py-2">{new Date(`${r.day}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })}</td>
                <td className={cn("px-3 py-2", TONE[r.status])}>{DAY_STATUS[r.status] ?? r.status}</td><td className="px-3 py-2">{istTime(r.first_in)}</td><td className="px-3 py-2">{istTime(r.last_out)}</td>
                <td className="px-3 py-2">{r.worked_minutes ? hours(r.worked_minutes) : "—"}</td><td className="px-3 py-2">{r.late ? "Late" : ""}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type Loc = { id: string; name: string; lat: number; lng: number; radius_m: number; active: boolean };
/** Admin / management / HR: leave types, office locations, shift, attendance modes. */
export function LeaveSettings() {
  const qc = useQueryClient();
  const types = useLeaveTypes();
  const people = useStaffEmails(true);
  const data = useQuery({
    queryKey: ["attendance-admin"],
    queryFn: async () => {
      const [s, l, m] = await Promise.all([
        supabase.from("attendance_settings").select("*").single(),
        supabase.from("work_locations").select("*").order("name"),
        supabase.from("profiles").select("id, attendance_mode").eq("status", "active").is("client_id", null),
      ]);
      if (s.error) throw s.error;
      return {
        settings: s.data as { shift_start: string; grace_minutes: number; selfie_required: boolean; max_accuracy_m: number },
        locations: (l.data ?? []) as unknown as Loc[],
        modes: new Map(((m.data ?? []) as { id: string; attendance_mode: string }[]).map((x) => [x.id, x.attendance_mode])),
      };
    },
  });
  const [loc, setLoc] = useState({ name: "", lat: "", lng: "", radius_m: "200" });
  const [nt, setNt] = useState({ code: "", name: "", allotted: "0", paid: true });
  const run = useMutation({
    mutationFn: async (fn: () => PromiseLike<{ error: { message: string } | null }>) => { const { error } = await fn(); if (error) throw new Error(error.message); },
    onSuccess: () => { toast.success("Saved"); void qc.invalidateQueries({ queryKey: ["attendance-admin"] }); void qc.invalidateQueries({ queryKey: ["leave-types"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const here = () => navigator.geolocation?.getCurrentPosition((p) => setLoc((c) => ({ ...c, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })), () => toast.error("Location not available"), { enableHighAccuracy: true });
  const s = data.data?.settings;
  return (
    <div className="space-y-6">
      <p className="text-label text-muted-foreground">Holidays are kept in <Link to="/activity-settings" className="text-primary underline">Activity & Holidays</Link>; weekly offs and reporting managers in <Link to="/tasks" search={{ view: "settings" }} className="text-primary underline">Tasks → Settings</Link>.</p>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">Shift & punches</h2>
        {s ? (
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1"><Label>Shift start</Label><Input type="time" defaultValue={s.shift_start.slice(0, 5)} onBlur={(e) => run.mutate(() => supabase.from("attendance_settings").update({ shift_start: e.target.value }).eq("id", true))} /></div>
            <div className="space-y-1"><Label>Grace (minutes)</Label><Input type="number" min={0} max={240} defaultValue={s.grace_minutes} onBlur={(e) => run.mutate(() => supabase.from("attendance_settings").update({ grace_minutes: Number(e.target.value) }).eq("id", true))} /></div>
            <div className="space-y-1"><Label>GPS accuracy allowance (m)</Label><Input type="number" min={10} max={5000} defaultValue={s.max_accuracy_m} onBlur={(e) => run.mutate(() => supabase.from("attendance_settings").update({ max_accuracy_m: Number(e.target.value) }).eq("id", true))} /></div>
            <label className="flex items-center gap-2 pt-6 text-sm"><Switch checked={s.selfie_required} onCheckedChange={(v) => run.mutate(() => supabase.from("attendance_settings").update({ selfie_required: v }).eq("id", true))} />Selfie required</label>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">Office locations (geofence)</h2>
        {(data.data?.locations ?? []).map((l) => (
          <div key={l.id} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1">{l.name} · {l.lat.toFixed(5)}, {l.lng.toFixed(5)} · {l.radius_m} m</span>
            <label className="flex items-center gap-2 text-label">{l.active ? "Active" : "Off"}<Switch checked={l.active} onCheckedChange={(v) => run.mutate(() => supabase.from("work_locations").update({ active: v }).eq("id", l.id))} /></label>
          </div>
        ))}
        {!(data.data?.locations ?? []).length ? <p className="text-sm text-destructive">No office set — office staff cannot punch until you add one.</p> : null}
        <div className="grid gap-2 sm:grid-cols-5">
          <Input placeholder="Name, e.g. Neemrana office" value={loc.name} onChange={(e) => setLoc({ ...loc, name: e.target.value })} className="sm:col-span-2" />
          <Input placeholder="Latitude" value={loc.lat} onChange={(e) => setLoc({ ...loc, lat: e.target.value })} />
          <Input placeholder="Longitude" value={loc.lng} onChange={(e) => setLoc({ ...loc, lng: e.target.value })} />
          <Input placeholder="Radius m" value={loc.radius_m} onChange={(e) => setLoc({ ...loc, radius_m: e.target.value })} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={here}>Use my current location</Button>
          <Button disabled={!loc.name.trim() || !loc.lat || !loc.lng} onClick={() => run.mutate(async () => {
            const r = await supabase.from("work_locations").insert({ name: loc.name.trim(), lat: Number(loc.lat), lng: Number(loc.lng), radius_m: Number(loc.radius_m) || 200 });
            if (!r.error) setLoc({ name: "", lat: "", lng: "", radius_m: "200" });
            return r;
          })}>Add office</Button>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">Leave types</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-label text-muted-foreground"><tr>{["Type", "Days / year", "Paid", "Back days", "Ahead days", "Half", "Quarter", "Week offs count", "Holidays count", "Active"].map((h) => <th key={h} className="px-2 py-1 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{(types.data ?? []).map((t) => {
              const set = (patch: Record<string, unknown>) => run.mutate(() => supabase.from("leave_types").update(patch as never).eq("id", t.id));
              return (
                <tr key={t.id} className="border-t">
                  <td className="px-2 py-1">{t.code} · {t.name}</td>
                  <td className="px-2 py-1"><Input className="h-8 w-20" type="number" min={0} max={365} step={0.5} defaultValue={t.allotted_per_year} onBlur={(e) => Number(e.target.value) !== Number(t.allotted_per_year) && set({ allotted_per_year: Number(e.target.value) })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.paid} onCheckedChange={(v) => set({ paid: v })} /></td>
                  <td className="px-2 py-1"><Input className="h-8 w-16" type="number" defaultValue={t.backdated_days} onBlur={(e) => Number(e.target.value) !== t.backdated_days && set({ backdated_days: Number(e.target.value) })} /></td>
                  <td className="px-2 py-1"><Input className="h-8 w-16" type="number" defaultValue={t.advance_days} onBlur={(e) => Number(e.target.value) !== t.advance_days && set({ advance_days: Number(e.target.value) })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.allow_half} onCheckedChange={(v) => set({ allow_half: v })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.allow_quarter} onCheckedChange={(v) => set({ allow_quarter: v })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.include_week_offs} onCheckedChange={(v) => set({ include_week_offs: v })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.include_holidays} onCheckedChange={(v) => set({ include_holidays: v })} /></td>
                  <td className="px-2 py-1"><Switch checked={t.active} onCheckedChange={(v) => set({ active: v })} /></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Input className="w-24" placeholder="Code" value={nt.code} onChange={(e) => setNt({ ...nt, code: e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) })} />
          <Input className="w-48" placeholder="Name" value={nt.name} onChange={(e) => setNt({ ...nt, name: e.target.value })} />
          <Input className="w-24" type="number" placeholder="Days" value={nt.allotted} onChange={(e) => setNt({ ...nt, allotted: e.target.value })} />
          <label className="flex items-center gap-2 text-sm"><Switch checked={nt.paid} onCheckedChange={(v) => setNt({ ...nt, paid: v })} />Paid</label>
          <Button variant="outline" disabled={nt.code.length < 2 || !nt.name.trim()} onClick={() => run.mutate(async () => {
            const r = await supabase.from("leave_types").insert({ code: nt.code, name: nt.name.trim(), allotted_per_year: Number(nt.allotted) || 0, paid: nt.paid, sort: (types.data?.length ?? 0) + 1 });
            if (!r.error) setNt({ code: "", name: "", allotted: "0", paid: true });
            return r;
          })}>Add leave type</Button>
        </div>
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="text-section-title font-semibold">How each person punches</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {(people.data ?? []).map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{p.full_name}</span>
              <Select value={data.data?.modes.get(p.id) ?? "office_geofence"} onValueChange={(v) => run.mutate(() => supabase.rpc("set_attendance_mode", { _user: p.id, _mode: v }))}>
                <SelectTrigger className="h-8 w-48" aria-label={`${p.full_name} attendance mode`}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(MODE_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </section>
            {/* 3-Photo Anti-Proxy Enrollment Section */}
      <section className="space-y-4 rounded-xl border bg-card p-4">
        <div>
          <h2 className="text-section-title font-semibold">Staff Face Registration (Anti-Proxy)</h2>
          <p className="text-label text-muted-foreground">Upload 3 master reference photos per staff member to prevent proxy attendance.</p>
        </div>
        <FaceEnrollmentAdmin people={people.data ?? []} />

      </section>

    </div>
  );
}
function FaceEnrollmentAdmin({ people }: { people: { id: string; full_name?: string | null; email?: string | null }[] }) {
  const [selectedUser, setSelectedUser] = useState(people[0]?.id ?? "");
  const qc = useQueryClient();

  const refs = useQuery({
    queryKey: ["face-references", selectedUser],
    enabled: Boolean(selectedUser),
    queryFn: async () => {
      const { data } = await supabase
        .from("profile_face_references")
        .select("id, slot_number, photo_path")
        .eq("user_id", selectedUser)
        .order("slot_number");
      return data ?? [];
    },
  });

  const uploadPhoto = async (slot: number, file: File) => {
    if (!selectedUser) return;
    const path = `${selectedUser}/slot-${slot}-${Date.now()}.jpg`;
    const up = await supabase.storage.from("attendance-references").upload(path, file, { contentType: file.type, upsert: true });
    if (up.error) { toast.error(up.error.message); return; }

    const { error } = await supabase.from("profile_face_references").upsert({
      user_id: selectedUser,
      slot_number: slot,
      photo_path: path,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,slot_number" });

    if (error) toast.error(error.message);
    else {
      toast.success(`Photo ${slot} updated`);
      void qc.invalidateQueries({ queryKey: ["face-references", selectedUser] });
    }
  };

  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <Label>Select Staff Member</Label>
        <Select value={selectedUser} onValueChange={setSelectedUser}>
          <SelectTrigger><SelectValue placeholder="Select staff..." /></SelectTrigger>
          <SelectContent>
            {people.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.full_name ?? p.email ?? p.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((slot) => {
          const existing = refs.data?.find((r) => r.slot_number === slot);
          return (
            <div key={slot} className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-4 text-center">
              <span className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Photo {slot} {slot === 1 ? "(Front)" : slot === 2 ? "(Slight angle)" : "(Smiling/Glasses)"}
              </span>
              <p className="mb-3 text-xs text-muted-foreground">
                {existing ? "✓ Photo registered" : "Empty"}
              </p>
              <label className="cursor-pointer rounded-md bg-secondary px-3 py-1.5 text-xs font-medium hover:bg-secondary/80">
                {existing ? "Replace" : "Upload"}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadPhoto(slot, f);
                }} />
              </label>
            </div>
          );
        })}
      </div>
    </div>
  );
}


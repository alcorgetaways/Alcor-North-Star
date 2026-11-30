/** Leave & Attendance UI rules (pure, unit-tested). The database enforces balances, windows and approvals. */

export type LeaveUnit = "full" | "h1" | "h2" | "q1" | "q2" | "q3" | "q4";
export const UNIT_LABEL: Record<LeaveUnit, string> = {
  full: "Full day", h1: "First half", h2: "Second half", q1: "1st quarter", q2: "2nd quarter", q3: "3rd quarter", q4: "4th quarter",
};
export const UNIT_AMOUNT: Record<LeaveUnit, number> = { full: 1, h1: 0.5, h2: 0.5, q1: 0.25, q2: 0.25, q3: 0.25, q4: 0.25 };
export function unitsFor(t: { allow_half: boolean; allow_quarter: boolean }): LeaveUnit[] {
  return ["full", ...(t.allow_half ? (["h1", "h2"] as LeaveUnit[]) : []), ...(t.allow_quarter ? (["q1", "q2", "q3", "q4"] as LeaveUnit[]) : [])];
}

export type LeaveDayDraft = { day: string; unit: LeaveUnit; off: boolean };
/** One row per date in the range; weekly offs / holidays are flagged (not counted unless the type includes them). */
export function buildDays(from: string, to: string, isOff: (day: string) => boolean): LeaveDayDraft[] {
  if (!from || !to || to < from) return [];
  const out: LeaveDayDraft[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < 60) {
    const day = d.toISOString().slice(0, 10);
    out.push({ day, unit: "full", off: isOff(day) });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
export function countedDays(days: LeaveDayDraft[], type: { include_week_offs: boolean; include_holidays: boolean }) {
  // UI preview only treats "off" as week-off/holiday together; server decides precisely.
  return days.reduce((s, d) => s + (d.off && !(type.include_week_offs && type.include_holidays) ? 0 : UNIT_AMOUNT[d.unit]), 0);
}

export function isOffDay(day: string, weekOffs: number[], holidays: Set<string>) {
  return holidays.has(day) || weekOffs.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
}

export const LEAVE_STATUS: Record<string, string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", partial: "Partly approved", cancelled: "Withdrawn" };
export const DAY_STATUS: Record<string, string> = {
  present: "Present", regularized: "Regularized", leave: "Leave", half_leave: "Half day leave", holiday: "Holiday", week_off: "Week off", absent: "Absent", upcoming: "—",
};
export const MODE_LABEL: Record<string, string> = { office_geofence: "Office (geofence)", remote_allowed: "Remote allowed", field: "Field (no fence)" };

export type SummaryRow = { user_id: string; full_name: string; day: string; first_in: string | null; last_out: string | null; worked_minutes: number | null; late: boolean; verified: boolean; regularized: boolean; leave_amount: number; status: string };
export type PersonTotals = { user_id: string; full_name: string; present: number; verified: number; regularized: number; late: number; leave: number; absent: number; minutes: number };
/** Per-person totals for the report (AB: Days · Verified · Regularized · Hours, plus late and leave). */
export function totals(rows: SummaryRow[]): PersonTotals[] {
  const m = new Map<string, PersonTotals>();
  for (const r of rows) {
    const t = m.get(r.user_id) ?? { user_id: r.user_id, full_name: r.full_name, present: 0, verified: 0, regularized: 0, late: 0, leave: 0, absent: 0, minutes: 0 };
    if (r.first_in) t.present += 1;
    if (r.first_in && r.verified) t.verified += 1;
    if (r.regularized) t.regularized += 1;
    if (r.late) t.late += 1;
    t.leave += Number(r.leave_amount) || 0;
    if (r.status === "absent") t.absent += 1;
    t.minutes += r.worked_minutes ?? 0;
    m.set(r.user_id, t);
  }
  return [...m.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
}
export const hours = (mins: number) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}
export const istTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");

/** Location sanity before calling the punch RPC. */
export function geoError(pos: { lat: number | null; lng: number | null; accuracy: number | null } | null, mode: string): string | null {
  if (mode === "field") return null;
  if (!pos || pos.lat === null || pos.lng === null) return "Turn on location to punch.";
  if (pos.accuracy !== null && pos.accuracy > 1000) return "Location is too rough — move near a window and retry.";
  return null;
}

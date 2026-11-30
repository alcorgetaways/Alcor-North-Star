import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedPill } from "@/components/SegmentedPill";
import { PunchCard } from "@/components/leave-attendance/Punch";
import { Approvals, MyLeave, Regularize } from "@/components/leave-attendance/Leave";
import { AttendanceReport, LeaveSettings } from "@/components/leave-attendance/Reports";

const VIEWS = ["today", "leave", "regularize", "approvals", "report", "settings"] as const;
type View = (typeof VIEWS)[number];
const LABEL: Record<View, string> = { today: "Today", leave: "My leave", regularize: "Regularize", approvals: "Approvals", report: "Report", settings: "Settings" };

export const Route = createFileRoute("/_authenticated/attendance")({
  head: () => ({ meta: [{ title: "Leave & Attendance — Alcor North Star" }, { name: "description", content: "Punch in/out, apply for leave, approvals and attendance reports." }] }),
  validateSearch: (search: Record<string, unknown>): { view?: View } => (VIEWS.includes(search["view"] as View) ? { view: search["view"] as View } : {}),
  component: AttendancePage,
});

function AttendancePage() {
  const { isManager, roles } = useAuth();
  const admin = isManager || roles.includes("hr");
  const { view = "today" } = Route.useSearch();
  const navigate = useNavigate({ from: "/attendance" });
  const views = VIEWS.filter((v) => v !== "settings" || admin);
  return (
    <div className="space-y-5">
      <PageHeader title="Leave & Attendance" description="Log in and out with a selfie, apply for leave and see your month."
        tabs={<SegmentedPill ariaLabel="Leave and attendance sections" value={view} onChange={(v) => void navigate({ search: { view: v as View } })} items={views.map((v) => ({ value: v, label: LABEL[v] }))} />} />
      {view === "today" ? <PunchCard /> : null}
      {view === "leave" ? <MyLeave /> : null}
      {view === "regularize" ? <Regularize /> : null}
      {view === "approvals" ? <Approvals /> : null}
      {view === "report" ? <AttendanceReport /> : null}
      {view === "settings" && admin ? <LeaveSettings /> : null}
    </div>
  );
}

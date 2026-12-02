import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  RefreshCw,
  Receipt,
  LayoutDashboard,
  BookOpen,
  Building2,
  ListChecks,
  Gauge,
  LineChart,
  ClipboardList,
  Rocket,
  Users,
  Compass,
  Bell,
  CalendarCheck,
  ListTodo,
  MessageCircleQuestion,
  LogOut,
  Menu,
  Search,
  Share2,
  Rocket as LaunchIcon,
  X, BedDouble, BarChart3, Home, Layers, Lock, Inbox, ShieldCheck, IndianRupee, UserRound, Wallet, Settings } from "lucide-react";
import { FOUNDER_SECTIONS, activeFounderPlace, isFounderRoles, itemKey } from "@/lib/founder-nav";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { linkTarget } from "@/lib/links";
import { isAssignedOnboardingTaskOwnedBySomeoneElse, isMovedBdFinanceOnboardingTask, isRemovedGmbOnboardingTask, isRetiredAm09Task } from "@/lib/removed-onboarding-tasks";
import { useAuth } from "@/hooks/useAuth";
import { NorthStarMark } from "@/components/NorthStarMark";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { APP_NAME, APP_TAGLINE, ROLE_LABELS, type AppRole } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { canAccess, isStaffRoles } from "@/lib/access";
import { accessQuery } from "@/lib/access-data";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function ClientAccountMenu({ name, email, onSignOut }: { name: string | null; email: string | null; onSignOut: () => void }) {
  const navigate = useNavigate();
  const [sendingReset, setSendingReset] = useState(false);

  async function sendPasswordReset() {
    if (!email) {
      toast.error("No email address is associated with this account.");
      return;
    }
    setSendingReset(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSendingReset(false);
    if (error) toast.error(error.message);
    else toast.success("Password reset link sent to your email.");
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Account and security" className="rounded-full border-white/85 bg-card text-primary backdrop-blur-md hover:bg-accent">
          <UserRound className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="truncate">{name || "Your account"}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate({ to: "/my-account" })}>
          <Wallet className="mr-2 h-4 w-4" /> Account
        </DropdownMenuItem>
        <DropdownMenuItem disabled={sendingReset} onSelect={() => void sendPasswordReset()}>
          <Lock className="mr-2 h-4 w-4" /> {sendingReset ? "Sending reset link…" : "Reset password"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut} className="text-destructive focus:text-destructive">
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StaffAccountMenu({ name, email, roles, onSignOut }: {
  name: string | null;
  email: string | null;
  roles: AppRole[];
  onSignOut: () => void;
}) {
  const [sendingReset, setSendingReset] = useState(false);

  async function sendPasswordReset() {
    if (!email) {
      toast.error("No email address is associated with this account.");
      return;
    }
    setSendingReset(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSendingReset(false);
    if (error) toast.error(error.message);
    else toast.success("Password reset link sent to your email.");
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Account and security" className="rounded-full border-white/85 bg-card text-primary backdrop-blur-md hover:bg-accent">
          <UserRound className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="truncate">{name || "Your account"}</DropdownMenuLabel>
        <p className="px-2 pb-2 text-xs text-muted-foreground">{roles.map((role) => ROLE_LABELS[role]).join(" · ") || "Team member"}</p>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={sendingReset} onSelect={() => void sendPasswordReset()}>
          <Lock className="mr-2 h-4 w-4" /> {sendingReset ? "Sending reset link…" : "Reset password"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut} className="text-destructive focus:text-destructive">
          <LogOut className="mr-2 h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useOverdueCount(userId: string | undefined) {
  return useQuery({
    queryKey: ["my-tasks-overdue", userId],
    enabled: !!userId,
    queryFn: async () => {
      const today = new Date();
      const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      const { data, error } = await supabase
        .from("client_tasks")
        .select("id, module_code, code, name, phase, assignee_id, client_launches!inner(status)")
        .or(`assignee_id.eq.${userId},backup_id.eq.${userId}`)
        .in("client_launches.status", ["active", "live", "offboarding"])
        .lt("due_date", iso)
        .in("status", ["not_started", "in_progress", "waiting_client", "blocked"]);
      // Delegated (manual) tasks assigned to me that are past due also count.
      const manual = await supabase.from("manual_tasks").select("id", { count: "exact", head: true })
        .eq("assignee_id", userId!).lt("due_date", iso).in("status", ["not_started", "in_progress", "waiting"]);
      const manualCount = manual.error ? 0 : manual.count ?? 0;
      if (error) return manualCount;
      return (data ?? []).filter((task) => !isRetiredAm09Task(task) && !isRemovedGmbOnboardingTask(task) && !isMovedBdFinanceOnboardingTask(task) && !isAssignedOnboardingTaskOwnedBySomeoneElse(task, userId)).length + manualCount;
    },
  });
}

function NotificationsBell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  const { data: items = [] } = useQuery({
    queryKey: ["notifications-bell"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, title, body, link, read_at, created_at")
        .order("created_at", { ascending: false })
        .limit(15);
      if (error) throw error;
      return data;
    },
  });
  const unread = items.filter((n) => !n.read_at).length;

  async function openItem(n: { id: string; link: string | null; read_at: string | null }) {
    setOpen(false);
    if (!n.read_at) {
      await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
      qc.invalidateQueries({ queryKey: ["notifications-bell"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    }
    if (n.link) navigate(linkTarget(n.link) as never);
  }

  async function markAll() {
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["notifications-bell"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-label="Notifications"
        aria-expanded={open}
        aria-controls={open ? "notifications-panel" : undefined}
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg border border-border/70 bg-card p-2 text-foreground/80 transition-colors hover:bg-muted"
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 rounded-full bg-destructive px-1.5 text-label font-semibold leading-4 text-destructive-foreground">
            {unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div id="notifications-panel" className="absolute right-0 z-50 mt-2 w-80 card-surface overflow-hidden shadow-lg">
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-2.5">
            <p className="text-card-title font-medium">Notifications</p>
            {unread > 0 ? (
              <button className="text-label text-muted-foreground hover:text-foreground" onClick={markAll}>Mark all read</button>
            ) : null}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-small text-muted-foreground">You're all caught up.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => openItem(n)}
                  className={cn(
                    "block w-full border-b border-border/50 px-4 py-3 text-left text-small last:border-0 hover:bg-muted/40",
                    !n.read_at && "bg-gold/5",
                  )}
                >
                  <p className={cn("font-medium", !n.read_at && "text-foreground")}>{n.title}</p>
                  {n.body ? <p className="mt-0.5 text-label text-muted-foreground">{n.body}</p> : null}
                  <p className="mt-1 text-label text-muted-foreground">
                    {new Date(n.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Top-bar client search (staff only): matches hotel names, jumps to the client page. */
function GlobalSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data: results = [] } = useQuery({
    queryKey: ["global-search", q],
    enabled: q.trim().length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("id, hotel_name, client_code, city")
        .ilike("hotel_name", `%${q.trim()}%`)
        .order("hotel_name")
        .limit(6);
      if (error) return [];
      return data;
    },
  });

  return (
    <div className="relative min-w-0 w-24 sm:w-64">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) {
            setOpen(false);
            setQ("");
            navigate({ to: "/clients/$clientId", params: { clientId: results[0].id } });
          }
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Search hotels…"
        aria-label="Search hotels"
        className="h-9 w-full rounded-md border border-input bg-card pl-8 pr-3 text-small outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
      />
      {open && q.trim().length >= 2 ? (
        <>
          <button className="fixed inset-0 z-40 cursor-default" aria-label="Close search" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 z-50 mt-1 card-surface overflow-hidden shadow-lg">
            {results.length === 0 ? (
              <p className="px-4 py-3 text-small text-muted-foreground">No hotels match.</p>
            ) : (
              results.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setOpen(false);
                    setQ("");
                    navigate({ to: "/clients/$clientId", params: { clientId: c.id } });
                  }}
                  className="block w-full px-4 py-2.5 text-left text-small hover:bg-muted/40"
                >
                  <span className="font-medium">{c.hotel_name}</span>
                  <span className="ml-2 text-label text-muted-foreground">
                    {[c.client_code, c.city].filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; badge?: number; search?: Record<string, string> };
type NavGroup = { label: string; items: NavItem[] };

const FOUNDER_ICONS: Record<string, typeof LayoutDashboard> = {
  command: LayoutDashboard,
  hotels: Building2,
  "hotel-performance": BarChart3,
  revenue: IndianRupee,
  "team-performance": Gauge,
  tasks: ListTodo,
  people: Users,
  settings: Settings,
};

const FORM_PIPELINES: Array<{ code: string; label: string }> = [
  { code: "business_development", label: "Business Development KPIs" },
  { code: "influencer", label: "Influencer KPIs" },
  { code: "whatsapp", label: "WhatsApp KPIs" },
  { code: "email_marketing", label: "Travel Agent Connect KPIs" },
  { code: "corporate_comms", label: "Corporate Comms KPIs" },
  { code: "reservations_desk", label: "Reservations Desk KPIs" },
  { code: "website_seo", label: "Website SEO KPIs" },
  { code: "marketing_funnel", label: "Marketing Funnel KPIs" },
];

type MyPipeline = { code: string; name: string; active: boolean; pending: boolean };

/** Owner-only sidebar section: the nine client-facing pipelines. */
function OwnerPipelinesNav({ onNavigate }: { onNavigate: () => void }) {
  const qc = useQueryClient();
  const { data: pipes = [] } = useQuery({
    queryKey: ["my-pipeline-status"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_pipeline_status");
      if (error) throw error;
      return data as unknown as MyPipeline[];
    },
  });
  const request = useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await supabase.rpc("request_pipeline_activation", { _pipeline_code: code });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["my-pipeline-status"] });
      if (result === "ok") {
        toast.success("Your request has been sent to our marketing team. We'll contact you shortly.");
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!pipes.length) return null;
  return (
    <div className="space-y-0.5">
      <p className="px-3 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-sidebar-primary">Pipelines</p>
      {pipes.map((p) =>
        p.active ? (
          <Link
            key={p.code}
            to="/my-growth"
            onClick={onNavigate}
            className="flex min-h-10 items-center gap-3 rounded-[10px] px-3 py-2 text-small text-sidebar-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
          >
            <BarChart3 className="h-5 w-5" strokeWidth={1.75} />
            {p.name}
          </Link>
        ) : (
          <button
            key={p.code}
            type="button"
            disabled={p.pending || request.isPending}
            onClick={() => request.mutate(p.code)}
            className="flex min-h-10 w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-small text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/60 disabled:opacity-60"
          >
            <Lock className="h-5 w-5" strokeWidth={1.75} />
            {p.name}
            <span className="ml-auto text-label">{p.pending ? "Requested" : "Unlock"}</span>
          </button>
        ),
      )}
    </div>
  );
}

/** Derive breadcrumb labels for the slim top bar from the current path. */
function topBarCrumbs(pathname: string, groups: NavGroup[]): string[] {
  const flat = groups.flatMap((g) => g.items);
  const segments = pathname.split("/").filter(Boolean);
  const first = `/${segments[0] ?? ""}`;
  const match = flat.find((i) => i.to === first);
  const crumbs = [match?.label ?? titleCase(segments[0] ?? "")];
  if (segments.length > 1) crumbs.push(segments[1] === "new" ? "New" : "Details");
  return crumbs.filter(Boolean);
}

function titleCase(s: string) {
  return s.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function AppShell({ children }: { children: ReactNode }) {
  const { profile, roles, isStaff, user } = useAuth();
  const { data: overdueCount } = useOverdueCount(isStaff ? user?.id : undefined);
  const { data: access } = useQuery({ ...accessQuery(user?.id ?? ""), enabled: !!user?.id });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const myRoles = access?.roles ?? roles;
  const staffView = isStaffRoles(myRoles);
  const clientView = myRoles.includes("client") && !staffView;
  const clientHomeView = clientView && pathname === "/home";
  const staffDashboardView = staffView && pathname === "/dashboard";
  // Founders (admin / management) get the 8-heading sidebar with section tabs; everyone else keeps the classic one.
  const founderView = staffView && isFounderRoles(myRoles);
  const founderSections = FOUNDER_SECTIONS.map((sec) => ({
    ...sec,
    items: sec.items.filter((i) => canAccess(i.to, i.search, myRoles, access?.managedCodes ?? [])),
  })).filter((sec) => sec.items.length > 0);
  const founderPlace = founderView ? activeFounderPlace(pathname, search ?? {}) : undefined;
  const activeSection = founderPlace ? founderSections.find((sec) => sec.key === founderPlace.section.key) : undefined;

  const groups: Array<NavGroup & { ownerOnly?: boolean }> = [
    {
      label: "Workspace",
      items: [
        { to: "/home", label: "Home", icon: Home },
        { to: "/my-launch", label: "My Launch", icon: LaunchIcon },
        { to: "/my-growth", label: "MY GROWTH", icon: BarChart3 },
        { to: "/my-account", label: "Account", icon: Wallet },
      ],
      ownerOnly: true,
    },
    {
      label: "Workspace",
      items: [
        { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        { to: "/clients", label: "Clients", icon: Building2 },
        { to: "/launch-overview", label: "Launches", icon: CalendarCheck },
        { to: "/my-tasks", label: "My Tasks", icon: ListTodo, badge: overdueCount ?? 0 },
        { to: "/tasks", label: "Tasks", icon: ClipboardList },
        { to: "/attendance", label: "Leave & Attendance", icon: CalendarCheck },
        { to: "/onboarding", label: "BD Onboarding", icon: Rocket },
        { to: "/actions", label: "Action Tracker", icon: ClipboardList },
        { to: "/questions", label: "Client Questions", icon: MessageCircleQuestion },
        { to: "/onboarding-sop", label: "Onboarding SOP", icon: BookOpen },
      ],
    },
    {
      label: "Pipelines",
      items: [
        { to: "/weekly", label: "Performance Marketing", icon: LineChart },
        { to: "/gbp", label: "GBP Performance", icon: BarChart3, search: { tab: "performance" } },
        { to: "/social", label: "Social Performance", icon: BarChart3, search: { tab: "performance" } },
        { to: "/social", label: "Social Media KPIs", icon: Share2, search: { tab: "entry" } },
        { to: "/ota", label: "OTA Management KPIs", icon: BedDouble },
        ...FORM_PIPELINES.map((p) => ({
          to: "/pipeline-kpis",
          label: p.label,
          icon: BarChart3,
          search: { code: p.code },
        })),
        { to: "/reports", label: "Monthly KPIs", icon: Gauge },
        { to: "/kpi-progress", label: "KPI back-entry", icon: ListChecks },
      ],
    },
    {
      label: "Revenue",
      items: [
        { to: "/finance", label: "Finance", icon: IndianRupee },
        { to: "/sales", label: "Sales & Bookings", icon: Receipt },
        { to: "/cash-flow", label: "Cash Flow", icon: Wallet },
        { to: "/reservation-desk", label: "Reservation Desk", icon: Users },
        { to: "/my-performance", label: "My Performance", icon: Gauge },
        { to: "/targets", label: "KPI Targets", icon: ListChecks },
      ],
    },
    {
      label: "People",
      items: [
        { to: "/team", label: "Team", icon: Users },
        { to: "/scorecard", label: "Team Scorecard", icon: Users },
        { to: "/hr", label: "HR", icon: UserRound },
        { to: "/access", label: "Access", icon: ShieldCheck },
      ],
    },
    {
      label: "Settings",
      items: [
        { to: "/activity-settings", label: "Activity & Holidays", icon: ListChecks },
        { to: "/data-sync", label: "Data sync", icon: RefreshCw },
        { to: "/plans", label: "Plans", icon: Layers },
        { to: "/kpis", label: "KPI Library", icon: ListChecks },
        { to: "/activation-requests", label: "Activation Requests", icon: Inbox },
        { to: "/review", label: "North Star Review", icon: Compass },
        { to: "/notifications", label: "Notifications", icon: Bell },
      ],
    },
  ];

  // Built from the same access map the route guard uses.
  const visibleGroupsForRole = groups
    .filter((g) => !(g.ownerOnly && staffView) && !(staffView && g.items.every((i) => ["/home", "/my-launch", "/my-growth", "/my-account"].includes(i.to))))
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => canAccess(i.to, i.search, myRoles, access?.managedCodes ?? [])),
    }))
    .filter((g) => g.items.length > 0);
  const financeOnlyView = myRoles.length === 1 && myRoles[0] === "finance";
  const visibleGroups = financeOnlyView
    ? [
        ...visibleGroupsForRole.filter((g) => g.label === "Revenue"),
        ...visibleGroupsForRole.filter((g) => g.label === "Workspace"),
        ...visibleGroupsForRole.filter((g) => !["Revenue", "Workspace"].includes(g.label)),
      ]
    : visibleGroupsForRole;

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const founderNav = (
    <nav aria-label="Founders" className="relative z-10 flex flex-1 flex-col gap-0.5 px-3 pt-4">
      {founderSections.map((sec) => {
        const Icon = FOUNDER_ICONS[sec.key] ?? LayoutDashboard;
        const active = activeSection?.key === sec.key;
        const first = sec.items[0]!;
        return (
          <Link
            key={sec.key}
            to={first.to}
            search={(first.search ?? {}) as never}
            title={sec.hint}
            onClick={() => setOpen(false)}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-[10px] px-3 py-2 text-small transition-colors",
              active ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
            )}
          >
            <Icon className={cn("h-[18px] w-[18px] shrink-0", active && "text-sidebar-primary")} strokeWidth={1.8} />
            {sec.label}
            {sec.key === "tasks" && overdueCount ? (
              <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-label font-semibold text-destructive-foreground">{overdueCount}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  const nav = founderView ? founderNav : (
    <nav className="relative z-10 flex flex-1 flex-col px-3">
      {visibleGroups.map((group) => (
        <div key={group.label} className="space-y-0.5">
          <p className="px-3 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-sidebar-primary">{group.label}</p>
          {group.items.map((item) => {
            const tabOf = (v: unknown) => (v === "entry" ? "entry" : "performance");
            const active =
              (pathname === item.to || pathname.startsWith(`${item.to}/`)) &&
              (!item.search ||
                (item.search["tab"]
                  ? pathname !== item.to
                    ? item.search["tab"] === "performance"
                    : tabOf(search?.["tab"]) === item.search["tab"]
                  : search?.["code"] === item.search["code"]));
            return (
              <Link
                key={`${item.to}-${item.search?.["code"] ?? item.search?.["tab"] ?? ""}`}
                to={item.to}
                search={item.search as never}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex min-h-10 items-center gap-3 rounded-[10px] px-3 py-2 text-small transition-colors",
                  active
                    ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                )}
              >
                <item.icon className={cn("h-[18px] w-[18px] shrink-0", active && "text-sidebar-primary")} strokeWidth={1.8} />
                {item.label}
                {item.badge ? (
                  <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-label font-semibold text-destructive-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
      {!staffView && !clientView ? <OwnerPipelinesNav onNavigate={() => setOpen(false)} /> : null}
    </nav>
  );

  const sidebarInner = (
    <div className="relative flex h-full flex-col overflow-hidden ns-sidebar text-sidebar-foreground">
      <div className={cn("border-b border-sidebar-border px-5 py-4", (clientView || staffView) && "relative z-10 flex min-h-[96px] items-center gap-3")}>
        {(clientView || staffView) ? (
          <>
            <NorthStarMark className="h-7 w-7 shrink-0 text-sidebar-primary" />
            <div className="min-w-0">
              <p className="ns-sidebar-title font-display text-xl leading-tight">{APP_NAME}</p>
              <p className="mt-1 text-[11px] font-bold uppercase leading-snug tracking-[0.18em] text-sidebar-primary">{APP_TAGLINE}</p>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2.5">
            <NorthStarMark className="h-6 w-6 text-sidebar-primary" />
            <div>
              <p className="font-display text-base leading-tight">{APP_NAME}</p>
              <p className="text-label text-sidebar-foreground/55">{APP_TAGLINE}</p>
            </div>
          </div>
        )}
      </div>
      <div className="sidebar-nav-scroll relative z-10 flex-1 overflow-y-auto overscroll-y-contain pb-4">{nav}</div>
      <div className="relative z-10 border-t border-sidebar-border p-4">
        <p className="font-display text-sm italic leading-snug text-sidebar-foreground/70">For hotels<br />that belong.</p>
      </div>
    </div>
  );

  const crumbs = topBarCrumbs(pathname, visibleGroups);

  return (
    <div className={cn("min-h-screen glow-ground", clientView ? "client-app" : staffView && "internal-app")}>
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">{sidebarInner}</aside>

      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            className="absolute inset-0 bg-foreground/40"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          />
          <div className="absolute inset-y-0 left-0 w-72">{sidebarInner}</div>
        </div>
      ) : null}

      <div className="lg:pl-64">
        {/* Slim top bar: breadcrumbs, global search, notifications. */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 ns-topbar border-b px-4 backdrop-blur-[18px] backdrop-saturate-[1.4] lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen((v) => !v)} aria-label="Open menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            <NorthStarMark className="h-5 w-5 text-gold" />
            <span className="font-display text-sm whitespace-nowrap">{APP_NAME}</span>
          </div>
          <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-small text-muted-foreground lg:flex">
            {crumbs.map((c, i) => (
              <span key={`${c}-${i}`} className="flex items-center gap-1.5">
                {i > 0 ? <span className="text-border">/</span> : null}
                <span className={i === crumbs.length - 1 ? "font-medium text-foreground" : undefined}>{c}</span>
              </span>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {staffView ? <GlobalSearch /> : null}
            <ThemeSwitcher />
            <NotificationsBell />
            {clientView ? <ClientAccountMenu name={profile?.full_name ?? null} email={profile?.email ?? null} onSignOut={signOut} /> : staffView ? <StaffAccountMenu name={profile?.full_name ?? null} email={profile?.email ?? null} roles={myRoles} onSignOut={signOut} /> : null}
          </div>
        </header>
        <main className={cn(
          "mx-auto min-w-0 w-full px-4 lg:px-8",
          clientHomeView ? "min-h-[calc(100vh-3.5rem)] max-w-none pb-6 pt-3 lg:pb-8 lg:pt-4" : staffDashboardView ? "max-w-7xl pb-6 pt-3 lg:pb-8 lg:pt-4" : "max-w-7xl py-6 lg:py-8",
        )}>
          {founderView && activeSection && activeSection.items.length > 1 ? (
            <div role="tablist" aria-label={activeSection.label} className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-border pb-px">
              {activeSection.items.map((item) => {
                const on = founderPlace?.item ? itemKey(founderPlace.item) === itemKey(item) : false;
                return (
                  <Link
                    key={itemKey(item)}
                    role="tab"
                    aria-selected={on}
                    to={item.to}
                    search={(item.search ?? {}) as never}
                    className={cn(
                      "shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-small transition-colors",
                      on ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}

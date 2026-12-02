/**
 * Founders' sidebar (admin / management only, owner decision 19 Nov 2026): 8 headings, each a
 * section whose pages show as tabs on top. Every existing page stays reachable; access still comes
 * only from src/lib/access.ts (canAccess filters each tab). Staff keep the classic sidebar.
 */

export type FounderItem = { to: string; label: string; search?: Record<string, string> };
export type FounderSection = { key: string; label: string; hint: string; items: FounderItem[]; prefixes?: string[] };

const OTHER_PIPELINE_KPI_PAGES: Array<{ code: string; label: string }> = [
  { code: "business_development", label: "Business Development" },
  { code: "corporate_comms", label: "Corporate Comms" },
  { code: "website_seo", label: "Website SEO" },
  { code: "marketing_funnel", label: "Marketing Funnel" },
];

export const FOUNDER_SECTIONS: FounderSection[] = [
  { key: "command", label: "Command Centre", hint: "Company pulse: hotels, MRR, team health, alerts", items: [{ to: "/dashboard", label: "Overview" }] },
  {
    key: "hotels", label: "Hotels", hint: "Every client, launch and onboarding",
    items: [
      { to: "/clients", label: "Clients" },
      { to: "/launch-overview", label: "Launches" },
      { to: "/onboarding", label: "BD Onboarding" },
      { to: "/activation-requests", label: "Activation requests" },
      { to: "/questions", label: "Client questions" },
    ],
    prefixes: ["/launches/"],
  },
  {
    key: "hotel-performance", label: "Hotel Performance", hint: "KPIs per pipeline and per hotel",
    items: [
      { to: "/weekly", label: "Performance Marketing" },
      { to: "/social", label: "Social Media", search: { tab: "performance" } },
      { to: "/ota", label: "OTA" },
      { to: "/gbp", label: "GMB SEO", search: { tab: "performance" } },
      { to: "/pipeline-kpis", label: "Influencer Marketing", search: { code: "influencer" } },
      { to: "/pipeline-kpis", label: "WhatsApp Marketing", search: { code: "whatsapp" } },
      { to: "/pipeline-kpis", label: "Travel Agent Connect", search: { code: "email_marketing" } },
      { to: "/reservation-desk", label: "Reservation Desk" },
      { to: "/sales", label: "Sales" },
    ],
  },
  {
    key: "revenue", label: "Revenue", hint: "Money in, bookings and the reservation desk",
    items: [
      { to: "/finance", label: "Finance" },
      { to: "/sales", label: "Sales & bookings" },
      { to: "/cash-flow", label: "Cash flow" },
      { to: "/reservation-desk", label: "Reservation desk" },
      { to: "/plans", label: "Plans" },
    ],
  },
  {
    key: "team-performance", label: "Team Performance", hint: "Who is delivering, by person and department",
    items: [
      { to: "/scorecard", label: "Team scorecard" },
      { to: "/tasks", label: "Task traffic light", search: { view: "dashboard" } },
      { to: "/attendance", label: "Attendance report", search: { view: "report" } },
    ],
  },
  {
    key: "tasks", label: "Tasks", hint: "Delegated work, KRAs and launch tasks",
    items: [
      { to: "/tasks", label: "Assigned tasks" },
      { to: "/tasks", label: "Recurring duties", search: { view: "recurring" } },
      { to: "/tasks", label: "Activity", search: { view: "activity" } },
      { to: "/my-tasks", label: "My launch tasks" },
      { to: "/actions", label: "Action tracker" },
      { to: "/onboarding-sop", label: "Onboarding SOP" },
    ],
  },
  {
    key: "people", label: "People & HR", hint: "Team, HR records, leave and access",
    items: [
      { to: "/team", label: "Team" },
      { to: "/hr", label: "HR" },
      { to: "/attendance", label: "Leave & attendance" },
      { to: "/attendance", label: "Approvals", search: { view: "approvals" } },
      { to: "/access", label: "Access" },
    ],
  },
  {
    key: "settings", label: "Settings", hint: "Holidays, weekly offs, data sync and KPI rules",
    items: [
      { to: "/activity-settings", label: "Holidays" },
      { to: "/tasks", label: "Weekly offs & reporting", search: { view: "settings" } },
      { to: "/attendance", label: "Leave & shift rules", search: { view: "settings" } },
      { to: "/data-sync", label: "Data sync" },
      { to: "/kpis", label: "KPI library" },
      ...OTHER_PIPELINE_KPI_PAGES.map((p) => ({ to: "/pipeline-kpis", label: p.label, search: { code: p.code } })),
      { to: "/pipeline-kpis", label: "Reservation Desk KPIs", search: { code: "reservations_desk" } },
      { to: "/reports", label: "Monthly KPIs" },
      { to: "/targets", label: "Targets" },
      { to: "/kpi-progress", label: "Back-entry" },
      { to: "/review", label: "North Star review" },
      { to: "/notifications", label: "Notifications" },
    ],
  },
];

/** Default value of a page's own tab param when the URL has none (so "/gbp" = GBP performance). */
const DEFAULTS: Record<string, Record<string, string>> = {
  "/gbp": { tab: "performance" },
  "/social": { tab: "performance" },
  "/tasks": { view: "list" },
  "/attendance": { view: "today" },
  "/pipeline-kpis": { code: "performance_marketing" },
};

function score(item: FounderItem, pathname: string, search: Record<string, unknown>): number {
  const exact = pathname === item.to;
  const nested = pathname.startsWith(`${item.to}/`);
  if (!exact && !nested) return -1;
  const want = { ...(DEFAULTS[item.to] ?? {}), ...(item.search ?? {}) };
  const keys = Object.keys(want);
  // Nested pages (e.g. /gbp/performance/$id) belong to the section's main tab.
  if (nested) return !item.search || JSON.stringify(item.search) === JSON.stringify(DEFAULTS[item.to]) ? 1 : -1;
  for (const k of keys) {
    const have = search[k] === undefined || search[k] === null || search[k] === "" ? DEFAULTS[item.to]?.[k] : String(search[k]);
    if (have !== want[k]) return -1;
  }
  return 2 + keys.length;
}

/** Which section and tab the current URL belongs to (best match wins). */
export function activeFounderPlace(pathname: string, search: Record<string, unknown> = {}): { section: FounderSection; item: FounderItem | undefined } | undefined {
  if (pathname === "/social" && search.tab === "entry") search = { ...search, tab: "performance" };
  let best: { section: FounderSection; item: FounderItem; s: number } | undefined;
  for (const section of FOUNDER_SECTIONS) {
    for (const item of section.items) {
      const s = score(item, pathname, search);
      if (s >= 0 && (!best || s > best.s)) best = { section, item, s };
    }
  }
  if (best) return { section: best.section, item: best.item };
  const byPrefix = FOUNDER_SECTIONS.find((sec) => sec.prefixes?.some((p) => pathname.startsWith(p)));
  return byPrefix ? { section: byPrefix, item: undefined } : undefined;
}

export const isFounderRoles = (roles: string[]) => roles.includes("admin") || roles.includes("management");

export const itemKey = (i: FounderItem) => `${i.to}?${new URLSearchParams(i.search ?? {}).toString()}`;

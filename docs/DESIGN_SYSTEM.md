# Design System — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Source of truth: `src/styles.css` (tokens), `src/components/*` (shared components), the in-app reference page **/styleguide** (`src/routes/_authenticated/styleguide.tsx`, admin + management only per `src/lib/access.ts`). Everything below was read from the code snapshot of 27–29 Oct 2026. Where code and intent differ, the difference is listed under "Unresolved".

---

## 1. Design direction

| Item | Value | Evidence |
|---|---|---|
| Product name | Alcor North Star | `APP_NAME` in `src/lib/constants.ts` |
| Tagline | "One Hotel. One System. One North Star." | `APP_TAGLINE` in `src/lib/constants.ts`; shown under the logo in the sidebar |
| Palette | Navy + white + gold, all colours as oklch tokens | header comment in `src/styles.css` |
| Brand mark | `NorthStarMark` (gold star) over a navy "starfield" sidebar header | `src/components/NorthStarMark.tsx`, `starfield` utility in `src/styles.css` |
| Brand attributes | Calm and premium (navy, single soft shadow); proof-first (one hero number per card, every "—" explains itself); honest (missing ≠ zero, "Not tracked yet", running month never counted) | `MetricCard`, `MissingValue`, `PeriodBar` |
| Supported devices | Responsive web app. Desktop first for staff; checked at 390 px wide for admin pages (design passes 1–3, `roadmap.md`) | `roadmap.md` |
| References | Owner asked for "proper analytical dashboards (Mobbin-referenced)" for GBP/Social (sheet Q67); refs named: Whop, Base44, Navattic, Semrush, StackAI | stage 3 sheet row 67 |

### Owner design principles (Approved — design passes 1–3, 26 Oct)
1. **One hero number per card.** A card shows one big number with at most a delta chip, a sparkline and a one-line footer (`MetricCard`).
2. **Labels of five words or fewer** on cards and ring captions (`ProgressRing` caption prop is documented "≤5 words").
3. **No grey placeholder cards.** Pages show real numbers, a reasoned "—", or an `EmptyState` — never an empty grey box (roadmap: "placeholder cards removed").
4. **Motion only for one-shot confirmations.** Count-up once per session, ring draws once, tick/shake on confirm. No looping or decorative animation; ledgers and exports stay motion-free (`src/styles.css` "Motion: one-shot micro-interactions only"; design pass 3 plan).
5. **Missing is never zero.** Blank input stays blank (`parseMetric`), missing values render "—" with a reason tooltip.
6. **Main KPIs first, then All KPIs** (sheet Q83 per CONTEXT; implemented in `MainKpis.tsx`, `SourcePerformance.tsx`, report page and PDF).

---

## 2. UI tokens

All values are copied from `src/styles.css`. Colours are oklch (L C H [/ alpha]).

### 2.1 Colour — light (`:root`, the theme in use)

| Token | Value | Usage |
|---|---|---|
| `--background` | oklch(0.984 0.004 250) | Page canvas |
| `--foreground` | oklch(0.24 0.048 258) | Primary text (navy) |
| `--card` / `--popover` | oklch(1 0 0) | Card and popover surfaces (white) |
| `--primary` | oklch(0.29 0.072 258) | Main actions, navy bars in charts |
| `--primary-foreground` | oklch(0.985 0.004 250) | Text on primary |
| `--secondary` | oklch(0.955 0.008 250) | Secondary buttons |
| `--muted` | oklch(0.957 0.007 250) | Muted fills, ring track, "Before Alcor" shading |
| `--muted-foreground` | oklch(0.53 0.03 255) | Labels, helper text |
| `--accent` | oklch(0.948 0.02 90) | Warm accent fill |
| `--accent-foreground` | oklch(0.32 0.06 70) | Text on accent |
| `--gold` | oklch(0.79 0.124 84) | Brand gold: hero numbers, ring arc, sparklines, active nav marker, target lines |
| `--gold-foreground` | oklch(0.24 0.048 258) | Text on gold |
| `--success` | oklch(0.62 0.132 155) | Good deltas, approved, ring ≥100% |
| `--warning` | oklch(0.8 0.145 82) | Pending / in progress / "Before Alcor" row tag |
| `--warning-foreground` | oklch(0.3 0.06 70) | Text on warning |
| `--destructive` | oklch(0.58 0.202 25) | Errors (always with text), overdue, bad deltas |
| `--border` / `--input` | oklch(0.912 0.01 252) | Borders and inputs |
| `--ring` | oklch(0.79 0.124 84) | Focus ring (gold) |
| `--chart-1…5` | navy 0.29 0.072 258 · gold 0.79 0.124 84 · blue 0.55 0.09 240 · green 0.62 0.132 155 · violet 0.68 0.11 300 | Chart series order |
| `--sidebar` | oklch(0.215 0.055 258) | Dark navy sidebar |
| `--sidebar-foreground` | oklch(0.93 0.012 250) | Sidebar text |
| `--sidebar-primary` | oklch(0.79 0.124 84) | Active item icon and inset marker (gold) |
| `--sidebar-accent` | oklch(0.28 0.06 258) | Active / hover item fill |
| `--sidebar-border` | oklch(1 0 0 / 10%) | Sidebar dividers |
| `--shadow-premium` | 0 1px 2px oklch(0.24 0.05 258 / 0.04), 0 8px 24px oklch(0.24 0.05 258 / 0.06) | The only shadow in the app (`card-surface`) |

### 2.2 Colour — dark (`.dark` class)
A full dark set exists (e.g. background oklch(0.19 0.05 258), card oklch(0.235 0.055 258), primary becomes gold oklch(0.79 0.124 84), chart-1 gold). **No code toggles the `.dark` class** (no theme switch found), and the 1 Oct HSM-lessons plan states North Star has no dark mode default. Treat dark tokens as reserved. **Unresolved:** whether dark mode should ever ship.

### 2.3 Typography

| Token / class | Size / line height | Weight | Usage |
|---|---|---|---|
| Body font | "Plus Jakarta Sans" 400/500/600/700, fallback ui-sans-serif, system-ui | — | All UI text (`body` in `styles.css`) |
| `font-display` | "Fraunces" (opsz 9–144, 400/500/600), fallback ui-serif, Georgia | — | Page titles, hero numbers, app name |
| `text-page-title` | 1.75rem / 2.125rem (28/34) | semibold, Fraunces | `PageHeader` h1 |
| `text-section-title` | 1rem / 1.5rem (16/24) | semibold | Section h2 |
| `text-card-title` | 0.875rem / 1.25rem (14/20) | medium | Card headings |
| `text-body` | 0.875rem / 1.25rem (14/20) | regular | Body copy |
| `text-small` | 0.8125rem / 1.125rem (13/18) | regular | Tables, nav items, helper copy |
| `text-label` | 0.75rem / 1rem (12/16) | medium | Labels, badges |
| `text-label-muted` (utility) | 12/16 | 500, muted colour | Card labels, sentence case |
| `text-kpi` | 1.75rem / 2rem (28/32) | semibold, tabular-nums | KPI numbers |
| Hero number | `font-display text-5xl` | semibold | `MetricCard hero` only |

Fonts load from Google Fonts in `src/routes/__root.tsx`; the CSP in `src/server.ts` allows fonts.googleapis.com / fonts.gstatic.com. h1–h3 use letter-spacing −0.02em. Rule (AGENTS.md): use explicit font-size classes beside text colours. Numbers use `tabular-nums`.

### 2.4 Spacing, radius, shadow

| Token | Value | Usage |
|---|---|---|
| Spacing | Tailwind 4 default scale (0.25rem steps); pages use `space-y-6`/`space-y-8`, cards `p-5`, grids `gap-4` | Route files |
| `--radius` | 0.75rem (12px) | Base radius |
| `radius-sm / md / lg / xl / 2xl / 3xl` | radius −4px / −2px / = / +4 / +8 / +12 | shadcn components |
| `card-surface` utility | 12px radius, 1px border, card background, `--shadow-premium` | Every card |
| Pills / badges | `rounded-full` | `StatusBadge`, `SegmentedPill`, delta chips |

### 2.5 Motion tokens

| Token | Value |
|---|---|
| `--motion-fast` | 180ms (colour changes, button state) |
| `--motion-base` | 320ms (pill slide, pop, shake) |
| `--ease-spring` | cubic-bezier(0.34, 1.56, 0.64, 1) |
| `--ease-out-soft` | cubic-bezier(0.22, 1, 0.36, 1) |
| `motion-ring` | ring-draw 900ms ease-out-soft, once |
| `motion-pop` | pop-in 320ms spring (success tick) |
| `motion-shake` | shake-x 320ms (error on confirm) |
| MetricCard count-up | 700ms cubic ease-out, **first mount per browser session only** (sessionStorage key `ns-metric-seen`) |

**Reduced-motion rule:** `@media (prefers-reduced-motion: reduce)` sets every animation/transition to 0.01ms with one iteration; `useReducedMotion()` (`src/hooks/use-reduced-motion.ts`) also disables the count-up in JS. Tested in `src/components/design-system.test.tsx`.

---

## 3. Layout rules

### 3.1 App shell (`src/components/AppShell.tsx`)
- **Sidebar:** fixed, 256 px (`w-64`) from the `lg` breakpoint (1024 px). Navy `bg-sidebar` with starfield header (logo, app name in Fraunces, tagline), grouped navigation, and a footer with the user's name, role chips and Sign out.
- **Sidebar groups** (items shown only when `canAccess()` from `src/lib/access.ts` allows them — the same map the route guard uses):

| Group | Items |
|---|---|
| Workspace (owners only) | Home, My Launch, MY GROWTH, plus a "Pipelines" list (active pipelines link to MY GROWTH; inactive show a lock and "Unlock" → activation request) |
| Workspace (staff) | Dashboard, Clients, Launches, My Tasks (overdue badge), BD Onboarding, Action Tracker, Client Questions, Onboarding SOP |
| Pipelines | Weekly Performance, GBP Performance / entry, Social Performance / entry, OTA, 8 form pipelines (`/pipeline-kpis?code=`), Monthly KPIs, KPI back-entry |
| Revenue | Finance, Sales & Bookings, Reservation Desk, My Performance, KPI Targets |
| People | Team, Team Scorecard, HR, Access |
| Settings | Activity & Holidays, Data sync, Plans, KPI Library, Activation Requests, North Star Review, Notifications |

- Active item: `bg-sidebar-accent` plus a 2px gold inset bar on the left; icon turns gold.
- **Top bar:** sticky, 56 px (`h-14`), translucent background with blur. Desktop shows breadcrumbs derived from the path; staff get the global hotel search (min. 2 characters, 6 results, Enter jumps to the first); everyone gets the notifications bell (15 latest, unread count, "Mark all read").
- **Content:** `max-w-7xl` (1280 px), `px-4 py-6` on mobile, `lg:px-8 lg:py-8`.
- **BD banner:** BD managers see a gold banner "Until 30 Nov update both North Star and the BD tracker…" until 30 Nov 2026 (`src/lib/tracker.ts`, tested).

### 3.2 Mobile (390 px) behaviour
- Below `lg` the sidebar becomes a hamburger drawer (288 px, `w-72`) over a 40% foreground scrim; the top bar shows the logo and app name instead of breadcrumbs; the hotel search shrinks to 96 px.
- Card grids collapse to 2 columns (`MetricGrid`, `KpiStrip`: `grid-cols-2 lg:grid-cols-4`); `MainKpiCards` go to 1 column (`sm:2`, `xl:4`).
- Wide tables scroll inside their card (`DataTable` uses `overflow-x-auto`). Pages with many columns switch to cards on phones: Reservation Desk team table (`sm:hidden` cards / `hidden sm:block` table); client and reports pages hide some tables below `sm`.
- `SegmentedPill` and `PropertyFilter` scroll or clamp to `100vw − 2rem`; no horizontal page scroll (verified for admin pages at 390 px in design passes 2–3).

---

## 4. Shared components — when to use each

All verified in `src/components/`. Use these before writing new UI (AGENTS.md: "UI uses shared primitives/format.ts").

| Component (file) | Use it for | Rules |
|---|---|---|
| `MetricCard`, `MetricGrid`, `Sparkline` (`MetricCard.tsx`) | Any single metric | One hero number; `hero` = Fraunces 5xl for the page's main number; `tone` default/gold/success/danger; `delta` chip with "vs …" text (`invert` for lower-is-better); optional 12-month gold sparkline; `missing` reason when value is null; give an `id` only if it should count up once |
| `KpiCard`, `KpiStrip` (`KpiCard.tsx`) | Older string-valued KPI tiles (styleguide, finance) | Value already formatted; ▲/▼ chip "vs last month". `StatCard` is deprecated — alias of KpiCard |
| `ProgressRing` (`ProgressRing.tsx`) | Value vs goal (launch progress, pipeline scores, goal pacing) | Sizes small 40 / medium 88 / large 160 px; gold arc, green at ≥100%; caption ≤5 words; null shows "—" with no arc; has `role="img"` + aria label |
| `ProgressRow` | Horizontal progress vs goal in lists | Use for people/goal lists (e.g. BD retainer goal) |
| `ConfirmButton` (`ConfirmButton.tsx`) | Approve / submit / mark done / sign gate | Spinner → green tick + done word ~1.2 s → `onDone`; error → shake + message under the button. A Supabase `{ error }` counts as failure (`runConfirm`) |
| `SegmentedPill` (`SegmentedPill.tsx`) | Tabs/toggles inside a page (sections, period, list/board) | Sliding white pill on muted track, optional counts, `to` for router navigation; needs `ariaLabel` |
| `HeaderTabs` (`PageHeader.tsx`) | Underline tabs in a `PageHeader` | Gold underline when active |
| `AlertStack` (`AlertStack.tsx`) | "Needs you now", notifications, overdue follow-ups | Newest first, max 3 by default, count badge, each item links to the place to act |
| `PageSkeleton`, `CardSkeleton`, `QueryError` (`Skeletons.tsx`) | Loading and failed-query states | See section 7 |
| `QueryErrorAlert` (exported from `ResDesk.tsx`) | Reservation Desk errors | Shows the real error message; generic retry text only when there is none (QA-36) |
| `EmptyState` (`EmptyState.tsx`) | Nothing to show yet | Icon, title, one-line description, optional action |
| `MissingValue` (`MissingValue.tsx`) | Any null number | "—" with dotted underline and tooltip from `MISSING_TEXT` |
| `PropertyFilter`, `usePropertySelection` (`PropertyFilter.tsx`) | Choosing hotels on GBP, Social and dashboard marketing blocks | Searchable multi-select; "All properties" default; "Include internal profiles" switch; state in URL search (`props`, `internal`); options only from already-visible rows |
| `PeriodBar`, `usePeriod` (`SourcePerformance.tsx`) | Period control on GBP/Social analytics | Month / Quarter / Year / Year-to-date; anchor select; compare to Previous period or Same period last year; always prints "Complete months only — <running month> is still running (India time) and is never counted" |
| `MainKpis`, `MainKpiCards`, `HotelMainKpis`, `AllKpis`, `PortfolioMainKpis` (`MainKpis.tsx`) | KPI Center display | "Main KPIs" cards first (RPC `main_kpi_values`), "All KPIs" list after (`all_kpi_values`); portfolio sums only additive metrics (`portfolio_main_kpi_values`) |
| `GbpFunnel` (internal to `SourcePerformance.tsx`) | GBP "From profile views to bookings" | Profile views → Interactions (with % of views) → breakdown Calls / Website clicks / Directions → Bookings "Not tracked yet" |
| `SourcePortfolio`, `SourceClientDashboard`, `MarketingPerformance`, `HowNumbersWork`, `PerformanceTabs`, `GbpClientSubTabs` | GBP/Social analytics screens | All maths lives in `src/lib/source-analytics.ts`, never in the component (AGENTS.md) |
| `StatusBadge`, `statusTone` (`StatusBadge.tsx`) | Any workflow status | One mapping for the app: green (active, approved, paid, live…), amber (pending, proposed, on hold, in progress…), red (overdue, failed, churned, blocked…), grey (draft, completed, closed…); unknown → grey |
| `StatusPill` | KPI attainment % with label | Logic in `src/lib/kpi.ts` |
| `GradeChip` | Reservation Desk / scorecard grades | A+…D, null = not graded |
| `PageHeader` (`PageHeader.tsx`) | Top of every page | Optional breadcrumb, Fraunces title, one-line muted description, actions right (one primary, rest outline/ghost), optional tabs |
| `RecordLayout` | Record pages (client page) | Breadcrumb, title, meta line, badges, actions, tabs |
| `HelpPanel` (`HelpPanel.tsx`) | Plain-English "How this works" at the top of a working screen | Title + bullet lines; navy tint |
| `DataTable` | Tabular lists | Toolbar slot, sticky header, skeleton rows while loading, empty message, pagination |
| `FormSection` | Forms | One column, labels above, 12px helper text, error text in destructive colour under the field |
| `ui/*` (shadcn "new-york", `components.json`) | Primitives: button, input, select, dialog, sheet, tooltip, popover, tabs, toggle-group, table, skeleton, etc. | Do not restyle per page; Lucide icons, stroke 1.75 |

---

## 5. Number formatting (`src/lib/format.ts` — the one format module)

| Helper | Output | Example |
|---|---|---|
| `inr(v)` | Full rupees, Indian grouping, no decimals | ₹6,55,975 |
| `inrShort(v)` | Short rupees: K / L (lakh) / Cr (crore), one decimal trimmed | ₹950, ₹12.5K, ₹6.6L, ₹1.2Cr |
| `int(v)` | Whole number, en-IN grouping | 1,23,456 |
| `pct(v, 0|1)` | Percentage with 0–1 decimals | 62% |
| `signedPct(v)` | Signed change with a real minus sign | +12.3% / −4% |

- Any null/NaN input returns "—". In UI, render it through `MissingValue` with a reason: `not_tracked` "Not tracked yet", `not_approved` "Not yet approved", `no_target` "No target set", `no_data` "No data for this period yet".
- Dates: `fmtDate` / `fmtDateTime` (`src/lib/launch.ts`), months via `monthLabel` (`src/lib/kpi.ts`). All "today" and month boundaries are India time (IST).

## 6. Chart rules (recharts 2.15)
1. **No animation:** `isAnimationActive={false}` on every series (done in `SourcePerformance.tsx`, `OwnerAdsChart.tsx`, `ota.tsx`, `pipeline-kpis.tsx`).
2. **Before Alcor shading:** months before the hotel's Alcor start are a muted `ReferenceArea` with a "Before Alcor" legend chip, plus a gold `ReferenceLine` "Alcor started <month>". Before-Alcor months are context only and never count toward targets or scores.
3. **Target:** dashed gold line (`stroke="var(--gold)" strokeDasharray="5 4"`, width 2).
4. **Values:** navy bars (`var(--primary)`), gold for the second series (e.g. Maps vs Search stacked bars).
5. **Missing months:** tooltip and tables say "Not tracked yet"; leading pre-tracking zeros from Localo are dropped, not plotted as 0; months not yet approved get a "Not yet approved" badge/legend.
6. Gridlines horizontal only, `var(--border)`; axis ticks 11px.

## 7. Screen states

| State | Pattern | Component |
|---|---|---|
| Loading (page) | Header line + 4 card blocks + one large block, `aria-busy` | `PageSkeleton` |
| Loading (card/table) | Card-shaped skeleton; table skeleton rows | `CardSkeleton`, `DataTable` |
| Empty | Icon + title + one line + optional action (e.g. "Your reports will appear here") | `EmptyState` |
| Error (query) | Red-tinted box: "Could not load <what>: <message>", `role="alert"` | `QueryError` / `QueryErrorAlert` |
| Error (action) | Shake + message under the button, or toast | `ConfirmButton`, sonner |
| Error (render/SSR) | Standalone "This page didn't load" page with Try again / Go home | `src/lib/error-page.ts`, `errorComponent` in `__root.tsx` |
| Unauthorized page | Guard redirects to the role's home with toast "You don't have access to that page"; users with no role land on `/no-access` | `_authenticated/route.tsx`, `routes/no-access.tsx` |
| Must change password | Redirect to `/change-password` (fails closed if the flag can't be read) | `_authenticated/route.tsx` |
| Not approved | Amber "Not yet approved" badge or footer; owners never see unapproved months; staff see them flagged | `SourcePerformance.tsx`, `GbpKpiSection.tsx`, `SocialKpiSection.tsx` |
| Missing value | "—" with reason tooltip | `MissingValue` |

## 8. Screen-by-screen layout

Journey names match the PRD feature areas (PRD written in parallel).

| Screen | Who | Layout (top to bottom) | PRD journey |
|---|---|---|---|
| **Dashboard** `/dashboard` | admin, management, BD, pipeline staff | PageHeader "Welcome back, <name>" (BD: "Onboard a hotel" button) → AlertStack "Needs you now" (approvals, client questions, open actions, targets missing, reports waiting) → period SegmentedPill Month/Quarter/Year → hero MetricCard "Portfolio North Star" (gold, 2/3 width) + "Active hotels" → Portfolio Main KPI totals → Marketing performance (GBP + Social) → BD: plan commission list + BD targets → management: "Launches & clients" metric grid with "More launch counts" → "Last month" card (bottom/top 3, at risk) → ads channel sections (Google/Meta, 52 weeks) → "This month's pipeline performance" list with StatusPill | Performance analytics, Monthly KPIs |
| **GBP / Social Performance** `/gbp`, `/social` (`?tab=performance` default, `?tab=entry`) | GBP/Social teams, BD (oversight), management | SegmentedPill Performance / KPI entry & review → PageHeader → PeriodBar with PropertyFilter → "Main KPIs" (GBP: funnel first) → not-approved note → Main KPI MetricCards (like-for-like delta, 12-month sparkline, "Compared: n of m profiles") → "All KPIs" cards → freshness panel → per-hotel All KPIs (collapsible) → one-property trend + keyword ranks → "How these numbers work" → sortable hotel table (top/bottom growth) | Performance analytics |
| **Client performance** `/gbp/performance/$id`, `/social/performance/$id` | same | Single-hotel dashboard: PeriodBar → funnel → metric cards → bar chart with Before-Alcor shading, start line and dashed gold target → Alcor impact (before vs since) → Search vs Maps stacked bars → monthly table with approval badges | Performance analytics |
| **Client page** `/clients/$id` | staff, finance | RecordLayout: breadcrumb, hotel name, type + city meta, client code, onboarding and payment badges; actions Edit / Merge duplicate / month + Hotel PDF → SegmentedPill tabs Overview · Pipelines · GBP (if active) · Commercials · Documents · Performance · Targets · History. Performance = HotelMainKpis (excluding GBP/Social) + GBP/Social client dashboards | Onboard client, Launch delivery |
| **Home** `/home` | hotel owner | No hotel linked → EmptyState "Let's connect your hotel". Otherwise PageHeader (hotel name) with Overview/Account pill → blocked tasks → 3-column row: large ProgressRing linking to My Launch ("Waiting on you: n"), "My Growth score" MetricCard, Notifications AlertStack → "My team at Alcor" (AM + pipeline heads) → properties → Monthly reports (or EmptyState) → Questions for Alcor; Account tab: invoices, My documents | Owner approvals, Reports |
| **My Launch** `/my-launch` | owner | PageHeader → large ProgressRing "Week x of y" → "Waiting on you (n)": each item with approve / request changes / submit input (ConfirmButton) → Gates grid with owner Approve when ready | Launch delivery, Owner approvals |
| **MY GROWTH** `/my-growth` | owner | PageHeader "MY GROWTH" + month select + Download PDF → first-report notice / "Serving notice" banner → hero "North Star score" MetricCard with band + row of pipeline ProgressRings → SegmentedPill Overview / Ads / Google profile / Social / OTA (only tabs with data) → Overview: hotel Main KPIs, combined owner report, "Needs attention"; Ads: weekly leads and cost per lead; GBP funnel "From Google search to your hotel" | Monthly KPIs (owner view) |
| **Monthly KPI Reports** `/reports` | staff | PageHeader with "Create last month's reports" (management) + month/status filters → summary chips → paginated DataTable → HelpPanel "How monthly KPI reports work" | Reports |
| **Report** `/reports/$id` | staff | PageHeader "<hotel> — <pipeline>" with Save / Submit / Approve (ConfirmButton, blocked while unsaved) and More menu (Refresh numbers) → Main KPIs → All KPIs → optional Account Manager review → KPI performance table (target, actual, source note, rings) → Highlights, Work completed, Challenges, Next month's focus, Management comments (FormSections) | Reports |
| **Action Tracker** `/actions` | staff | PageHeader → hero "Completed in <month>" + Open / High priority / Overdue / Completed / Dropped cards with share footers → List/Board pill (board columns by status) → filters → EmptyState when none → HelpPanel | Action tracker |
| **Sales & Bookings** `/sales` | finance, management, RD head | PageHeader → 4 MetricCards (FY booked revenue, bookings, average deal value, advance collected) → pill Sales dashboard / Bookings ledger → by property / by sales person tables, revenue vs goal chart; ledger with void (no hard delete) | Reservations desk / revenue |
| **Reservation Desk** `/reservation-desk` | RD head, management | PageHeader + period picker → AlertStack "Overdue follow-ups" → team table (cards on phones) → one-associate picker + goal editor → pacing card + daily log → monthly activity plans, follow-ups, property revenue basis, checkout billing, call handling | Reservations desk |
| **My Performance** `/my-performance` | RD associates | PageHeader → stats MetricCards, pacing, daily log form, follow-ups; errors via QueryErrorAlert | Reservations desk |

---

## 9. Accessibility
- Visible focus: gold ring (`--ring`), `focus-visible:outline-ring` on pills and links.
- Icon-only buttons carry `aria-label` (menu, notifications, search, info tips). `ProgressRing` is `role="img"` with an aria label; skeletons set `aria-busy`; errors use `role="alert"`; empty states `role="status"`.
- Colour is never the only signal: badges carry text, deltas carry arrows and "vs" text, errors carry messages.
- Reduced motion honoured (section 2.5). Verification: `design-system.test.tsx` (unit) plus manual 390 px checks. **Unresolved:** no automated contrast or keyboard audit has been recorded.

## 10. Unresolved / drift found while documenting
1. Dark tokens exist but no theme toggle; dark mode status not decided.
2. Charts in `dashboard.tsx`, `sales.tsx`, `ClientExtras.tsx` and `CplTrendChart.tsx` do not set `isAnimationActive={false}`, and the sales/client revenue goal line is dashed **navy** (`var(--primary)`, "4 3"), not the dashed gold target rule.
3. `/styleguide` page text says "Admin only" but the access map allows admin + management.
4. Some components still use raw sizes (`text-sm`, `text-xs`, `text-[1.75rem]`) instead of the named scale.
5. Owner screens were redesigned but never viewed with a real owner session (owner sign-in declined; only Manu may approve).

## Approval
Design owner: Manu (Mohnish Sapra). Source of truth: `src/styles.css` + `/styleguide`; no external design file is recorded (**Unresolved**).

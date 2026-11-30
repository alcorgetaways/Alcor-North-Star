# Implementation Plan — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Part A reconstructs how the live app was built, from `supabase/migrations/` (Lovable timestamped files from 14 Aug 2026), `drizzle/migrations/0000–0145`, `.lovable/plan/*.md`, `roadmap.md`, the STAGE 3 QUESTIONS sheet export and `findings-register.md`. Part B orders the remaining work with dependencies and acceptance checks. Items marked **Proposal** are suggestions awaiting Manu's approval; nothing in Part B is authorised by this document.

Naming note: "Q" in migration and suite names (e.g. `q68`, `q69`, `q70`) are build-prompt numbers. Sheet questions are written "sheet Q68" etc. They do not match after Q67.

---

## Part A — How North Star was built

| Phase | When | What was built | Evidence |
|---|---|---|---|
| **A1. Stage 1 core build** | 14–17 Aug 2026 | Roles table (`app_role`, `user_roles`, `has_role`, `is_manager`, `is_staff`), clients, profiles, pipelines, `client_pipelines`, `can_view_client` / `can_edit_client`, documents, room categories, onboarding checklist templates and items, client assets/social accounts, onboarding audit log, weekly ads KPI entries, client questions + replies, Social and GBP KPI entries, GBP monthly goals and reports. Plan: secure login without public signup, 8-step onboarding wizard, 7 pipelines, configurable KPI library, Draft → Submitted → Review → Approved, management dashboard, branded PDF; client portal "designed for but not built" | `supabase/migrations/202608*`, `.lovable/plan/alcor-north-star-internal-core-build-2026-08-14.md` |
| **A2. Hardening after the HSM audit** | 1–2 Oct 2026 | Profile self-update guard, client-file read rule, KPI compute + report submit guards, `pipeline_kpi_entries` with approval guard, `cron_secrets`; confirm-before-delete, `fetchAll` paging (no silent 1,000/5,000 caps), Forgot password + reset page, saved-logins friendly sign-in | `supabase/migrations/20261001*`, `20261002*`; plans `apply-hsm-audit-lessons…`, `saved-logins-dropdown…` |
| **A3. Per-pipeline access + security infra** | 16 Oct | `0000_per_pipeline_access`, `0001_security_infra` (rate limit, admin audit log), `0002_harden_grants_and_security_functions`, `0003` | drizzle 0000–0003 |
| **A4. Plans, commercials, roles and launches** | 23 Oct | Plan versions/services and custom plans (0004–0006); commercials visibility and launch master (0007); duplicate merge, close/relaunch (0008–0012); finance + HR roles (0013); locked launch commercials (0014); pipeline membership and activation requests (0015); **launch phases P0–P9** and template de-dup (0016–0017); forced password change (0018–0019); client import, previous-launch link (0020–0022); **`client_staff_assignments`** (0023); Access/Finance/HR views (0024); commission terms, contract decisions, upgrades (0025–0026); stage 3 finance, annual revision, demo flag; 3b void bookings/login emails; 3c min term/downgrade/property type; 3d client codes, hold, targets, goals, imports (0027–0030); Reservation Desk performance (0031–0032). Seeds: owner answers, BD tracker tabs, RD goals | drizzle 0004–0032, `supabase/seed/2026-10-23_*` |
| **A5. Stage 3 Q-series (sheet Q1–Q67)** | 26 Oct | Department scorecards Q31 (0033, 0036); monthly activity plans Q33 (0038–0047); who-pays, influencer programmes, Gate D evidence Q8/Q32/Q34 (0049–0057); blockers and escalations Q35–40 (0061–0067); launch rules Q43–48: Gate A, owner approvals, inputs, digests, gate integrity (0068–0075); plan-specific exit checklists Q48 (0077–0081); baselines, combined owner report, source review Q50–57 (0082–0091); owner report email + red-score alerts Q59/Q61, held (0092–0093). Each block had a temporary staged test runner created and retired by migration | drizzle 0033–0093; plans `q33…`, `stage-3-launch-rules-q43-48…`, `q48…`, `regression-checks-who-pays…`; sheet: 51 rows "Built ✓" |
| **A6. Real GBP operations + GBP/Social analytics** | 26 Oct | Before-Alcor ignored in source values (0094); GBP ops duties (0095–0096); Action Tracker fields (0097); GBP profile names, fetched review back months, dashboard status, staff/BD fetched reads, `source_monthly_agg` (0099–0103); GBP analytics audit and profile names (0104–0105). Anju's 21-step onboarding list, internal clients (Alcor + 2 Medicare), Mama's Rasoi as 2nd Spring Hill profile; Localo/Metricool data sync and 18-month backfill (sheet Q57, Q63–Q67); published 26 Oct (sheet Q66 "Built ✓ (LIVE)") | drizzle 0094–0105; plan `customise-north-star-to-real-gbp…`; roadmap "Done — Mama's Rasoi…", "dashboard speed" |
| **A7. QA audit** | 26–27 Oct | Security S1–S7 fixes (anon function grants, caller checks, admin demotion, notification spoofing) as `0106_security_q69`; calculations L1–L18 (`0110_qa_calc_integrity`); flows and forms QA-01…QA-39 (`0116`, `0122`, `0125`); design passes 1–3 (motion tokens, format module, shared components, `/styleguide`, owner and staff pages, 390 px); task digests and action completion stamp | drizzle 0106–0127; `findings-register.md`; roadmap "QA fix batch Q70", "Design pass 1–3" |
| **A8. KPI Center** | 26–27 Oct | `kpi_definitions.is_main/main_position`, missing definitions added unscored (0128); owner safety + source extras (0129); Main/All display everywhere (0135–0137); Localo chat/booking clicks, Metricool official timelines, additive backfills | drizzle 0128–0138; `kpi_center_pdf.txt`; roadmap "Main KPIs (Manu)" |
| **A9. Testing feedback batches** | 27 Oct | Gate A scoped to its week (0141, Q76); historical completed checklists for 20 old clients, 2,319 snapshots (0142–0145, Q77); Action Tracker evidence uploads; Metricool correction (Pinterest, dedupe, 79 months corrected, Q78). Not published | drizzle 0139–0145; plan `testing-feedback-13-items…`; roadmap "Batches 4–6" |

Recorded verification at the end of A9 (not re-run): 206/206 unit tests, 38 staged SQL suites plus Q76–Q78 suites, build OK, live smoke 12/12 pages as admin (27 Oct). See `TESTING.md`.

---

## Part B — What comes next (ordered)

Global rules for every step: no publishing, sending, owner sign-in, password change or production data change without Manu's explicit go; every change gets a regression test; history is never deleted.

### B1. Close pending sheet decisions (sheet Q68–Q81; Q-numbers in migration/suite names such as `q69`, `q70` are build-batch tags, not sheet rows)
Depends on: Manu. Blocks: B2, B3, B4 and the 1 Nov report run.

| Sheet item | Decision needed | What happens after the answer | Acceptance check |
|---|---|---|---|
| Q68 | Apply the missed annual revisions (Dental centre, Yogu's Woodside) | Run the revision with an audit entry; catch-up beyond 7 days needs `app_settings.annual_revision_catchup` | `annual_revision.sql` passes; Finance shows the new fee from the right date; old fee in history |
| Q69 | Yogu's Woodside October report already submitted early | Reopen or keep as is | Report status and owner view match the decision |
| Q70 | Statuses of inactive clients with active pipelines (~40 reports would be created on 1 Nov) | Set statuses / end pipelines (never delete) | `qa_calc_q70` Nov dry run equals the agreed count |
| Q71 | Apply the DB-level must-change-password lock (`supabase/pending/s6b_must_change_password_gate.sql`) | Move draft into a numbered migration; add a suite | Flagged user gets no rows from any helper; forced change still works; all SQL suites pass |
| Q72 | Source of 70% occupancy data | See B2 | — |
| Q73 | Keep Review thresholds 90 / 70 | Keep or change bands in `app_settings` | Review page bands match |
| Q74 | Preview-only test sign-in as the Palm Spring demo owner | Run owner journeys end to end on preview | Owner screens marked PASS in TESTING.md |
| Q75 | 2026–27 holiday list | Enter in /activity-settings | Digests and due dates skip holidays |
| Q76 | Shalini as BD owner for clients with none | Set BD owner (no other change) | 0 active real clients without BD owner |
| Q77 | Legacy live launches without tasks | Mark legacy; hide from "behind schedule" | Launch overview counts exclude them |
| Q78–Q81 | Built with defaults (ads prorated, ongoing duties excluded, Oct re-fetch, reminders in digests) | Confirm or reverse | Sheet status Done |
| Also open | Q1 auth rate limits + CAPTCHA (Lovable Cloud setting, Manu); Q26, Q41 (Open); L17 lists (launches without tasks/Day 0, clients without BD owner); Cabana Affair Localo re-verification; `/review` thresholds | Owner actions | Sheet status updated to Done |

### B2. Occupancy capture for the 70% goal (**Proposal**)
Depends on: B1 (sheet Q72 answer: where occupancy comes from — OTA extranet, PMS, Reservations Desk logs, or owner entry).
1. Migration: `occupancy_monthly` per client (rooms available, room nights sold, occupancy %, profitable-occupancy flag/threshold), RLS like other KPI tables (staff by assignment, owners approved months only), plus a SQL suite.
2. Add KPI definitions (unscored first, like 0128) and a portfolio RPC that counts hotels at ≥70% for the latest complete IST month.
3. UI: hero MetricCard "Hotels at 70%" on the dashboard; occupancy ring on MY GROWTH; "Not tracked yet" until data exists.
4. Acceptance: owner sees only approved months; a hotel with no data shows "—" with reason, never 0%; running month excluded; numbers match the chosen source for 2 named hotels.

### B3. Email switch-on sequence
Depends on: B1 (sender decision), Manu's go at each step. Current state: `email_sending_enabled = false`, `owner_emails_enabled = false`.

**Settled:** Email path decided: Gmail connector as `admin@alcorgetaways.com` (Manu, 26 Oct; replaces the Q58 `support@` answer and the Q6 Hostinger address). `smtp.server.ts` is dormant. `AGENTS.md` still says Hostinger SMTP and must be corrected. First fix the owner-invite bypass (invites must be held like every other email).

| Step | Action | Acceptance check |
|---|---|---|
| 1. Verify sending path | Confirm connector/SMTP credentials and DNS (SPF/DKIM) for the chosen sender; send one test to an internal mailbox via `sendTestEmail` | Delivered, not spam; outbox row marked sent; nothing else sent |
| 2. Staff digests | Turn on `email_sending_enabled`; watch the 11:00 / 15:00 / 18:00 IST digests (Mon–Sat minus holidays) and login emails | Only people with items receive mail; opt-outs respected; no owner email leaves (owner switch still off); eligible staff login rows progress even behind 10+ held owner invites (fixed via `pending_login_emails`, 31 Oct) |
| 3. Owner reports | Turn on `owner_emails_enabled` for approved report PDFs | One email per approved report to the registered owner only; content approved/client-visible only |
| 4. Alerts | Red-score alerts and remaining alert types | Recipients match sheet Q61; deduplicated; failures retry 3 times then "failed" |
| Rollback | Set the switch back to false | Worker returns paused; pending rows kept |

### B4. Per-staff sign-in verification
Depends on: B1 (Q71 decision), each person available to sign in and change their own password (never bypassed).
1. Each of the 10 remaining staff (Shalini, Anju, Nisha, Dinesh, Aashish, Arvind, Amit, Sushma, Neha and other RD associates) signs in, changes password, and opens their landing page and every sidebar item.
2. Compare what they see with the per-person table in `TESTING.md` §6 and the `marketing_visibility_q67` expectations.
3. With Manu's approval, one test owner session on the test hotel to check Home, My Launch, MY GROWTH and the owner PDF at desktop and 390 px.
4. Acceptance: no forbidden page, no other-hotel data, 0 console errors per person; results recorded in `roadmap.md`.

### B5. Training scripts after launch (sheet Q62, Approved, queued)
Depends on: B4 (screens confirmed per role).
- One script per role: owner, pipeline head, team member, finance, HR, BD (plus Reservations associate). Each covers daily workflow, monthly cycle (KPIs → review → approval → report), where approvals live, and what "Not tracked yet" / "Not yet approved" mean.
- Acceptance: Manu approves the scripts; sessions recorded (1 hour per role).

### B6. Docs upkeep (sheet Q63, Approved)
- Keep `docs/*.md` in step with every approved change: new page → `ACCESS_MAP` + DESIGN_SYSTEM screen row; new table → DATABASE + SECURITY; new suite → TESTING catalogue; sheet decision → PRD open decisions.
- Acceptance: each PR that changes behaviour touches the matching doc; status line date updated.

### B7. Dependency upgrades
Depends on: green test baseline.
1. zod: findings DEP-1 (memory exhaustion on oversized collections; fix is a major upgrade from the current `^3.24.2`). Upgrade on a branch; review every `z.object(...).strict()` and error-message use in `src/lib/*.functions.ts`.
2. vite: move past 8.2.0–8.2.2 (dev-only launch-editor advisory).
3. Respect the bun 24 h release-age guard (`bunfig.toml`).
- Acceptance: `bun run test`, `bun run build`, type check pass; server functions still reject bad input (spot-check invite and KPI sync).

### B8. Lint cleanup
Depends on: a quiet window (touches nearly every file).
1. One formatting-only commit: `bun run format`, no logic changes, reviewed by diff stats.
2. Then `bun run lint` and fix the few real rule findings (react-hooks dependencies).
3. Acceptance: `bun run lint` exits clean; tests and build unchanged; afterwards add lint to the release checklist. Never force-push or rewrite pushed history (Lovable rule).

### B9. Remaining build items already recorded
- Batch 4 GMB task screens ("Add task" window, quick status/progress per row) — not built.
- Chart consistency: disable animation and use the dashed gold target on dashboard/sales/client revenue charts (`DESIGN_SYSTEM.md` §10).
- Consolidate IST date helpers (`todayIST` / `istToday`; AppShell overdue badge uses local date).
- Confirm which migration folder is canonical (`drizzle/migrations` vs `supabase/migrations`).

---

## How to build any new feature (standard sequence)

1. **Read the docs:** `AGENTS.md`, `docs/PRD.md` (feature + open decisions), `DESIGN_SYSTEM.md`, `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `CODE_STYLE.md`, `TESTING.md`. List the relevant rules and any unresolved decision before writing code.
2. **Plan:** the smallest change, the screens and roles affected, the acceptance criteria, and what must not change (visibility, stored values, history). Get Manu's go if it touches access, money, owner data or email.
3. **Database first:** numbered migration (additive), RLS on any new table, no anon grants, SECURITY DEFINER only with caller checks and `REVOKE … FROM PUBLIC, anon`; a new or updated SQL suite that impersonates the affected roles and always rolls back.
4. **Server logic:** a scoped RPC, or a `*.functions.ts` server function chained `requireSupabaseAuth` → `requirePasswordChanged` → zod `inputValidator`, with a role check before any `supabaseAdmin` use; server-only code in `*.server.ts`.
5. **UI:** add the page to `ACCESS_MAP` (+ `access.test.ts`); build with shared components (`PageHeader`, `MetricCard`, `ProgressRing`, `ConfirmButton`, `SegmentedPill`, `EmptyState`, `PageSkeleton`, `QueryError`, `StatusBadge`), numbers via `format.ts`, inputs via `form-rules.ts`, IST dates; loading, empty and error states explicit; 390 px layout.
6. **Tests:** unit tests for every new rule (beside the source); run the SQL suites for the area plus all suites before publish; `bun run test`; `bun run build`; type check.
7. **Preview check:** admin session in the Lovable preview at desktop and 390 px — 0 console errors, 0 failed requests, correct numbers for 2 named hotels; per-role check where possible.
8. **Record and publish:** update `roadmap.md` and the docs; publish only on the owner's go; keep both email switches as they are unless the change is the email release.

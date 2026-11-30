# Testing — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Nothing in this document was re-run while writing it. Every result is labelled **last recorded**, with its source (`roadmap.md`, `findings-register.md`, CONTEXT notes of 26–27 Oct). Counts of files and test cases come from reading the 27–29 Oct code snapshot.

---

## 1. Goals and scope
Before any publish, these must hold:
1. **Isolation:** a hotel owner sees only their own hotel and only approved months; staff see only assigned hotels unless management, BD or admin; finance/HR see only their pages.
2. **Correct numbers:** KPI, GBP and Social figures match the source (Localo, Metricool) and each other (analytics = reports = owner view = PDF); missing ≠ zero; running IST month never counted; Before-Alcor months never scored.
3. **Workflow integrity:** launches, gates, approvals, reports, targets, exits and commercials follow the DB rules; history is never lost.
4. **Nothing leaves the building:** no email while `email_sending_enabled = false`; owner email stays off.
5. **Security posture holds:** RLS on every public table, no anon grants, risky SECURITY DEFINER functions not executable by anon, forced password change enforced.

PRD feature areas referenced below use names, not IDs (the PRD is being written in parallel).

## 2. Test layers

| Layer | Tool | What it proves | Where |
|---|---|---|---|
| Unit / component | vitest 5 (`bun run test`); component tests opt into jsdom with `// @vitest-environment jsdom`; @testing-library/react | Pure business rules, formatting, form rules, access map, analytics maths, design components | 37 `*.test.ts(x)` files under `src/` |
| Database (integration) | SQL suites in `supabase/tests/*.sql` — DO blocks that impersonate users (`request.jwt.claims` + `SET LOCAL ROLE authenticated`) and **always roll back** by raising a final PASS exception | RLS, RPC scoping, triggers, calculations, workflow guards, per-person visibility | 41 files |
| Build | `bun run build` (vite build); type check via harness `tsc`/`tsgo` (no package script) | The app compiles | — |
| Live smoke (manual, browser) | Admin session on the live/preview site | Key pages render, no console errors, no failed requests, no writes | Recorded runs only |
| Manual | Owner review, staff sign-ins, 390 px checks, PDF download | UX, real-role sessions, devices | Recorded runs only |

No end-to-end browser automation is configured in the repo (**Not configured**).

---

## 3. Unit and component tests (37 files, 206 test cases counted in the current snapshot)

| File | Cases | Covers |
|---|---|---|
| `src/components/design-system.test.tsx` | 17 | MetricCard count-up once/session and reduced motion; ProgressRing 0/62/100/>100%/null + aria label; `runConfirm` success/error; `format.ts` INR, en-IN grouping, %, dash |
| `src/components/GateSheet.test.tsx` | 1 | QA-23 gate notes never carry over to the next gate |
| `src/components/QueryErrorAlert.test.tsx` | 2 | QA-36 real error message shown; fallback only without one |
| `src/components/SimpleTextDialog.test.tsx` | 1 | QA-21 submission rejection handled; override reason required |
| `src/hooks/use-seed-when-clean.test.tsx` | 1 | QA-03 report refetch keeps unsaved edits; re-seeds once clean |
| `src/lib/access.test.ts` | 17 | Page access map per role, BD scorecards, admin-only settings, pipeline/head rules, landing pages |
| `src/lib/activity-plans.test.ts` | 3 | Daily targets from dated quantities; Monday-start weeks; monthly sums |
| `src/lib/bookings-import.test.ts` | 13 | Bookings CSV import mapping (SALES sheet), leavers kept as text |
| `src/lib/commission.test.ts` | 5 | Commission "Not specified" vs confirmed 0% |
| `src/lib/day0.test.ts` | 4 | Day 0 readiness: agreement + advance amount/date + reference or screenshot |
| `src/lib/department-scorecards.test.ts` | 3 | Q31 metrics keep missing data missing; revenue in lakhs |
| `src/lib/evidence.test.ts` | 3 | Evidence link vs uploaded storage path |
| `src/lib/fetch-all.test.ts` | 1 | QA-35 reads beyond 5,000 rows; read failures propagate |
| `src/lib/form-rules.test.ts` | 15 | QA-01 question pipeline uuids, QA-02 `parseMetric`, bookings, daily log, targets, uploads |
| `src/lib/historical-checklist.test.ts` | 1 | Historical rows shown done without invented dates/owners |
| `src/lib/invoices.test.ts` | 2 | Overdue rule; 18% p.a. late interest on unpaid balance |
| `src/lib/kpi-review.test.ts` | 10 | Q50–57 review windows (1st–3rd IST), 5 Nov deadline, mappings |
| `src/lib/kpi-source.test.ts` | 3 | Post counts without invented reach; partial pages withheld; Localo chat/booking keys |
| `src/lib/kpi-sync-plan.test.ts` | 4 | Sync never includes running IST month; 18-month Localo cap; partial months re-tried |
| `src/lib/main-kpis.test.ts` | 7 | Main KPI ordering independent of scoring; Metricool net subscribers; publication totals |
| `src/lib/metricool-main.test.ts` | 5 | Publications by verified format; no invented zeros; Pinterest counted (Batch 6) |
| `src/lib/metricool-timelines.test.ts` | 5 | Brand time-zone offsets; LinkedIn/YouTube endpoints; live Instagram fixture |
| `src/lib/p3-form-rules.test.ts` | 5 | QA-24 blocker details, QA-31 upload size before lookup, other P3 rules |
| `src/lib/password-policy.test.ts` | 4 | Forced change: ≥10 chars, must differ from the initial password |
| `src/lib/property-filter.test.ts` | 3 | Multi-property URL round-trip; funnel totals = sum of selected hotels |
| `src/lib/property.test.ts` | 3 | Nine property types; "property" wording for non-hotels |
| `src/lib/qa-calc.test.ts` | 11 | L-series calculations: running month never stored, IST month boundary, weekly proration |
| `src/lib/rd-periods.test.ts` | 3 | Reservation Desk weeks (Mon start), months, quarters, year |
| `src/lib/security-rules.test.ts` | 8 | S5 management cannot demote/ban admin; email hold; secret compare |
| `src/lib/source-analytics-audit.test.ts` | 14 | GBP-1..4 audit: leading pre-tracking zeros = Not tracked, per-hotel cases |
| `src/lib/source-analytics.test.ts` | 8 | Interactions = calls + website + directions; quarter/year sums; like-for-like |
| `src/lib/source-metrics.test.ts` | 4 | Verified Social keys with legacy fallback; GBP Main = six official metrics |
| `src/lib/task-board-month.test.ts` | 4 | Action completion month uses IST boundary |
| `src/lib/task-board.test.ts` | 6 | Task progress, status mapping, My Tasks groups |
| `src/lib/task-locks.test.ts` | 2 | QA-22 lock chip matches `tasks_gate_a_locked`; fails closed |
| `src/lib/tracker.test.ts` | 4 | BD dual-tracker banner until 30 Nov 2026 |
| `src/lib/who-pays.test.ts` | 4 | Plan tool inclusion, ads never included, hosting fee |

Counts are `it(` / `test(` occurrences; vitest may report a slightly different number if any test is parameterised.

## 4. SQL suites (41 files in `supabase/tests/`)

### 4.1 How to run them (staged rollback method — from `supabase/tests/AGENTS.md`)
1. Suites are DO blocks that end by raising "PASS …" (or "… PASSED n/n"), so **every change rolls back**. A failure raises a message listing the failed checks.
2. They need `auth.users` and `SET ROLE`, so neither the sandbox role nor a SECURITY DEFINER runner works. Instead:
   - create a temporary **SECURITY INVOKER** runner function (EXECUTE script, return SQLERRM) **by migration**;
   - load the scripts into the locked staging table `_q69_suites` from the sandbox console;
   - run `select name, runner(script) from _q69_suites` with the privileged SQL tool;
   - **retire the runner by migration** and empty the staging table.
3. Why: there must be no permanent arbitrary-SQL entry point. Read any `AGENTS.md` in subfolders before editing tests.

### 4.2 Suite catalogue

| Suite | Covers | Assertions / last recorded |
|---|---|---|
| `access_pages_rls.sql` | Access / Finance / HR pages and RPCs, impersonating real staff (Arvind, Amit, Sushma, Mohnish, Shalini) | 21/21 |
| `access_rls.sql` | Per-pipeline access with temporary hotels, managers and an owner | pass (in 38-suite run) |
| `annual_revision.sql` | Annual fee revision on throw-away hotels with past dates | pass |
| `assignments_rls.sql` | `client_staff_assignments` access for real staff (Anju, Nisha, Dinesh, Arvind, Neha, Shalini); manual removal survives recalculation | pass |
| `client_import.sql` | Imported client data and owner scope | pass |
| `clients_rls.sql` | Relaunch, churn counts, duplicate check, parent brand | pass |
| `commercials_rls.sql` | Commission and commercial terms (MRR, retainer) per role | pass |
| `department_scorecards.sql` | Q31 BD and Corporate Comms department scorecards | 23 (fixed total in suite); pass |
| `downgrade_flow.sql` | Scheduled downgrade, early notice, not counted as churn | pass |
| `email_q59_q61.sql` | Owner report email and red-score alert queueing, dedupe | 10/10 |
| `escalations_visibility.sql` | Q35–40 blocked escalation at 48/96/144 h, reminders, scorecard visibility | 22 (fixed total); pass |
| `fetched_review_q64.sql` | Fetched-month review rule, GBP head reviews back months, portfolio duty label | 9/9 |
| `gate_a_scope_q76.sql` | Gate A needs only P0 tasks due by its week | 2/2 |
| `gbp_audit_q68.sql` | GBP analytics read-layer rules; stored values unchanged; extras additive | pass |
| `gbp_performance_q65.sql` | GBP/Social dashboards read through RLS as the GBP head | 7/7 |
| `historical_checklists_q77.sql` | 2,319 historical snapshots on 20 hotels never become scored tasks | 10/10 |
| `kpi_reports_q50_q57.sql` | Baselines, combined reports, source review and approvals | 20 (fixed total); pass |
| `launch_phases.sql` | Launch phases P0–P9 and template de-duplication | 27/27 (544 templates) |
| `launch_q43_q48.sql` | Gate A lock, owner approvals/inputs, digests, gate integrity | 27 (fixed total); pass |
| `main_kpi_center_q74.sql` | Main KPI display for isolated owners/staff; portfolio additive totals | 11 assertions |
| `main_kpi_timelines_q75.sql` | Localo chat/booking precedence (source 0 beats manual) | 7 assertions |
| `marketing_roles_q66.sql` | GBP/Social analytics visibility per role (9 named accounts) | 10/10 |
| `marketing_visibility_q67.sql` | Per person (12 named accounts): raw `kpi_fetched_values` = `source_profile_monthly` result; owners read nothing raw | 49/49 (was 37/37) |
| `metricool_correction_q78.sql` | Batch 6: Pinterest added, counts deduped/in-period, provenance kept | 9/9 |
| `monthly_activity_q33.sql` | Working-day calendar, holidays, monthly activity plan rules | 22 (fixed total); pass |
| `multi_gbp_profile_q63.sql` | Two GBP listings under one client pipeline (Spring Hill) | 8/8 |
| `offboarding_q48.sql` | Signed-plan exit checklist rules and closure guard | pass |
| `pipelines_rls.sql` | Pipeline membership, finance/HR, commercial column lock, activation requests | pass |
| `plans_rls.sql` | Plans, plan versions, custom plan approval | pass |
| `qa_calc_q70.sql` | L1–L13, L18 calculation/data integrity incl. November dry run | 31/31 |
| `qa_flows_q71.sql` | QA-01, 02, 10, 14 flows (owner questions, blank KPIs) | pass |
| `qa_p3_q73.sql` | QA-39 atomic RD follow-up creation; scope unchanged | pass |
| `res_desk.sql` | Reservation Desk grading thresholds, goal pacing, permissions | pass |
| `security_q69.sql` | Function grants (anon), caller checks, active-only role helpers, notification insert limits | pass |
| `source_backfill_q57b.sql` | Data-sync backfill and mapping rules | 8/8 |
| `staff_scopes.sql` | Staff import scopes (Nisha, Arvind, Amit, Sushma, Neha) | 8/8 |
| `stage3b.sql` | Booking void (no hard delete), third-party cost approval, demo ⇒ test, login-email auto-queue | pass |
| `stage3d.sql` | Q20–49: KPI target rules, on hold, Day 0, client codes, goals | pass |
| `task_reminders_q72.sql` | Action completion stamp; staff task digest; opt-outs | 21 (fixed total); pass |
| `upgrade_flow.sql` | Scheduled upgrade, MRR changes only on start date | pass |
| `who_pays_evidence.sql` | Q8/Q32/Q34 who-pays, Gate D evidence, influencer approval | 22 (fixed total); pass |

"pass" = included in the last recorded all-suites run without a separately recorded count; "fixed total" = the assertion count hard-coded in the suite's PASS message; other numbers are counts recorded in `roadmap.md`. The last recorded full run was **38 staged suites** (26–27 Oct); `gate_a_scope_q76`, `historical_checklists_q77` and `metricool_correction_q78` were added afterwards and recorded individually.

---

## 5. Acceptance test matrix (key journeys)

| Feature area | Scenario | Expected result | Layer | Status |
|---|---|---|---|---|
| Sign-in and role landing | Each role signs in | Lands on `homeFor(role)`; menu matches `ACCESS_MAP` | Unit (`access.test.ts`) + manual | Unit pass; manual only for Mohnish |
| Sign-in | Flagged account opens any page | Redirect to `/change-password`; server fns refuse | Unit (`password-policy`) + guard code | Partly verified; DB-level lock not applied (sheet Q71) |
| Permissions | Staff opens a page outside their map | Redirect home + toast; no data returned | Unit + SQL (`access_pages_rls`) | Pass (recorded) |
| Isolation | Owner reads another hotel or an unapproved month | Nothing returned | SQL (`marketing_visibility_q67`, `main_kpi_center_q74`, `client_import`) | Pass (SQL only) |
| Isolation | Staff reads a hotel not assigned | Nothing returned | SQL (`assignments_rls`, q67) | Pass |
| Onboard client | BD completes 4 steps, sets Day 0 | Day 0 only with agreement + advance; launch with tasks and gates | Unit (`day0`) + SQL (`stage3d`, `launch_phases`) | Pass |
| Launch delivery | Gate A with later-week P0 open | Gate A still ready (Q76) | SQL `gate_a_scope_q76` | 2/2 |
| Launch delivery | Blocked task ages | Escalation level 1/2/3 at 48/96/144 h | SQL `escalations_visibility` | Pass |
| Owner approvals | Owner approves / requests changes / uploads | Status updates, history kept, oversize upload rejected | SQL `launch_q43_q48` + unit `p3-form-rules` | Pass (SQL); owner UI never run |
| Monthly KPIs | Blank or text KPI input | Blank saved as not tracked; text rejected; cannot approve | Unit `form-rules` + SQL `qa_flows_q71` | Pass |
| Monthly KPIs | Edit an approved month | Returns for approval | SQL `kpi_reports_q50_q57` | Pass |
| Reports | 1st-of-month creation | Only real, active clients; running month excluded | SQL `qa_calc_q70` (Nov dry run) | Pass |
| Reports | Two GBP listings | Report sums both profiles | SQL `qa_calc_q70`, `multi_gbp_profile_q63` | Pass |
| Targets | Head proposes, management approves | Only management approval sticks | SQL `stage3d` | Pass |
| Performance analytics | Partial year / pre-tracking zeros | Like-for-like months; zeros shown "Not tracked yet" | Unit `source-analytics*` + SQL `gbp_audit_q68` | Pass |
| Performance analytics | Localo vs app values | Within 1% of Localo daily sums | Manual DB cross-check | Recorded (GBP audit) |
| KPI Center | Main then All KPIs on pipeline/client/owner/report/PDF | Main first, All after | SQL `main_kpi_center_q74` + manual PDF | Pass (admin) |
| Action tracker | Complete with evidence | `completed_at/by` set by trigger only; evidence opens via signed URL | SQL `task_reminders_q72` + unit `evidence` | Pass |
| Reservations desk | Associate logs a day | Pacing vs goal; grade thresholds | SQL `res_desk` + unit `rd-periods` | Pass |
| Commercials | Upgrade / downgrade scheduled | MRR changes only on start date; downgrade is not churn | SQL `upgrade_flow`, `downgrade_flow` | Pass |
| Exits | Close a signed-plan launch | Checklist must complete; admin exception audited | SQL `offboarding_q48` | Pass |
| Email | Any send while switch is false | Rows stay in outbox; nothing sent | SQL `email_q59_q61`, `stage3b`; unit `security-rules` | Pass |
| Security | anon calls risky functions | No EXECUTE privilege | SQL `security_q69` | Pass |

---

## 6. Role-visibility checks per person

Expected scope comes from `src/lib/access.ts` and the assignment rule (AGENTS.md). "UI verified" means a real session of that person was observed.

| Person | Role / pipeline | Expected scope | SQL coverage | UI verified |
|---|---|---|---|---|
| Tonny (founder) | admin / management | Everything | `marketing_roles_q66`, `q67` | No |
| Mohnish (Manu) | admin / management; Reservations Desk head | Everything + RD desk | `access_pages_rls`, `commercials_rls`, `res_desk`, q66/q67 | **Yes** — 26 Oct: 40 sidebar pages, 21/21 active-launch hotels, no forbidden URLs, 0 errors |
| Shalini | bd_manager | Clients, onboarding, launches, plans, team; GBP/Social oversight | `assignments_rls`, `commercials_rls`, `access_pages_rls`, q66/q67, `stage3b` | No |
| Anju | GBP head (pipeline_manager) | GBP + Website SEO pages; assigned hotels | `assignments_rls`, `fetched_review_q64`, `gbp_performance_q65`, q66/q67 | No (digest preview only: 4 overdue / 4 today / 8 upcoming) |
| Nisha | GBP team_member | GBP pages; assigned hotels | `assignments_rls`, `staff_scopes`, q67 | No (digest preview only, backup labels checked) |
| Dinesh | Social head; Corporate Comms | Social + Corp Comms pages; assigned hotels | `assignments_rls`, q66/q67 | No |
| Aashish | Social team_member | Social pages; assigned hotels | q67 per-person set (**Unresolved**: confirm he is in the list) | No |
| Arvind Kumar | Social team_member | Social pages; assigned hotels; no finance | `assignments_rls`, `staff_scopes`, `access_pages_rls`, `commercials_rls` | No |
| Amit | finance | /finance, /sales, /plans, /clients (read) | `staff_scopes`, `access_pages_rls`, `commercials_rls`, `stage3b` | No |
| Sushma Kumari | hr | /hr, /scorecard | `staff_scopes`, `access_pages_rls`, `res_desk` | No |
| Neha | RD associate (team_member) | /my-performance, own logs | `assignments_rls`, `staff_scopes` | No |
| Aman, Rahul, Monika, Ankit, Tanuja, Param | RD associates | /my-performance, own logs | `res_desk` uses temporary users, not these people | No |
| Hotel owners | client | /home, /my-launch, /my-growth, notifications; own hotel; approved months | q66/q67 owner rows, `client_import`, `qa_flows_q71`, `main_kpi_center_q74` | **No** — owner sign-in declined; only Manu may approve |

Blocker recorded 26 Oct: specific-user preview sessions for the other 10 staff were not available, and eight of them must change their password at first login, which must not be bypassed.

---

## 7. Fixtures and environments
- SQL suites use either temporary users/hotels created inside the transaction (always rolled back) or real seeded staff read-only. Test hotels (`is_test`) and demo hotels (`is_demo`, always test) are hidden from real counts.
- External services: Localo and Metricool are not mocked in SQL; unit tests use recorded fixtures (e.g. a live Instagram timeline fixture). Email is held by the master switch; no sandbox mailbox is configured (**Unresolved**).
- Preview vs live: QA batches are verified in the Lovable preview, then published only on Manu's go.

## 8. Verified commands
- Unit/component: `bun run test` (`vitest run`).
- Build: `bun run build` (`vite build`).
- Type check: no package script; recorded via harness `tsc`/`tsgo` — **Unresolved** as a repeatable command.
- SQL suites: staged rollback method (section 4.1); no CLI script.
- End-to-end: **Not configured.**
- Lint: `bun run lint` — not a gate while ~10k Prettier-only errors remain.

## 9. Release checklist (run in this order; all must pass)
1. Type check clean (harness `tsc`/`tsgo`).
2. `bun run test` — all unit/component tests pass.
3. **All** SQL suites pass through the staged rollback runner; runner retired and staging table emptied afterwards.
4. `bun run build` succeeds.
5. Live smoke as admin on **12 key pages**: renders, 0 console errors, 0 failed requests, no writes. **Proposal** for the fixed list (the 27 Oct list is not stored in the repo): /dashboard, /clients, /clients/$id, /launch-overview, /my-tasks, /gbp, /social, /reports, /reports/$id, /actions, /sales, /reservation-desk.
6. Confirm `app_settings.email_sending_enabled = false` and `owner_emails_enabled = false` (unless the email switch-on sequence is the release).
7. Anon function check: no risky SECURITY DEFINER function executable by `anon` (`has_function_privilege('anon', …)`, covered by `security_q69`); anon has no table grants.
8. Security headers present (`src/server.ts` and `public/_headers` in sync).
9. Owner's go to publish (Manu).

## 10. Known untested areas
- Staff screens per person (only Mohnish verified in a real session).
- Owner screens end to end (Home, My Launch, MY GROWTH, owner PDF) — tested only through SQL.
- Real email delivery (only 2 earlier test emails recorded; the current path is the Gmail connector in `src/lib/email.server.ts`, see `IMPLEMENTATION_PLAN.md`).
- Mobile beyond admin pages (390 px checked for admin views only).
- Cabana Affair Localo profile (not verified in Localo; history blocked); some Metricool account-level figures (Facebook/LinkedIn/YouTube) do not match official timelines and are left unmatched.
- Batch 4 GMB task screens ("Add task" window, quick status control) — not yet built/tested.
- Dedicated regression tests for every QA fix are not complete (roadmap lists them per batch).
- No automated accessibility, contrast or load testing.

## 11. Results — last recorded (not re-run by the author)

| Date | Command / check | Result | Source |
|---|---|---|---|
| 26 Oct | Unit tests | 198/198 (35 files) | roadmap "Final pre-publish staff QA" |
| 26–27 Oct | SQL suites, staged | 38 suites pass | roadmap, CONTEXT |
| 26 Oct | Type check + build | tsgo clean, build OK | roadmap |
| 27 Oct | Live smoke, admin | 12/12 key pages PASS, 0 console errors, 0 failed requests | CONTEXT |
| 27 Oct | Batch 3 | 199 unit, `historical_checklists_q77` 10/10, build OK | roadmap |
| 27 Oct | Batch 6 | 206/206 unit, `metricool_correction_q78` 9/9, build OK | roadmap |
| 26 Oct | ESLint | 10,388 problems (10,351 auto-fixable formatting) | findings-register |

Contradiction to keep in view: the headline "198 unit tests" predates batches 3–6; the snapshot now holds 37 test files with 206 counted cases, matching the later roadmap entry "unit 206/206".

- `supabase/tests/owner_invite_hold_q79.sql` — owner login emails held unless both email switches are on (6 assertions); unit `src/lib/owner-invite.test.ts`.
- `supabase/tests/login_email_queue_q80.sql` — 12 older held owner rows cannot block newer staff; main-off empty batch, terminal rows excluded, held rows unchanged, oldest-first release capped at 10, service-role-only grant (7 assertions). `src/lib/login-email-queue.test.ts` covers eligible RPC use, read-error propagation, and per-row recheck without links/sends/attempt changes. SQL switches and fixtures roll back; no live sender is invoked.
- **31 Oct verification:** unit 213/213 (39 files); Q80 staged rollback 7/7 and Q79 6/6; automatic preview build OK. Both email switches remain false and queue fixture count is zero. Real delivery was deliberately not exercised; broader `security_q69` / `stage3b` suites were not rerun for this bounded queue-selection fix.

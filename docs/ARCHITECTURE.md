# Technical Requirements Document (TRD) & Architecture — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Evidence base: source snapshot `/home/claude/ns_src3` (27–29 Oct 2026), read-only introspection of the live Lovable Cloud database (project `2b7cb367-…`) on 29 Oct 2026, `AGENTS.md`, and the STAGE 3 QUESTIONS sheet export. "Approved" = owner (Manu) decision recorded in the sheet. **Unresolved** = not provable from code/DB. **Proposal** = suggestion, not built.

## System purpose

Alcor North Star ("North Star Growth", live at https://northstar.alcorgetaways.com) is Alcor Getaways' internal operating system and hotel-owner portal. It runs each hotel client's onboarding launch (Day 0, gates A–D, tasks), monthly delivery across the HSM pipelines (GBP, social, website SEO, ads, OTA, reservations desk, BD and others), KPI capture/review/approval, monthly reports, scorecards, commercials (plans, launches, invoices, commissions, revisions, exits) and staff duties. It serves the company North Star: help independent hotel owners reach sustainable 70% profitable occupancy (occupancy itself is not captured in-app — open question Q72 in the context brief).

Technical constraints that shape the design:
- Built and hosted on Lovable; code syncs both ways with Git, so published history must not be rewritten (`AGENTS.md`, LOVABLE block).
- All authorization is enforced in Postgres (RLS + helper functions); the UI access map only mirrors it (`src/lib/access.ts`, `AGENTS.md`).
- Time rules use Asia/Kolkata (IST): the running IST month is never stored as source data (`fetched_no_running_month` trigger), working calendar is Mon–Sat minus `activity_holidays`.
- No outbound email until the owner turns on `app_settings.email_sending_enabled` (currently `false`; `owner_emails_enabled` also `false` — DB, 29 Oct).

## Stack decisions

| Layer | Selected technology | Evidence | Reason / constraint |
| --- | --- | --- | --- |
| Frontend framework | TanStack Start 1.168 + TanStack Router 1.170 (file routes), React 19.2 | `package.json` (`@tanstack/react-start` 1.168.60, `@tanstack/react-router` 1.170.41, `react` ^19.2.0); `src/routes/**`, `src/routeTree.gen.ts` | Lovable default stack. Authenticated area is client-rendered (`ssr: false` in `src/routes/_authenticated/route.tsx`). |
| Build tool | Vite 8 via `@lovable.dev/vite-tanstack-config` 2.26.5 | `vite.config.ts`, `package.json` | The Lovable config already bundles tanstackStart, React, Tailwind, tsconfig paths and nitro — do not add them again (`vite.config.ts` comment). Server entry redirected to `src/server.ts`. |
| Styling / UI kit | Tailwind CSS 4.2 (`@tailwindcss/vite`), shadcn/ui on Radix primitives, lucide icons, sonner toasts | `package.json`, `components.json`, `src/components/ui/*`, `src/styles.css` | Design tokens in `src/styles.css`; shared primitives + `src/lib/format.ts` (`AGENTS.md`). |
| Charts | recharts ^2.15.4 | `package.json`; e.g. `src/components/CplTrendChart.tsx`, `OwnerAdsChart.tsx` | — |
| Data fetching / cache | @tanstack/react-query ^5.101 | `package.json`; `src/lib/access-data.ts` (`accessQuery`) | — |
| Validation | zod (resolved 3.25.76 and 4.6.5 in `bun.lock`), react-hook-form + @hookform/resolvers | `package.json`, `bun.lock`, `src/lib/*.functions.ts` (`.inputValidator(... z ... .strict())`) | zod <4.6.6 advisory open (DEP-1). |
| PDF | jspdf ^4.2.1 + jspdf-autotable | `src/lib/hotel-pdf.ts`, `report-pdf.ts`, `proposal-pdf.ts` | Owner/hotel reports and proposals generated in the browser. |
| Backend / API | TanStack Start server functions (`createServerFn`) + two public hook routes; most business logic as Postgres RPCs | `src/lib/*.functions.ts`, `src/routes/api/public/hooks/*.ts`, DB: 298 public functions | Server functions run only privileged steps (auth admin API, secrets, external APIs). |
| Database | Supabase Postgres via Lovable Cloud; RLS on every public table; 253 SECURITY DEFINER + 45 SECURITY INVOKER functions, all definer functions have `search_path` set | DB introspection 29 Oct (111 tables, all `relrowsecurity = true`; definer-without-search_path = 0) | Extensions: pg_cron 1.6.4, pg_net 0.20.4, pgcrypto, uuid-ossp, supabase_vault, pg_stat_statements. |
| Scheduling | pg_cron jobs; two jobs call server hooks via pg_net `net.http_post` | `cron.job` (13 jobs, 12 active) | See Interfaces → Jobs. |
| File storage | Supabase Storage, one private bucket `client-files` (15 MB limit, no MIME allowlist) | `storage.buckets`, storage policies | Upload type allowlist not set (open item). |
| Authentication | Supabase Auth email + password; forced first-login password change (`profiles.must_change_password`); one-time recovery links for set-password | `src/routes/auth.tsx`, `src/routes/change-password.tsx`, `src/lib/password.functions.ts`, `src/lib/login-email.server.ts` | Public sign-up only works for first-admin setup (`setup_required()`); new accounts are created server-side. |
| Hosting / runtime | Lovable hosting; nitro build targeting a Cloudflare-Workers-style runtime | `vite.config.ts` comment ("nitro (build-only using cloudflare as a default target)"), `src/lib/smtp.server.ts` (`cloudflare:sockets` detection), `src/server.ts` | `src/server.ts` wraps every response with security headers and an SSR error page. |
| Integrations | Localo MCP/GraphQL (GBP), Metricool REST (social), outbound email | `src/lib/kpi-source.server.ts`, `src/lib/email.server.ts`, `src/lib/gmail.server.ts`, `src/lib/smtp.server.ts` | **Email path differs from the brief** — see below. |
| Migrations | drizzle-kit 0.x writing SQL into `drizzle/migrations` (0000–0145, journal 146 entries) | `drizzle.config.ts` (`LOVABLE_DB_MIGRATION_URL`), `drizzle/migrations/meta/_journal.json` | Applied migrations are never edited. |
| Tests | vitest 5 (+ jsdom per file), SQL DO-block suites in `supabase/tests` | `package.json` (`test: vitest run`), `supabase/tests/AGENTS.md` | Last recorded: 206 unit tests (27 Oct), 38 SQL suites in the last full run, 41 suite files now (`roadmap.md`, `TESTING.md`). |

**Email provider (verified in code, contradicts brief and `AGENTS.md`):** the only active send path is `sendEmail()` in `src/lib/email.server.ts` → `sendGmail()` in `src/lib/gmail.server.ts`, which posts to the Lovable connector gateway (Gmail / Google Workspace, sender "Alcor North Star" on alcorgetaways.com). `src/lib/smtp.server.ts` (Hostinger, port 465) still exists but `sendSmtp` is not imported anywhere. The sheet records this as Approved Q58 (LIVE STATUS 26 Oct 17:25: "All app email via Google Workspace Gmail … Old SMTP/Resend/notify paths disabled, kept"). `AGENTS.md` still says "Email goes out only through Hostinger SMTP" — needs correcting.

## System boundaries

- **Client (browser) owns:** rendering, page gating via `canAccess()`/`homeFor()` (`src/lib/access.ts`), form rules (`src/lib/form-rules.ts`), analytics maths on already-permitted rows (`src/lib/source-analytics.ts`), PDF generation, demo filtering (`demoIn()` in `src/lib/demo.ts`). The browser uses the publishable key only (`src/integrations/supabase/client.ts`); every read is RLS-bound.
- **Server functions own:** steps that need the service role or secrets — inviting users and roles (`admin.functions.ts`), staff/client imports, password change and flag clearing, credential encryption/reveal (AES-GCM, `crypto.server.ts`), login emails, Localo/Metricool reads. Each one chains `requireSupabaseAuth` → `requirePasswordChanged` and re-checks role via `has_role`/`is_manager` RPCs.
- **Database owns:** every permission (RLS policies, helper functions), business invariants (gates, Day 0, approvals, immutable fetched provenance, scoring in `kpi_achievement`), scheduled work (pg_cron), notifications and outbox queues.
- **External services own:** Localo (GBP metrics/keywords; rate-limited, retried with backoff in `kpi-source.server.ts`), Metricool (social), Gmail via Lovable connector gateway (delivery). Failure behaviour: source errors are written to `kpi_sync_runs` and the run stops for that mapping; email errors increment `attempts` (failed after 3); a missing connector leaves rows pending without counting an attempt.
- **Out of scope / not present:** payments gateway, WhatsApp sending (no WhatsApp channel code found), PMS/occupancy feeds, OTA extranet APIs (OTA data is entered manually into `ota_records`), Supabase Edge Functions (none in repo).

## Request and data flow

Typical staff action (e.g. marking a monthly KPI month reviewed):
1. User acts in a route component under `src/routes/_authenticated/*`; the layout guard has already verified the session (`supabase.auth.getUser()`), read `must_change_password` (fail-closed → `/change-password`) and checked `canAccess()`.
2. The component calls a Postgres RPC (e.g. `review_fetched_kpis`, `approve_fetched_kpis`) or a table write through the browser Supabase client with the user's JWT.
3. The RPC (mostly SECURITY DEFINER with fixed `search_path`) checks the caller with helpers (`is_manager`, `can_view_pipeline`, `manages_pipeline`, `can_read_fetched` …) and applies the rule; table writes are filtered by RLS policies and guarded by triggers (e.g. `kpi_approval_guard`, `q57_fetched_identity_guard`).
4. The database writes permitted rows; triggers stamp audit/history (`kpi_source_history`, `admin_audit_trigger`, `task_activity`).
5. react-query refreshes; errors surface as toasts / `QueryErrorAlert`. Unhandled server errors return the HTML error page from `src/server.ts` / `src/start.ts`.

Privileged action (e.g. invite user): browser → server function over POST with bearer token (CSRF middleware for server functions in `src/start.ts`) → `requireSupabaseAuth` validates the JWT → `requirePasswordChanged` → role RPC check → `supabaseAdmin` (service role) performs the change → `log_admin_action` audit row.

KPI source data: pg_cron `north-star-kpi-source-sync` → `POST /api/public/hooks/kpi-source-sync` (header secret) → `runMappedHistory()` (`src/lib/kpi-sync-runner.server.ts`) reads active `kpi_source_mappings`, plans months with `historyPlan()` (`src/lib/kpi-sync-plan.ts`; never past the last complete IST month, Localo backfills 18 complete months including pre-onboarding, ≤12 fetch attempts per invocation) → inserts `kpi_fetched_values` (status `fetched`) or re-fetches partial rows (previous values kept in `raw_data.previous_fetch`) → pipeline head reviews → management approves → owner sees approved months only.

Email: DB functions and triggers queue rows in `client_message_outbox`, `staff_digest_outbox`, `login_emails` → pg_cron every 5 min → `POST /api/public/hooks/outbox-sender` → stops at once if `email_sending_enabled` is false → otherwise sends via Gmail connector. Login batches use service-role-only `pending_login_emails()`, filtering through `login_email_send_allowed` before the oldest-first ten-row limit; held owner invites cannot starve staff. The sender rechecks each row before generating a link. Owner invites and monthly reports require `owner_emails_enabled` too.

## Interfaces

### Server functions (`src/lib/*.functions.ts`, all POST unless noted; all use `requireSupabaseAuth` + `requirePasswordChanged` except where stated)

| File | Function | Caller check (in code) |
| --- | --- | --- |
| `admin.functions.ts` | `inviteUser` | management/admin, or BD for `client` role only; only admin may grant `admin` |
| | `setUserRole` | `targetChangeError()` (`security-rules.ts`): management for ordinary accounts, admin for admin targets |
| | `setTemporaryPassword` | admin only |
| `assignments.functions.ts` | `addClientAssignment`, `removeClientAssignment`, `recalculateClientAssignments` | `is_manager` |
| `client-import.functions.ts` | `importClients` (dry-run option) | admin only |
| `credentials.functions.ts` | `saveCredential` | RLS on `client_credentials` (`can_edit_client` = management/BD); password stored as AES-GCM cipher |
| | `revealCredential` | `is_manager` + `check_rate_limit` (20/hour per user) + `credential_access_log` |
| `kpi-sync.functions.ts` | `sourceProfiles`, `syncSourceMonth`, `syncMappedHistory` | admin only |
| `login-email.functions.ts` | `getEmailStatus`, `previewStaffLoginEmails`, `sendLoginEmail`, `sendStaffLoginEmails`, `sendTestEmail` | admin only |
| `password.functions.ts` | `completeForcedPasswordChange` | `requireSupabaseAuth` only (deliberately not password-gated); verifies current password, min 10 chars |
| | `clearPasswordFlagAfterRecovery` | session `amr` must be recovery/invite/otp/magiclink/email-signup |
| | `requirePasswordChanged` (middleware) | blocks while flag is true |
| `staff-import.functions.ts` | `importStaff` | admin only; existing accounts never get password changes |
| `team.functions.ts` | `ensureClientLogin`, `resendClientInvite` | management or BD; rate limit 10/hour |
| | `transferTeamMemberWork` | `is_manager` |
| | `getClientLoginStatus` (GET) | management or BD |
| | `banUser`, `unbanUser` | `targetChangeError()` (admin needed for admin targets) |
| | `logLaunchEvent` | AM, BD or management; rate limit 60/hour |

### Public HTTP routes (`src/routes/api/**`, plus one Lovable route)

| Route | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/public/hooks/kpi-source-sync` | POST | header `x-kpi-sync-secret` compared (SHA-256, constant time, `secretsMatch`) with env `KPI_SYNC_SECRET`; shape-checked first (`plausibleSecretHeader`) | Nightly Localo/Metricool history fetch; returns counts, `Cache-Control: no-store` |
| `/api/public/hooks/outbox-sender` | POST (GET → 405) | header `x-cron-secret` vs `public.cron_secrets` row `outbox_sender` (service-role only table); body >1 KB → 413 | Sends queued login emails, staff digests, outbox emails |
| `/lovable/email/transactional/preview` | POST | `Authorization: Bearer` must equal `LOVABLE_API_KEY` | Lovable platform renders email templates (`src/lib/email-templates/registry.ts`) |

### Key RPCs by domain (DB, 29 Oct; D = SECURITY DEFINER, I = INVOKER)

- **Access helpers (D):** `has_role`, `is_manager`, `is_staff`, `my_client_id`, `can_view_client`, `can_view_client_full`, `can_view_client_as`, `can_edit_client`, `can_view_pipeline`, `manages_pipeline`, `can_read_fetched`, `can_view_report`, `can_view_task`, `can_view_action`, `can_manage_finance`, `can_manage_rd`, `can_view_commercials`, `scorecard_can_view`, `is_pipeline_head`, `is_client_am`, `is_launch_am`, `shares_work_with`, `can_read_client_file`/`can_write_client_file`.
- **Admin / access pages:** `access_overview`, `person_access_summary`, `finance_overview`, `hr_staff_overview`, `reactivate_team_member`, `transfer_team_member_work`, `recalc_client_assignments` (no authenticated grant), `log_admin_action`, `check_rate_limit` (service-role only).
- **Launch & onboarding:** `confirm_day0`, `shift_day0`, `day0_readiness`, `activate_client_launch`, `sign_gate`, `refresh_gate_status`, `client_approve_gate`, `override_gate_a_task`, `task_gate_a_locked`, `hold_launch`/`resume_launch`, `cancel_launch`, `close_launch`, `relaunch_client`, `change_plan`, `start_upgrade`, `start_downgrade`, `record_termination_notice`, `withdraw_termination_notice`, `exit_workspace`, `update_exit_item`, `complete_offboarding`, `override_offboarding`, `merge_clients`, `find_client_duplicates`.
- **Commercials / finance:** `commercial_terms_list`, `client_commercials`, `launch_commercials`, `request_terms_change`, `decide_terms_change`, `request_third_party_change`, `who_pays`, `commission_due`, `save_client_payment`, `property_goal_progress`, `void_booking`, `set_plan_tools`.
- **KPIs, sources & reports:** `main_kpi_values`, `all_kpi_values`, `portfolio_main_kpi_values` (I), `source_monthly_agg` (I), `source_profile_monthly` (I), `gbp_profile_names`, `source_profile_names`, `confirm_kpi_mapping`, `review_fetched_kpis`, `approve_fetched_kpis`, `kpi_source_value` (internal), `kpi_achievement` (I), `kpi_target_state`, `kpi_suggest_target`, `approve_kpi_targets`, `targets_due`, `save_pipeline_baseline`, `approve_pipeline_baseline`, `create_monthly_reports`, `refresh_report_kpis`, `combined_monthly_report`, `hotel_scorecard`, `team_scorecard`, `department_scorecards`, `dashboard_pipeline_scores` (I), `portfolio_report_health`, `brand_rollup`.
- **Activity plans & duties:** `save_activity_plan`, `decide_activity_plan`, `activity_workspace`, `update_recurring_task`, `generate_staff_duties`, `blocked_task_reason`, `blocked_workspace`, `resolve_approval_blocker`.
- **Owner portal:** `get_my_launch`, `get_my_kpis`, `my_pipeline_status`, `my_alcor_team`, `get_my_alcor_contact`, `my_documents`, `my_invoices`, `client_approve_task`, `client_request_changes`, `owner_launch_input`, `owner_launch_upload`, `request_pipeline_activation`.
- **Reservations desk:** `rd_associates`, `rd_performance`, `rd_grades`, `rd_pacing`, `rd_week_goal`, `rd_booked`, `rd_property_months`, `create_rd_followup` (I).

### Scheduled jobs (`cron.job`, 29 Oct; cron is UTC, IST = UTC+5:30)

| Job | Cron (UTC) | IST | Calls |
| --- | --- | --- | --- |
| north-star-outbox-sender | `*/5 * * * *` | every 5 min | pg_net POST → outbox-sender hook |
| north-star-kpi-source-sync | `30 20 * * *` | 02:00 daily | pg_net POST → kpi-source-sync hook |
| north-star-staff-duties | `30 1 * * *` | 07:00 daily | `generate_staff_duties()` |
| north-star-targets-due | `30 3 * * *` | 09:00 daily | `notify_targets_due()` |
| north-star-client-reminders | `35 3 * * *` | 09:05 daily | `remind_client_approvals()` |
| north-star-monthly-reports | `40 3 1 * *` | 09:10 on the 1st | `create_monthly_reports()` |
| north-star-report-reminders | `45 3 * * *` | 09:15 daily | `remind_report_deadlines()` |
| north-star-overdue-digest | `30 5,9,12 * * 1-6` | 11:00, 15:00, 18:00 Mon–Sat | `run_overdue_digest()` |
| north-star-blocked-chain | `0 * * * *` | hourly at :30 | `process_stage3_blockers()` |
| north-star-monthly-activity-review | `10 18 * * *` | 23:40 daily | `flag_monthly_activity_missed()` |
| north-star-upgrade-activation | `35 18 * * *` | 00:05 daily | `activate_due_upgrades()` |
| north-star-annual-revision | `45 18 * * *` | 00:15 daily | `run_annual_revisions()` |
| north-star-escalations | `30 3 * * *` | 09:00 — **inactive** | `escalate_overdue_tasks()` |

Retry/idempotency: email rows carry `attempts` (max 3) and `failed_at`; outbox uses `dedupe_key`; digests use `email_skipped` for slot dedupe (`AGENTS.md`); fetched months are unique per mapping and re-fetches only touch `status='fetched'` rows. Both hook jobs target the `project--<id>.lovable.app` host, not the custom domain (cron command, 29 Oct).

## Project structure

| Path | Responsibility |
| --- | --- |
| `src/routes/` | File routes: `auth`, `change-password`, `reset-password`, `no-access`, `_authenticated/*` (41 pages + layout guard `route.tsx`), `api/public/hooks/*`, `lovable/email/*` |
| `src/components/` | Feature components (KPI sections, task board, reports, finance) and `ui/` (shadcn) |
| `src/lib/` | `access.ts` (page map), domain logic + unit tests, `*.functions.ts` (server functions), `*.server.ts` (server-only: email, sources, crypto) |
| `src/integrations/supabase/` | Generated clients (`client.ts` browser, `client.server.ts` service role), `auth-middleware.ts`, `types.ts` (generated) |
| `src/server.ts`, `src/start.ts` | Worker entry with security headers; Start instance with auth attacher, error and CSRF middleware |
| `drizzle/migrations/` | Authoritative SQL migration history 0000–0145 + `meta/_journal.json` |
| `supabase/migrations/` | Older mirror (Lovable timestamped files + copies of 0068–0080); not a full mirror of 0081–0145 |
| `supabase/pending/` | Unapplied drafts, e.g. `s6b_must_change_password_gate.sql` (Q71) |
| `supabase/tests/` | SQL suites (~41 files) + `AGENTS.md` (staged rollback method) |
| `supabase/seed/` | Dated seed SQL for owner decisions (23 Oct) |
| `public/_headers` | Static security headers |

## Operations

- **Environments:** Lovable preview (editor sandbox; auth storage brokered through `previewAuthStorage.ts`) and the published live site (custom domain northstar.alcorgetaways.com). Both use the same Lovable Cloud database (single project id in cron URLs and config) — there is **no separate staging database** (Unresolved whether Lovable offers one for this project).
- **Configuration:** server secrets read via `process.env` (names in `SECURITY.md`); browser gets only `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Deployment:** changes are made in Lovable (or pushed to the connected Git branch) and go live only when published in Lovable; Manu approves publishes (sheet status lines, e.g. Q10 "Published … on Manu's go"). Commands: `bun run build`, `bun run test` (`package.json`).
- **Migrations:** new numbered file in `drizzle/migrations`, applied by Lovable to the shared database (connection `LOVABLE_DB_MIGRATION_URL`, `drizzle.config.ts`). Never edit an applied migration; fix forward. Temporary test runners are created and retired by migration pairs (e.g. 0143/0145).
- **Rollback:** code — republish an earlier Lovable version (do not rewrite pushed Git history). Data/schema — forward-fix migration; no documented backup/restore drill (**Unresolved**: Lovable Cloud backup retention and point-in-time restore).
- **Monitoring:** `console.error` in server entry; `src/lib/lovable-error-reporting.ts`; `kpi_sync_runs`, `cron.job_run_details`, outbox `error`/`attempts` columns, `admin_audit_log`. No external APM or alerting (Proposal: daily check of failed cron runs and outbox failures).
- **Scale limits:** worker invocations bounded (≤12 source fetches per sync run, 25 outbox + 25 digests + 10 login emails per 5-min run); Localo 429 handled with backoff. Data volume is small (71 clients, 44 profiles, 47 active source mappings — COUNT queries 29 Oct).

## Decisions and unknowns

Confirmed (code/DB): RLS everywhere; DB-owned permissions; email master switch off; Gmail connector is the live sender (Approved Q58); forced first-login change in UI + server functions; running IST month never stored; fetched provenance immutable.

| Item | Status | Owner |
| --- | --- | --- |
| `AGENTS.md` and project brief say Hostinger SMTP; code and Q58 say Gmail connector | Contradiction — update `AGENTS.md` | Claude/Lovable, Manu to confirm |
| DB-level `must_change_password` lock (`supabase/pending/s6b_must_change_password_gate.sql`) | Unresolved — needs Manu approval (Q71) | Manu |
| Auth rate limits + CAPTCHA in Lovable Cloud Auth settings | Unresolved — Q1 "Pending verification" | Manu |
| Separate staging DB, backups/PITR | Unresolved | Manu / Lovable |
| `north-star-escalations` job inactive | Unresolved whether intentional | Manu |
| Hooks target `*.lovable.app` host rather than custom domain | Works today; Proposal: confirm it survives domain changes | Claude |
| 70% occupancy data source (Q72 in brief) | Unresolved | Manu |
| zod/vite advisories (DEP-1) | Open | Claude |

# Security — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Evidence: source snapshot `/home/claude/ns_src3`, live DB introspection (29 Oct 2026, read-only), `AGENTS.md`, `supabase/tests/*.sql`, findings register and STAGE 3 sheet export. No secret values appear in this document. This document does not establish regulatory compliance.

## Assets and trust boundaries

- **Protected data:** hotel commercial terms (retainers, commissions, invoices, term changes), hotel performance data before approval, owner and guest personal data (names, emails, phones in `clients`, `profiles`, `booking_guest_contacts`, `rd_followup_contacts`), stored platform credentials (`client_credentials.password_cipher`), staff performance/scorecards, integration tokens and hook secrets.
- **Trusted inputs:** the Postgres database and its functions; server-side environment secrets; pg_cron.
- **Untrusted inputs:** everything from the browser (all users, including staff), uploaded files, responses from Localo and Metricool, calls to the public hook URLs.
- **Relevant threats:** an owner seeing another hotel or unapproved months; staff seeing hotels they are not assigned to; privilege escalation (role change, admin demotion); abuse of public hook endpoints; accidental mass email to owners; leakage of credentials/tokens in logs; account takeover via shared temporary passwords; SECURITY DEFINER functions callable by `anon`.

## Identity and sessions

| Control | Implementation | Evidence |
| --- | --- | --- |
| Identity provider | Supabase Auth, email + password | `src/routes/auth.tsx` |
| Self sign-up | Only during first-admin bootstrap (`setup_required()` true: no admin and ≤1 user); otherwise sign-in only. Accounts are created server-side | `auth.tsx`, `handle_new_user()` |
| Role assignment at creation | Only service-role creations may set role, department, client_id from metadata | `handle_new_user()` (DB) |
| Session in browser | Supabase JS session; in the Lovable editor preview the session is held by a brokered storage | `src/integrations/supabase/client.ts`, `previewAuthStorage.ts` |
| Server function auth | Bearer JWT required and validated (`requireSupabaseAuth`); CSRF middleware on server functions | `src/integrations/supabase/auth-middleware.ts`, `src/start.ts` |
| Forced first-login change | `profiles.must_change_password`: layout guard redirects (fails closed if the flag cannot be read); every protected server function chains `requirePasswordChanged`; flag changeable only by service role (`protect_must_change_password` trigger) | `src/routes/_authenticated/route.tsx`, `src/lib/password.functions.ts`, DB trigger |
| Password rules | Forced change and reset: ≥10 characters, ≤72, must differ from current; current password verified against Auth before change | `src/lib/password-policy.ts`, `password.functions.ts`, `reset-password.tsx` |
| Owner login emails | Held unless `email_sending_enabled` AND `owner_emails_enabled`; no code calls `inviteUserByEmail` / `resetPasswordForEmail` server-side | `login_email_send_allowed`, `src/lib/team.functions.ts` |
| Set-password links | Welcome emails contain a personal one-time recovery link (1 h), never a password; flag cleared only for sessions whose `amr` is recovery/invite/otp/magiclink | `src/lib/login-email.server.ts`, `clearPasswordFlagAfterRecovery` |
| Temporary passwords | New accounts get random 24-char personal passwords (`randomTempPassword`), never stored or emailed. Legacy shared temporary password: not present anywhere in the snapshot; `INITIAL_*` env names are not referenced in code (legacy) | `src/lib/security-rules.ts`, repo grep 29 Oct |
| Deactivation | `banUser`/`unbanUser`; `profiles.status <> 'active'` makes `has_role`/`is_manager`/`is_staff` false, removing all RLS access | `team.functions.ts`, helper functions |
| Recovery | "Forgot password" uses Supabase `resetPasswordForEmail`; sign-in page field still has `minLength={8}` (reset/change enforce 10) | `auth.tsx:160,186` |

Open: 28 profiles still flagged `must_change_password` (COUNT, 29 Oct) — they must complete the change on first sign-in.

## Role model and permission matrix

Roles (`app_role`): admin, management, bd_manager, pipeline_manager, team_member, client (hotel owner/property manager — Approved: hotel managers use the same client view), finance, hr. Page access is defined only in `src/lib/access.ts` (guard + sidebar); data access is enforced by RLS regardless of page.

✓ = allowed; S = scoped (see Data isolation); R = read only; — = no access.

| Capability | admin | management | bd_manager | pipeline_manager / team_member | finance | hr | client |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Management dashboards `/dashboard`, `/review`, `/kpis`, `/kpi-progress` | ✓ | ✓ | dashboard only | dashboard only (S) | — | — | — |
| Hotel list / record `/clients`, `/launches/$id` | ✓ | ✓ | ✓ | S | R (clients, launches) | — | — |
| Create/edit hotels, launches, onboarding, team page | ✓ | ✓ | ✓ | — | — | — | — |
| Delete hotels / reports | ✓ | ✓ | — | — | — | — | — |
| Plans & custom plans `/plans` | ✓ write standard plans | ✓ approve custom | create custom | — | R | — | — |
| Commercial terms changes (request / decide) | ✓ | ✓ | request | — | R (`can_view_commercials`) | — | — |
| Finance: invoices, bookings, sales goals `/finance`, `/sales` | ✓ | ✓ | R sales goals | res-desk head reads bookings/goals | ✓ | — | own invoices via `my_invoices` |
| Pipeline pages `/gbp`, `/social`, `/ota`, `/weekly`, `/pipeline-kpis` | ✓ | ✓ | GBP/Social view (bdView) | own pipelines only | — | — | — |
| Enter KPI data | ✓ | ✓ | — | S (pipeline manager/backup of that hotel pipeline) | — | — | — |
| Review fetched source months | ✓ | ✓ | read | S | — | — | — |
| Approve KPI entries, targets, reports, months | ✓ | ✓ | — | heads propose targets only | — | — | — |
| Owner approvals on tasks/gates | — | — | — | — | — | — | own hotel |
| View own hotel portal `/home`, `/my-launch`, `/my-growth` | ✓ | ✓ | — | — | — | — | own hotel, approved months |
| Scorecards `/scorecard` | ✓ | ✓ | ✓ | S (`scorecard_can_view`) | — | ✓ | — |
| HR `/hr` | ✓ | ✓ | — | — | — | ✓ | — |
| Reservations desk `/reservation-desk`, `/my-performance` | ✓ | ✓ | — | head: whole desk; associates: own logs | billing read | — | — |
| Access admin `/access` | ✓ edit | ✓ view | — | — | — | — | — |
| Invite user | ✓ any role | ✓ non-admin | client role only | — | — | — | — |
| Change role / ban / unban | ✓ (incl. admins) | ✓ non-admin targets only | — | — | — | — | — |
| Set temporary password, import staff/clients, data sync `/data-sync`, login emails, activity settings | ✓ | — | — | — | — | — | — |
| Reveal stored credential | ✓ | ✓ (rate-limited, logged) | — | — | — | — | — |
| Email switches (`app_settings`) | ✓ | ✓ | — | — | — | — | — |
| Admin audit log | R | R | — | — | — | — | — |

Evidence: `src/lib/access.ts`; `admin.functions.ts`, `team.functions.ts`, `credentials.functions.ts`, `login-email.functions.ts`, `kpi-sync.functions.ts`, `staff-import.functions.ts`, `client-import.functions.ts`; `targetChangeError()` in `security-rules.ts`; RLS policies (see `DATABASE.md`). Approved: Access page editing for admin, viewing for management.

## Data isolation rules

- **Owners (client role):** `my_client_id()` = `profiles.client_id`. Owners read their own hotel (and child properties via `parent_client_id`), and only `approved` reports/KPI months (`can_view_report`, `report_visible`, `main_kpi_values` owner branch). Owners never see draft activity plans, recurring tasks, internal notes, commercials of others, or other hotels. Verified by suites `access_rls.sql`, `marketing_roles_q66.sql`, `marketing_visibility_q67.sql` (owner checks via SQL; no live owner session test — known gap).
- **Staff (pipeline_manager, team_member):** hotel access comes only from non-excluded `client_staff_assignments` rows (recomputed from the effective active launch's services by `recalc_client_assignments`; manual adds/exclusions survive) or module primary/backup in `client_module_assignments`. Pipeline membership alone grants no hotel access (`AGENTS.md`). Pipeline pages also require managing/backing up that pipeline (`canAccess`).
- **BD (bd_manager):** all hotels (`can_view_client`, `can_edit_client`), fetched source data (`can_read_fetched`), commercial views; no finance-only tables, no HR, no access admin.
- **Management/admin:** all hotels and approvals. Only admin can grant/remove admin, write standard plans, templates, run imports and data sync.
- **Finance:** commercial tables via `can_manage_finance` / `can_view_commercials` / finance read policies; no pipeline data. **HR:** HR overview and scorecards via gated RPCs (`hr_staff_overview`).
- **Cross-user reporting:** only through gated DEFINER RPCs (`access_overview`, `person_access_summary`, `finance_overview`, `hr_staff_overview`) — client code never queries `auth.users` (`AGENTS.md`).

## RLS and definer-function rules

- RLS enabled on all 111 public tables; `anon` holds no table privileges (DB, 29 Oct). Tables with RLS and no policies (`cron_secrets`, `rate_limits`, staging tables) are service-role only.
- All 253 SECURITY DEFINER functions set `search_path` (0 without, 29 Oct).
- `anon` EXECUTE remains only on: `setup_required()` (bootstrap), pure INVOKER calculators (`kpi_achievement`, `invoice_effective_status`, `q57_review_open`, `q57_can_review`, `_duty_working_on_or_before`, `source_profile_monthly` — the last still runs under RLS, so anon gets no rows), and trigger functions (not callable directly). Risky definer functions found executable by anon on 26 Oct (`generate_staff_duties`, `recalc_client_assignments`) are fixed: `recalc_client_assignments` has no `authenticated`/`anon` grant; `generate_staff_duties` checks `_is_backend_caller()` or manager/head (SEC-F1/F2).
- Cron-only work uses `*_core` functions behind guarded wrappers with `_is_backend_caller()` (Q69, `security_q69.sql`).
- Rules for changes: new DEFINER functions must set `search_path`, check the caller, and `REVOKE EXECUTE … FROM PUBLIC, anon`; run the matching SQL suite (`access_rls`, `pipelines_rls`, `assignments_rls`, `access_pages_rls`, `plans_rls`, `security_q69` …) after policy changes (`AGENTS.md`).

## Secrets and configuration

Names only. Server-side secrets live in Lovable Cloud project secrets and are read with `process.env`; never sent to the browser.

| Name | Used by | Notes |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | server + browser (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) | public by design |
| `SUPABASE_SERVICE_ROLE_KEY` | `src/integrations/supabase/client.server.ts` | bypasses RLS; import only inside server handlers |
| `LOCALO_MCP_TOKEN`, `LOCALO_ORG_ID` | `kpi-source.server.ts`, hook | read-only queries enforced in code (rejects `mutation`) |
| `METRICOOL_API_TOKEN`, `METRICOOL_USER_ID` | `kpi-source.server.ts`, hook | — |
| `KPI_SYNC_SECRET` | `/api/public/hooks/kpi-source-sync` | cron sends the matching value read from `cron_secrets` |
| `cron_secrets.outbox_sender` (DB row) | `/api/public/hooks/outbox-sender` | service-role-only table |
| `LOVABLE_API_KEY`, `GOOGLE_MAIL_API_KEY` | `gmail.server.ts` (active email path), email preview route | Lovable connector gateway |
| `SMTP_USER`, `SMTP_PASSWORD` | `smtp.server.ts` (dormant, not called) | Hostinger path kept, disabled |
| `LOVABLE_SEND_URL` | `src/lib/email-templates/send-email.ts` | Lovable email template path; not the live sender |
| `CREDENTIALS_ENCRYPTION_KEY` | `crypto.server.ts` | AES-GCM key for stored platform passwords |
| `LOVABLE_DB_MIGRATION_URL` | `drizzle.config.ts` | migration connection |
| `INITIAL_*` (legacy) | none in snapshot | shared initial passwords retired; **Proposal:** delete any remaining `INITIAL_*` secrets in Lovable Cloud |

Rotation: no rotation schedule documented (**Unresolved**; owner Manu). Source error messages are redacted of credential values before logging/storing (`redact()` in `kpi-source.server.ts`).

## Input and output handling

- **Validation:** every server function validates input with zod `.strict()` schemas (`src/lib/*.functions.ts`); DB functions and triggers re-validate business rules (Day 0, gates, approvals, evidence). Email addresses validated before send (`gmail.server.ts`).
- **Injection/XSS:** all DB access is via the Supabase client/RPC (parameterised); no raw SQL from the app. React escapes output; the only `dangerouslySetInnerHTML` is the shadcn chart style block (`src/components/ui/chart.tsx`). Localo calls only allow `query` operations.
- **Uploads:** private bucket `client-files`, 15 MB limit, path-based read/write checks (`can_read_client_file`, `can_write_client_file`). **No MIME allowlist** at bucket level (open, noted in sheet Q10 status as a manual Lovable Cloud step).
- **Rate limits:** app-level `check_rate_limit` (service role) — credential reveal 20/h per user, owner invite/resend 10/h, launch events 60/h. Hook endpoints reject malformed secrets before any DB read and oversize bodies (outbox, 1 KB). **Auth-level rate limits and CAPTCHA:** not verifiable from code — Q1 still "Pending verification / Waiting on you" (Lovable Cloud → Auth settings).
- **Admin audit:** `log_admin_action` (service role, explicit actor) records invites, role changes, bans, password events, imports, credential saves/reveals; `admin_audit_trigger` audits `app_settings`, `client_launches`, `monthly_reports`; `admin_audit_log` is management read-only.

## Hook endpoint protection

| Endpoint | Protection |
| --- | --- |
| `POST /api/public/hooks/kpi-source-sync` | `x-kpi-sync-secret` header: shape check (16–256 printable chars) then constant-time SHA-256 compare with `KPI_SYNC_SECRET`; 401 otherwise; no-store response |
| `POST /api/public/hooks/outbox-sender` | GET → 405; body >1 KB → 413; `x-cron-secret` shape check, then constant-time compare with `cron_secrets.outbox_sender`; respects email switches |
| `POST /lovable/email/transactional/preview` | Bearer must equal `LOVABLE_API_KEY` (plain string compare — **Proposal:** use `secretsMatch`) |

## Email master switch

- `app_settings.email_sending_enabled` = **false** and `owner_emails_enabled` = **false** (DB, 29 Oct). With the main switch off the outbox worker returns `paused` without sending anything (login emails included — `loginEmailAction()`).
- Owner monthly report emails need both switches on (Approved Q59); red-score alerts (Approved Q61) and other outbox kinds are queued but `held` until released.
- **Fixed 31 Oct — held owner invite starvation:** service-role-only `pending_login_emails()` filters switch-ineligible rows before the ten-row limit. Staff emails can progress while owner emails remain off; held rows are neither mutated nor discarded. `sendLoginEmailRow` still rechecks the gate before making a recovery link. Regression: `login_email_queue_q80.sql` and `login-email-queue.test.ts`; no email sending is needed to verify this.
- Live sender: Gmail via Lovable connector, "Alcor North Star" on alcorgetaways.com (Approved Q58, `gmail.server.ts`). `AGENTS.md` still names Hostinger SMTP — outdated.
- Only admin can send login emails or test emails; only managers can flip switches (`app_settings_write`).

## Privacy

- **Collected:** staff profile (name, work email, mobile, department, joined date); hotel/owner contact details and policies; guest contact details for bookings; reservation-desk lead names/phones; platform logins for managed accounts; KPI and financial data.
- **Separation:** guest and lead contacts are in separate tables with finance / follow-up-owner-only access (`booking_guest_contacts`, `rd_followup_contacts`).
- **Retention/deletion:** bookings cannot be hard-deleted (void instead); launches are closed, not deleted; no retention schedule or data-subject deletion process is documented (**Unresolved**).
- **Logging redaction:** never log passwords, tokens, recovery links, credential plaintext; SMTP credentials never logged (`smtp.server.ts` comment); source errors redacted. Gmail send failures log the gateway response body (`gmail.server.ts`) — **Proposal:** confirm it cannot contain recipient data beyond the address.
- Docs and exports must not include owner personal emails/phones (writing rule).

## Security headers

`src/server.ts` (`SECURITY_HEADERS`) adds to every response: HSTS (1 year, subdomains), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/microphone/geolocation off), and a CSP (`default-src 'self'`; scripts `'self' 'unsafe-inline'`; connect to `*.supabase.co`, `wss://*.supabase.co`, `*.lovable.app`; `frame-ancestors 'none'`). `public/_headers` carries the same first five headers but **no CSP** — `AGENTS.md` says keep both in sync (Unresolved whether the static file needs CSP).

## Dependencies and deployment

- Dependency advisories (DEP-1): zod resolved at 3.25.76 and 4.6.5 (<4.6.6 memory-exhaustion advisory on oversized collections); vite 8.2.0 launch-editor issue (dev only). Open.
- Environments: Lovable preview and live share one database (see `ARCHITECTURE.md`) — preview testing touches live data; tests use staged rollback suites. Publishing, sending, owner sessions and password/account changes need Manu's approval (`roadmap.md` QA notes).
- Security-sensitive changes: Claude/Lovable prepare; Manu approves publish and any DB-level auth change.

## 26 Oct audit outcome

| ID | Finding | Outcome (29 Oct check) |
| --- | --- | --- |
| SEC-F1 | `generate_staff_duties` executable by anon, guard skipped when uid null | Fixed: anon/authenticated guard via `_is_backend_caller()` / manager / head (function body) |
| SEC-F2 | `recalc_client_assignments` executable by anyone | Fixed: no anon or authenticated EXECUTE (pg_proc) |
| SEC-F3 | Shared temporary passwords; flag not DB-enforced | New accounts use random personal passwords + set-password link; DB lock drafted, not applied (Q71) |
| SEC-F4 | `rd_*`, `kpi_prev_actual`, `kpi_target_state` lacked caller checks | Fixed via `_rd_caller_ok` / `_kpi_caller_ok` wrappers over `*_core` (core functions not granted) |
| SEC-F5 | Management could demote/ban admins | Fixed: `targetChangeError()` |
| SEC-F6..F12 | Email switch bypass on login emails, reset min length, hook timing compare, invite origin, notification spoofing, status not checked, anon helper functions | Fix sent (S3, S7); spot-checked 29 Oct in code/DB: switch-gated login emails, 10-char reset, `secretsMatch`, `LOGIN_URL`, `notif insert` policy (`shares_work_with`), `status='active'` in helpers, anon revokes |
| — | RLS on every table, anon no table grants, definer search_path | Verified 29 Oct |

## Open items

| Item | Owner | Status |
| --- | --- | --- |
| Q71 — apply DB-level `must_change_password` lock (`supabase/pending/s6b_must_change_password_gate.sql`: helpers return false while flagged) | Manu approval | Prepared, not applied |
| Q1 — Auth rate limits (~30 sign-ins / 5 min per address suggested) and CAPTCHA (Cloudflare Turnstile site key) in Lovable Cloud Auth | Manu | Pending verification |
| Upload MIME allowlist on `client-files` | Manu (Lovable Cloud) | Open |
| zod ≥4.6.6 / vite advisory (DEP-1) | Claude | Open |
| CSP missing from `public/_headers`; preview route plain compare | Claude | Proposal |
| Secret rotation schedule; delete legacy `INITIAL_*` secrets if present | Manu | Unresolved |
| Live owner-session test of isolation (currently SQL-only) | Manu to approve a test owner session | Open |
| `AGENTS.md` email statement outdated (Hostinger vs Gmail) | Claude | Open |
| Owner login invites (`ensureClientLogin` on Day 0, `resendClientInvite`) send via Supabase `inviteUserByEmail` / `resetPasswordForEmail` directly, bypassing `email_sending_enabled` and `owner_emails_enabled`; `auth.users` shows 4 invites 26–28 Oct (one test hotel, three test-looking hotels) | Claude/Lovable | **Fixed 29 Oct** — owner logins now use `auth.admin.createUser` (personal random temporary password + `must_change_password`); the role insert queues a `login_emails` row, and resend queues a `manual` row. `sendLoginEmailRow` checks `login_email_send_allowed` (main switch, plus `owner_emails_enabled` for owners) before any link is made. Staff `/team` invites already used `createUser`. The 4 existing users were left unchanged. Tests: `src/lib/owner-invite.test.ts`, `supabase/tests/owner_invite_hold_q79.sql` (6/6) |

## Incident and approval boundaries

- Claude/agents must not: publish, flip email switches, send emails to owners, sign in as owners, change passwords/roles/accounts, apply `supabase/pending` drafts, or run DML/DDL against live data without Manu's explicit approval (roadmap QA rules; sheet status lines).
- Suspected exposure: (1) admin bans affected accounts (`banUser`) — status change removes RLS access immediately; (2) rotate the affected secret in Lovable Cloud (`KPI_SYNC_SECRET`/`cron_secrets` together, connector keys, `CREDENTIALS_ENCRYPTION_KEY` requires re-encrypting stored credentials); (3) keep `email_sending_enabled` off; (4) review `admin_audit_log`, `credential_access_log`, `kpi_sync_runs`, `cron.job_run_details`; (5) record the incident and fix in `findings-register.md`. No formal incident-response owner or notification policy is documented (**Unresolved**).

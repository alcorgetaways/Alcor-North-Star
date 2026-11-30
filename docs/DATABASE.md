# Database — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Evidence: read-only introspection of the live Lovable Cloud database on 29 Oct 2026 (`information_schema`, `pg_catalog`, `pg_policies`, `cron.job`, `storage.buckets`; COUNT(*) only on business tables), `drizzle/migrations/0000–0145`, `AGENTS.md`, `supabase/tests/*.sql`. Types: `!` = NOT NULL. FK suffixes: (c) cascade, (n) set null, (r) restrict, none = no action.

## Storage model

- **Provider:** Supabase Postgres via Lovable Cloud (see `ARCHITECTURE.md`). Extensions: pg_cron, pg_net, pgcrypto, uuid-ossp, supabase_vault, pg_stat_statements.
- **Ownership model:** single organisation (Alcor Getaways) with per-hotel tenancy. The tenant key is `clients.id`; staff reach hotels through `client_staff_assignments`/module assignments, owners through `profiles.client_id`.
- **Size (29 Oct):** 111 public tables (all RLS-enabled), 298 public functions (253 SECURITY DEFINER, 45 INVOKER), 117 non-internal triggers, 13 cron jobs; 71 clients, 44 profiles, 47 active source mappings, 105 KPI definitions.
- **Data classification:** Personal — profiles, owner contacts on `clients`, guest contacts (`booking_guest_contacts`), lead contacts (`rd_followup_contacts`). Sensitive — `client_credentials.password_cipher` (AES-GCM), `cron_secrets`, `rate_limits`, `admin_audit_log`. Commercial — plans, launches, invoices, term changes. Client-visible after approval — reports, KPI values.

## Authentication flow

1. `auth.users` row created by the server (`inviteUser`, `importStaff`, `ensureClientLogin` via service role) or, only when `setup_required()` is true (no admin and ≤1 user), by first-admin sign-up on `/auth`.
2. Trigger `on_auth_user_created` → `handle_new_user()` (DEFINER) inserts `profiles` (id, full_name, email, mobile; `department` and `client_id` only when the caller is service_role) and, for service_role creations, the role from user metadata into `user_roles`; first setup user becomes `admin`.
3. Trigger `queue_login_email_for_new_user` on `user_roles` queues a `login_emails` row (personal recovery link generated at send time; no password stored — `src/lib/login-email.server.ts`).
4. `profiles.must_change_password` (bool!, 28 profiles flagged on 29 Oct) can only be changed by service_role (`protect_must_change_password` trigger). The UI guard and `requirePasswordChanged` middleware block flagged users; DB-level helper lock is drafted, not applied (`supabase/pending/s6b_must_change_password_gate.sql`, Q71).
5. `profiles.status` must be `active` for `has_role`, `is_manager`, `is_staff` to return true, so deactivated/banned accounts lose all RLS access.
6. `user_roles(id, user_id→auth.users (c), role app_role!)`; `guard_last_admin` trigger prevents removing the last admin. `app_role` = admin | management | bd_manager | pipeline_manager | team_member | client | finance | hr.

Enums: `report_status` draft|submitted|review|approved; `doc_status` pending|uploaded|verified|rejected; `action_status` not_started|in_progress|completed|delayed|dropped; `action_priority` critical|high|medium|low.

## Core entity diagram

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "id"
  AUTH_USERS ||--o{ USER_ROLES : "user_id"
  AUTH_USERS ||--o{ NOTIFICATIONS : "user_id"
  CLIENTS ||--o{ PROFILES : "client_id (owner)"
  CLIENTS ||--o{ CLIENTS : "parent_client_id"
  CLIENTS ||--o{ CLIENT_PIPELINES : "client_id"
  PIPELINES ||--o{ CLIENT_PIPELINES : "pipeline_id"
  PIPELINES ||--o{ KPI_DEFINITIONS : "pipeline_id"
  PLANS ||--o{ PLAN_VERSIONS : "plan_id"
  PLAN_VERSIONS ||--o{ PLAN_SERVICES : "plan_version_id"
  PLAN_VERSIONS ||--o{ CUSTOM_PLANS : "base_plan_version_id"
  CLIENTS ||--o{ CLIENT_LAUNCHES : "client_id"
  PLANS ||--o{ CLIENT_LAUNCHES : "plan_id"
  PLAN_VERSIONS ||--o{ CLIENT_LAUNCHES : "plan_version_id"
  CUSTOM_PLANS ||--o{ CLIENT_LAUNCHES : "custom_plan_id"
  CLIENT_LAUNCHES ||--o{ CLIENT_TASKS : "launch_id"
  CLIENT_LAUNCHES ||--o{ CLIENT_GATES : "launch_id"
  PROFILES ||--o{ CLIENT_TASKS : "assignee_id / backup_id"
  CLIENTS ||--o{ CLIENT_STAFF_ASSIGNMENTS : "client_id"
  PROFILES ||--o{ CLIENT_STAFF_ASSIGNMENTS : "user_id"
  PIPELINES ||--o{ CLIENT_STAFF_ASSIGNMENTS : "pipeline_id"
  CLIENT_PIPELINES ||--o{ KPI_SOURCE_MAPPINGS : "client_pipeline_id"
  KPI_SOURCE_MAPPINGS ||--o{ KPI_FETCHED_VALUES : "mapping_id"
  CLIENT_PIPELINES ||--o{ KPI_FETCHED_VALUES : "client_pipeline_id"
  CLIENT_PIPELINES ||--o{ MONTHLY_REPORTS : "client_pipeline_id"
  MONTHLY_REPORTS ||--o{ KPI_ENTRIES : "report_id"
  KPI_DEFINITIONS ||--o{ KPI_ENTRIES : "kpi_definition_id"
  CLIENT_PIPELINES ||--o{ ACTIVITY_PLANS : "client_pipeline_id"
  ACTIVITY_PLANS ||--o{ RECURRING_TASKS : "plan_id"
  CLIENTS ||--o{ ACTION_ITEMS : "client_id"
  PROFILES ||--o{ ACTION_ITEMS : "responsible_id"
  CLIENTS ||--o{ CLIENT_MESSAGE_OUTBOX : "client_id"
```

## Tables by domain

RLS summary uses the helper names defined under **Key helper functions**. All policies apply to role `authenticated`; `anon` has no table grants (0 rows in `role_table_grants`, 29 Oct). `authenticated` holds table-level SELECT/INSERT/UPDATE/DELETE grants; RLS is what restricts them.

### Identity, settings and audit

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| profiles | One row per auth user | id uuid!, full_name!, email, mobile, department, status!, client_id, must_change_password bool!, launch_roles text[]!, email_task_reminders bool! | id→auth.users (c); client_id→clients (n) | self read/update (`guard_profile_self_update`); staff read if no client or `can_view_client`; `is_manager` write |
| user_roles | Role grants | user_id!, role app_role! | user_id→auth.users (c) | self read; staff read; admin write |
| app_settings | Key/value switches | key!, value jsonb! | — | staff read; `is_manager` write; audited by `admin_audit_trigger`. Keys: `email_sending_enabled`=false, `owner_emails_enabled`=false, `report_deadline_day`=5, `scorecard_weights` {kpi 50, launch 20, on_time 20, red_actions 10} |
| admin_audit_log | Privileged action log | actor, action!, target_type, target_id, outcome!, details jsonb! | — | `is_manager` read only; writes via `log_admin_action` (service role) |
| rate_limits | Sliding-window counters | key!, created_at! | — | no policies (service role only via `check_rate_limit`) |
| cron_secrets | Hook shared secrets | name!, secret! | — | no policies (service role only) |
| login_emails | Welcome/set-password email queue | user_id!, to_address!, attempts!, sent_at, failed_at, error | — | admin read |
| notifications | In-app notifications | user_id!, title!, body, link, kind!, read_at | user_id→auth.users (c) | own read/update; staff insert for self, managers or `shares_work_with` |
| credential_access_log | Who revealed which credential | credential_id!, user_id! | →client_credentials (c) | insert own; `is_manager` read |
| _q31_test_stage, _q69_suites, q48_test_stage | Locked staging for SQL suites | name, script | — | RLS on, no policies |

### Clients and hotel profile

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| clients | Hotel (tenant) | hotel_name!, client_code, status!, onboarding_status!/stage!, service_model!, is_test!, is_demo!, is_internal!, parent_client_id, bd_owner_id, account_manager_id, contact/policy fields, extra_fields jsonb! | parent_client_id→clients; bd_owner_id, account_manager_id→profiles | read `can_view_client` (+finance read); insert/update `can_edit_client`; delete `is_manager`. Triggers `demo_implies_test`, `client_code_assign` |
| client_merges | Duplicate merge record (undoable) | survivor_id!, merged_id!, field_choices, moved | →clients | `is_manager` read |
| room_categories | Room types and rates | client_id!, name!, rack_rate, selling_rate | →clients (c) | read `can_view_client`; write `can_edit_client` |
| client_assets, documents, client_checklist_items | Files, documents, onboarding checklist | client_id!, status, file_path | →clients (c) | read `can_view_client_full`; write `can_edit_client` |
| client_social_accounts | Social handles and access status | platform!, access_* bools | →clients (c) | staff + `can_view_client` read; `can_edit_client` write |
| client_credentials | Platform logins | platform!, username, password_cipher (AES-GCM) | →clients (c) | `can_edit_client` read/write; reveal only via server fn |
| internal_notes | Staff notes per hotel | author_id!, category!, body! | →clients (c) | read `can_view_client_full`; insert own; delete author or manager |
| client_review_items | Data-gap/contract flags | kind!, message!, status! | →clients (c) | `can_view_commercials` or AM read; `is_manager` resolve |
| onboarding_audit_log | Field-level change log | field, previous_value, new_value | →clients (c) | read `can_view_client_full`; insert own + `can_edit_client` |
| client_questions, client_question_replies | Owner ↔ staff Q&A | subject!, body!, status!, pipeline_id, client_pipeline_id | →clients (c), →pipelines (n) | owner of hotel or `can_view_client`; staff update |
| imported_issues | Issues imported from old sheets | issue_no!, issue!, candidate_client_ids, action_item_id | →clients, profiles, action_items | manager, owner_id, or staff with `can_view_client` |
| report_history | Imported historical report log | source_name!, month!, status! | →clients | manager or staff `can_view_client` |

### Pipelines, people and assignments

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| pipelines | The service pipelines | code!, name!, default_weight!, active!, client_facing! | — | staff or owner read; manager write. Codes: gbp, website_seo, influencer, social_media, performance_marketing, email_marketing, whatsapp, marketing_funnel, ota (client-facing); corporate_comms, business_development, reservations_desk (internal); b2b inactive |
| client_pipelines | A hotel's subscribed pipeline (KPI history anchor; never deleted, ended instead) | client_id!, pipeline_id!, manager_id, backup_manager_id, start_date, status!, weight! | →clients (c), →pipelines (c), managers→profiles (n) | read own hotel or `can_view_pipeline`; write `can_edit_client` |
| pipeline_members | Staff membership (head/team_member) + backup | user_id!, pipeline_id!, role!, active!, backup_id | →profiles (c), →pipelines (c) | staff read; manager all; head insert/update/delete |
| client_staff_assignments | Which staff see which hotel+pipeline (recomputed by `recalc_client_assignments`; manual rows and exclusions survive) | client_id!, user_id!, pipeline_id!, role!, source!, excluded!, matched_service, source_launch_id | →clients/profiles/pipelines (c), →client_launches (n) | own rows or `can_view_client`; writes via server fns/RPC only |
| client_module_assignments | Launch module owner + backup (AM etc.) | launch_id!, module_code!, primary_user_id, backup_user_id | →client_launches (c), →launch_modules | staff + `can_view_client` read; `can_edit_client` write |
| pipeline_vendors | External vendors per pipeline | name! | →pipelines (c) | staff read; manager/head write |
| pipeline_activation_requests | Owner asks to switch on a pipeline | client_id!, user_id!, pipeline_id!, status!, follow_up_due | →clients (c) | owner inserts own; BD/manager/head update |

### Plans and commercials

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| plans | Standard plans (GMB SEO, Start, Grow, Scale) | code!, name!, fee_inr (monthly retainer), quarterly_fee_inr (legacy, `plans_fee_sync`), duration_weeks!, lock_gate_code!, final_gate_code! | — | staff/owner/finance read; admin write |
| plan_versions | Versioned terms | plan_id!, version!, status!, effective_from!, monthly_retainer_inr!, notice_days!, min_term_months!, annual_revision_pct! | →plans | staff/owner/finance read; admin write |
| plan_services | Services per version | plan_version_id!, service_name!, pipeline_code, included! | →plan_versions | as plan_versions |
| plan_modules, plan_task_carryover | Plan↔module windows; task carry-over on plan change | — | →plans (c) | staff read; admin write |
| addons_catalogue | Add-ons | code!, price_inr, billing! | — | staff/owner/finance read; admin write |
| custom_plans, custom_plan_services | Client-specific plans; `approval_status` trigger-managed | base_plan_version_id!, approval_status!, commission_* | →plan_versions | read `can_view_commercials`; insert BD/manager; update manager or creator until approved |
| client_launches | One engagement of a hotel on a plan; holds the commercial terms snapshot (single source of truth) | client_id!, plan_id!, plan_version_id, custom_plan_id, status!, day0_date, launch_date, retainer_inr, commission_*_pct, contract_*, notice_*, exit_date, upgraded_from_launch_id, previous_launch_id, change_kind, on_hold_since | →clients (c), plans, plan_versions, custom_plans, closing_reasons, profiles | read `can_view_client` (+finance); insert `can_edit_client`; update only while draft/awaiting_day0 (later changes via RPCs). Triggers `day0_guard`, `client_launch_snapshot` |
| commercial_term_changes | Requested/decided term changes | old_terms!, new_terms!, status!, requested_by! | →client_launches, clients | `can_view_commercials` read; RPC writes |
| launch_recurring_fees | Recurring add-on fees (count to MRR) | monthly_inr!, starts_on!, ends_on | →client_launches (c) | `can_view_commercials` |
| closing_reasons | Exit reason codes | code!, is_churn! | — | staff read |
| invoices | Client invoices | invoice_no!, amount_inr!, due_on!, status!, paid_amount_inr! | →clients, client_launches | `can_manage_finance` read/insert/update |
| client_payments | Monthly payment status | billing_month!, amount_inr, utr_number, evidence_path | →clients, recorded_by→auth.users | `can_view_client_full` read; `save_client_payment` RPC |
| bd_targets | BD targets | bd_user_id!, kind!, target_value! | →profiles | manager write; manager/BD/self read |
| sales_goals | FY revenue goals | scope!, subject_key!, fy!, month_no!, goal_inr! | — | finance write; finance, res-desk head, BD read |
| bookings, booking_guest_contacts | Bookings ledger; guest phone/email split out | client_id!, deal_inr!, stay_month!, status!, voided_at; guest_phone, guest_email | →clients; contacts→bookings (r) | finance (bookings also res-desk head read); `block_hard_delete` trigger, void via `void_booking` |

### Launch, onboarding and exits

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| launch_phases, launch_modules | Phase and module catalogue | code!, phase_code, gate_code!, owner_role! | modules→launch_phases | staff read (modules also owners); admin write |
| checklist_templates, checklist_template_plans | Launch task templates per plan | plan_id!, module_code!, code!, week_start!, week_due!, gate_code, requires_client_approval!, evidence_required!, superseded_by | →plans (c), launch_modules | staff read; admin write |
| gate_criteria | Gate A–D criteria per plan | gate_code!, due_week!, signer_role!, rule!, criterion! | →plans (c) | staff read; admin write |
| client_tasks | Generated launch/exit tasks (scored) | launch_id!, module_code!, due_date!, status!, assignee_id, backup_id, evidence_url, client_approval_*, escalation_level!, blocked_since, gate_a_override_*, exit_* | →client_launches (c), clients (c), checklist_templates (n), profiles (n) | read `can_view_task`; update manager, assignee, backup or launch AM. Triggers `client_task_guard`, `gate_a_lock_guard`, `enforce_task_evidence` |
| client_gates | Gate sign-offs | gate_code!, due_date!, status!, signed_by, client_approved_at | →client_launches (c) | staff + `can_view_client` read; writes via `sign_gate`/`client_approve_gate` |
| historical_launch_tasks | Read-only imported completed checklists (not scored) | launch_id!, template_id!, status! | →client_launches, checklist_templates | staff with full view or module assignment |
| task_activity, launch_events | Task status history; launch event log | action!, from_status, to_status / kind!, details | →client_tasks (c) / →client_launches (c) | follow task/launch visibility; insert own |
| task_approval_blockers | Tasks waiting on owner approval | task_kind!, task_id!, reason!, impact!, blocked_since! | →clients, pipelines | `blocker_can_manage`; owners only after first reminder |
| prelaunch_work_history | Work done before launch | work_date!, description!, entered_by! | →clients, pipelines, profiles | staff with `can_view_client`; not clients |
| onboarding_checklist_templates, offboarding_templates, exit_checklist_items | Onboarding / offboarding / exit templates (custom-base inheritance) | stage!, owner_side!, anchor!, offset_days! | →plans, custom_plans | staff read; admin write |

### KPIs, sources and reports

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| kpi_definitions | KPI catalogue per pipeline | pipeline_id!, name!, kpi_type!, direction!, source_key, is_main!, main_position, main_group, counts_toward_score!, controllable! | →pipelines (c) | staff or owner read; manager write |
| client_kpi_targets | Monthly targets per hotel pipeline | client_pipeline_id!, kpi_definition_id!, month, target!, status!, proposed_by, approved_by | →client_pipelines (c), kpi_definitions (c) | read `can_view_pipeline` or own hotel; heads propose/revise provisional; manager approve (`kpi_target_guard`) |
| department_kpi_targets, department_month_entries | Department-level targets and monthly counts | pipeline_id!, month!, target! | →pipelines | manager or pipeline head |
| pipeline_baselines | Pre-Alcor baseline (unscored) | values jsonb!, status! | →client_pipelines | manager, pipeline manager, or owner when approved |
| kpi_source_mappings | Confirmed link: Localo/Metricool profile → client_pipeline (several GBP listings allowed per pipeline; unique per source+external_id) | source!, external_id!, external_name!, client_pipeline_id!, confirmed_by!, active! | →client_pipelines | admin read; names to staff via `gbp_profile_names()`/`source_profile_names()` |
| kpi_fetched_values | Monthly values fetched from a source | mapping_id!, client_pipeline_id!, month!, source!, fetched_values jsonb!, raw_data jsonb! (incl. `period` before_alcor/alcor, `previous_fetch`), corrected_values, status!, is_partial!, confirmed_*, approved_* | →kpi_source_mappings, client_pipelines | read `is_manager`/`manages_pipeline` or `can_read_fetched`; writes server/RPC only. Triggers `fetched_no_running_month`, `q57_fetched_identity_guard`, `kpi_source_changed` |
| kpi_fetched_extras | Extra Localo keys (additive only) | fetched_value_id!, extra_values jsonb! | →kpi_fetched_values (c) | follows parent row; `kpi_extras_additive` |
| kpi_source_history | Review/correct/approve audit | action!, before_values, after_values | →kpi_fetched_values | manager or pipeline manager |
| kpi_sync_runs | Sync log per mapping/month | source!, month, status!, detail | →kpi_source_mappings | admin read |
| gbp_kpi_entries, social_kpi_entries, pipeline_kpi_entries, weekly_kpi_entries, ota_records | Manual KPI entry per pipeline (weekly ads entries prorated by days) | client_pipeline_id!, month!/week_start!, metrics, status!, approved_*, is_demo! | →clients (c), client_pipelines (c) | read `can_view_pipeline`; write manager or `manages_pipeline` (GBP/social also `is_staff`); `kpi_approval_guard` |
| gbp_monthly_goals, gbp_reports, nap_audits | GBP goals, uploaded reports, NAP audits | month, target_*, file_path | →client_pipelines (c) / →monthly_reports (c) | pipeline visibility; reports also own hotel |
| monthly_reports | Monthly pipeline report per hotel | client_id!, client_pipeline_id!, month!, status report_status!, due_date, submitted_at, approved_*, am_review_comment, no_data_reason, is_demo! | →clients (c), client_pipelines (c) | read `can_view_report` (owners: approved only); insert manager/pipeline manager; update manager, or pipeline manager while draft/submitted; AM review fields (`q52_*` guards); delete manager |
| kpi_entries | KPI lines in a report | report_id!, kpi_definition_id!, target, actual, achievement_pct, red_reason, corrective_action, action_item_id | →monthly_reports (c), kpi_definitions (c), action_items (n) | read `report_visible`; write `report_editable`; `kpi_entry_compute` |

### Activity plans, duties and actions

| Table | Purpose | Key columns | FKs | RLS |
| --- | --- | --- | --- | --- |
| activity_types, activity_holidays | Activity catalogue; holiday calendar | name!, active! / day!, name! | →pipelines | staff or client read |
| activity_plans, activity_items | Versioned monthly activity plan and items | client_pipeline_id!, month!, version!, family_id!, status! / publish_on!, owner_id!, backup_id! | →client_pipelines; items→profiles | `activity_can_read`; owners never see drafts |
| recurring_tasks, activity_task_history | Tasks generated from plans and duties; history | due_date!, original_due_date!, owner_id!, backup_id!, status!, escalation_level! | →activity_plans, activity_items, profiles | `activity_can_read`, not clients; writes via `update_recurring_task` |
| staff_duty_templates | Recurring staff duties | pipeline_id!, anchor_client_pipeline_id!, owner_id!, frequency!, month_days int[] | →pipelines, client_pipelines, profiles | not clients; manager/admin/head write |
| action_items | Action tracker | client_id!, pipeline_id, issue!, responsible_id, priority!, due_date, status!, evidence_url, completed_at/by (trigger-only) | →clients (c), pipelines (n), profiles (n) | read/write `can_view_action`; `action_completion_stamp` |
| influencer_programs | Owner-approved influencer contract and goals | launch_id!, status!, goals jsonb!, approved_* | →clients, client_launches | `can_view_client`; writes via RPC |

### Reservations desk

| Table | Purpose | RLS |
| --- | --- | --- |
| rd_daily_logs | Associate daily activity (leads, dials, connects, check-ins) | own or `can_manage_rd`; insert own if `is_rd_associate` |
| rd_followups, rd_followup_actions, rd_followup_contacts | Lead follow-ups; actions; lead name/phone split out | own or `can_manage_rd` |
| rd_person_goals, rd_week_goal_overrides | Yearly / weekly goals | own read; `can_manage_rd` write |
| rd_property_billing | Direct vs OTA billed per property month | `can_manage_rd` or `can_manage_finance` |
| rd_call_handling | Weekly call slots | `can_manage_rd` |

### Outbound messaging

| Table | Purpose | Key columns | RLS |
| --- | --- | --- | --- |
| client_message_outbox | Email queue (reports, reminders, blockers, activation requests) | client_id!, channel!, kind!, to_address, cc_addresses text[]!, held!, attempts!, sent_at, failed_at, dedupe_key | `is_manager` read only |
| staff_digest_outbox | Personal task digests | user_id!, slot_at!, items jsonb!, held!, email_skipped | own read |
| login_emails | See Identity | — | admin read |

## Key helper functions

All are SECURITY DEFINER with `SET search_path = public` unless marked INVOKER (pg_proc, 29 Oct).

| Function | Rule |
| --- | --- |
| `has_role(uid, role)` | role row exists **and** `profiles.status = 'active'` |
| `is_manager(uid)` | active admin or management |
| `is_staff(uid)` | active admin/management/bd_manager/pipeline_manager/team_member (finance, hr, client are not "staff") |
| `my_client_id()` | `profiles.client_id` of the caller (owner's hotel) |
| `can_view_client(id)` | manager, BD, own hotel, child of own hotel (`parent_client_id`), hotel AM, non-excluded `client_staff_assignments` row, or module primary/backup |
| `can_view_client_full(id)` | staff and (manager, BD or AM) |
| `can_edit_client(id)` | manager or BD |
| `can_view_pipeline(cp)` | staff and (non-excluded assignment for that hotel+pipeline, or `can_view_client_full`) |
| `manages_pipeline(cp)` | caller is `client_pipelines.manager_id` or `backup_manager_id` |
| `can_read_fetched(cp)` | BD, or staff with a non-excluded assignment for that hotel+pipeline |
| `can_view_report(client, cp, status)` | owner of the hotel → only `approved`; otherwise `can_view_pipeline` |
| `is_real_client(id)` | not `is_test` and not `is_demo` (mirrors `isRealClient` in code) |
| `kpi_source_value(cp, month, key, avg)` | internal (no authenticated grant): value from **approved**, non-partial fetched rows, excluding `raw_data.period = 'before_alcor'`; flow metrics summed across profiles; review counts month-minus-previous per mapping (Q70) |
| `source_monthly_agg(source, from, to)` | INVOKER — monthly per-pipeline aggregate of fetched+extras+corrections (non-partial), under the caller's RLS |
| `source_profile_monthly(...)` | INVOKER — per-profile monthly rows for `src/lib/source-analytics.ts` |
| `main_kpi_values(cp, month)` / `all_kpi_values` | "Main KPIs" then "All KPIs" (Q83); returns nothing unless owner of that hotel or `can_view_pipeline` |
| `portfolio_main_kpi_values(month)` | INVOKER portfolio sum of additive metrics |
| `kpi_achievement(direction, target, actual)` | INVOKER; the only place scoring edge cases live |
| `check_rate_limit`, `log_admin_action` | service role only |
| `pending_login_emails()` | service role only, read-only: pending/nonfailed rows with attempts <3 and `login_email_send_allowed(user_id)`, ordered by created_at/id, LIMIT 10 after eligibility; held rows unchanged |
| `_is_backend_caller()` | true only for cron/service context (no uid, not anon/authenticated); used by `*_core` wrappers (Q69) |
| `setup_required()` | first-admin bootstrap check (only DEFINER function executable by anon besides trigger functions) |

## Storage buckets

| Bucket | Public | Limit | Policies (`storage.objects`) |
| --- | --- | --- | --- |
| client-files | No | 15 MB per file; no MIME allowlist | read `can_read_client_file(name)`; insert `can_write_client_file(name)`; update manager or BD; delete manager |

Used by evidence uploads, payment screenshots, notice files, influencer contracts, proposals (`src/lib/evidence.ts`, `TaskSheet.tsx`, `CommercialsSection.tsx`, `InfluencerPrograms.tsx`, `proposal-pdf.ts`).

## Relationships and delete behaviour

- A client has many `client_pipelines`, `client_launches` (one effective active), tasks, reports, documents; most child rows cascade on client delete. Deleting clients is manager-only and rare; launches are closed, not deleted.
- `client_pipelines` are never deleted — dropped services become `status = 'ended'` so KPI history survives (`AGENTS.md`).
- Upgrades/downgrades are new `proposed` launches linked by `upgraded_from_launch_id`, switched by `activate_due_upgrades` on the IST start date.
- Source chain: `client_pipelines` → `kpi_source_mappings` → `kpi_fetched_values` (no cascade) → `kpi_fetched_extras` (cascade) / `kpi_source_history`.
- Bookings cannot be hard-deleted (`block_hard_delete`); guest contacts restrict delete.

## Queries and indexes

Key read paths: hotel dashboard (`main_kpi_values`, `all_kpi_values`, `combined_monthly_report`), portfolio (`portfolio_main_kpi_values`, `source_monthly_agg`, `dashboard_pipeline_scores`), task board (`client_tasks` by assignee/due_date, `recurring_tasks`), digests (`task_digest_items`, `overdue_digest_items`). Index inventory was not exported in this pass (**Unresolved** — run a `pg_indexes` review before performance work).

## Migrations and seed data

- **Tool:** drizzle-kit (`drizzle.config.ts`, out `./drizzle/migrations`, connection `LOVABLE_DB_MIGRATION_URL`). Files are hand-written SQL numbered `0000_…` to `0145_…`; `meta/_journal.json` holds 146 entries (last `0145_retire_q77_test_runner`).
- **Mirror:** `supabase/migrations/` holds earlier Lovable timestamped migrations (Aug–Oct 2026) plus byte-identical copies of `0068–0080`. It is **not** a complete mirror of `0081–0145` — treat `drizzle/migrations` as authoritative (Unresolved whether Lovable needs the mirror kept).
- **Rules:** never edit an applied migration; fix forward with a new number. Temporary SQL test runners are created and retired by paired migrations (e.g. `0143_q77_temporary_test_runner.sql` / `0145_retire_q77_test_runner.sql`). Drafts awaiting approval live in `supabase/pending/`.
- **Seed:** `supabase/seed/2026-10-23_*.sql` records owner-decision data (contract decisions, RD person goals, stage 3c/3d answers). Demo data = The Palm Spring Resort only (Approved Q2/Q4).
- **Verification:** run the relevant `supabase/tests/*.sql` suite with the staged rollback method after any policy/function change (`supabase/tests/AGENTS.md`).
- **Backups/restore:** **Unresolved** (Lovable Cloud defaults not documented in repo).

## Data rules

| Rule | Enforcement |
| --- | --- |
| Fetched provenance is immutable (mapping, pipeline, month, source; values only change via a re-fetch that keeps `previous_fetch`) | `q57_fetched_identity_guard`; fix by delete + re-insert |
| Running IST month is never stored as source data | `fetched_no_running_month`; `historyPlan()` in `src/lib/kpi-sync-plan.ts` |
| Partial (`is_partial`) rows cannot be reviewed until re-fetched | `q57_fetched_identity_guard`; ignored by `source_monthly_agg`/`kpi_source_value` |
| "Before Alcor" months are context only, never scored | `kpi_source_value` excludes `raw_data.period = 'before_alcor'`; baselines unscored |
| Demo ⇒ test | `demo_implies_test` trigger; UI `demoIn()`; `is_real_client()` excludes both |
| Owners see approved data only | `can_view_report`, `report_visible`, `main_kpi_values` owner branch |
| Only management approves manual KPI entries; a non-manager edit of an approved entry resets it to `submitted` | `kpi_approval_guard` on gbp/social/pipeline KPI entries and `ota_records`; reports refreshed by `q57_refresh_reports_after_approval` |
| Commercial terms change only via request/decide | `request_terms_change` / `decide_terms_change`; `launch_update` policy limited to draft/awaiting_day0 |
| Action completion stamp is trigger-only | `action_completion_stamp` |
| Last admin cannot be removed | `guard_last_admin` |

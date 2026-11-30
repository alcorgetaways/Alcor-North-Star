# App Flow — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Sources: `src/lib/access.ts` (ACCESS_MAP, canAccess, homeFor), `src/lib/access-data.ts`, `src/routes/_authenticated/route.tsx`, `src/components/AppShell.tsx`, `src/routes/**`, `drizzle/migrations/*.sql`, STAGE 3 sheet. **Unresolved** = not provable from these files; **Proposal** = suggestion.

## (a) App phases — client lifecycle

| Phase | Launch status (`src/lib/launch.ts`) | Entered by | Leaves by |
|---|---|---|---|
| Signed (draft) | `draft` | BD saves Basics in `/clients/new` | Plan saved |
| Onboarding wizard | `draft` → `awaiting_day0` ("Ready to activate") | Plan + Day 0 steps | `confirm_day0` |
| Day 0 | Day 0 + go-live date set; owner login invited | Agreement + NOC (if plan needs) + advance (**Approved Q42**) | `activate_client_launch` |
| Launch phases / gates | `active`; gates A → B → C → D (`client_gates`) | Tasks created from templates | Final gate signed |
| Live | `live`; client_pipelines `active`; onboarding `complete` | `sign_gate` on the plan's `final_gate_code` | Notice, upgrade/downgrade, hold |
| Monthly operations | `live` | Activity plans, duties, KPI entry, reports | — (repeats monthly) |
| On hold | `on_hold` | `hold_launch` (**Approved Q22**) | `resume_launch` (dates shift) |
| Upgrade / downgrade | new launch `proposed`, linked by `upgraded_from_launch_id` | `start_upgrade` / `start_downgrade` | `activate_due_upgrades` on start date; old launch closed `upgraded`/`downgraded` (not churn) |
| Offboarding / exit | `offboarding` | `record_termination_notice` (warns inside min term, never blocks — **Approved Q15**) | `complete_offboarding` (all exit items Done) → `closed`; or `withdraw_termination_notice` |
| Cancelled | `cancelled` | `cancel_launch` (only before activation) | — |
| Re-launch | new launch on same client code | `relaunch_client` from `/clients/$id` | Day 0 again with a fresh agreement |

```mermaid
flowchart LR
  A[Signed agreement] --> B[Wizard: Basics]
  B -->|duplicate found| B2[Choose existing or Proceed as new]
  B2 --> C
  B --> C[Wizard: Plan]
  C --> D[Wizard: Day 0<br/>agreement + NOC + advance]
  D -->|missing item| D
  D --> E[Wizard: Team<br/>primary per module]
  E --> F[Launch active<br/>P0 open, P1-P9 locked]
  F --> G{Gate A signed by BD?}
  G -->|no| F
  G -->|yes| H[Gates B / C / D<br/>tasks + evidence + owner approval]
  H --> I[Live]
  I --> J[Monthly operations<br/>plans, duties, KPIs, reports]
  J --> I
  I --> K[On hold] --> I
  I --> L[Upgrade / downgrade<br/>proposed linked launch]
  L -->|start date, daily job| I
  I --> M[Termination notice] --> N[Offboarding<br/>exit checklist]
  N -->|withdrawn| I
  N -->|all items done| O[Closed]
  O -->|returns| P[Re-launch] --> D
```

## (b) Sign-in and role routing

1. `/` (`src/routes/index.tsx`): no session → `/auth`; session → `homeFor(roles, managedCodes)`.
2. `/auth`: if `setup_required` RPC is true, shows first-admin sign-up; otherwise email/password sign-in (`signInWithPassword`) → `/`. "Forgot password" → `resetPasswordForEmail` → toast "Check your email for a reset link". Recent emails remembered locally.
3. Every `/_authenticated` page (`route.tsx` beforeLoad):
   - no user → `/auth`;
   - `profiles.must_change_password` true **or unreadable** (fail closed, QA-30) → `/change-password`;
   - loads demo ids, then `accessQuery` (roles from `user_roles`; managed codes from `client_pipelines.manager_id/backup_manager_id` and active `pipeline_members`; `head:<code>` for heads);
   - `canAccess` false → toast "You don't have access to that page" and redirect to `homeFor`.
4. `/change-password`: needs current + new password (min 10, `validateForcedNewPassword`); `completeForcedPasswordChange` server fn → toast "Password changed — welcome to North Star" → `/`. Not flagged → `/`.
5. `/reset-password`: only from a recovery link (`type=recovery`); `updateUser` → `clearPasswordFlagAfterRecovery` → `/`.
6. `/no-access`: "Your account has no access yet" + Sign out.

`homeFor` order: admin/management → `/dashboard`; finance → `/finance`; hr → `/hr`; pipeline_manager/team_member (not BD) managing `gbp` → `/gbp`, else `social_media` → `/social`; any other staff → `/dashboard`; client → `/home`; no role → `/no-access`.

```mermaid
flowchart TD
  S[Open app] --> U{Session?}
  U -->|no| AUTH[/auth/]
  U -->|yes| PW{must_change_password<br/>true or unreadable?}
  PW -->|yes| CP[/change-password/]
  CP --> S
  PW -->|no| R{Roles}
  R -->|admin or management| D[/dashboard/]
  R -->|finance| F[/finance/]
  R -->|hr| H[/hr/]
  R -->|pipeline_manager or team_member, not BD| P{Managed codes}
  P -->|gbp| G[/gbp/]
  P -->|social_media| SO[/social/]
  P -->|other| D
  R -->|bd_manager or other staff| D
  R -->|client only| HO[/home/]
  R -->|none| NA[/no-access/]
```

## (c) Navigation map per role

Sidebar groups (`AppShell.tsx`): **Workspace** (owner: Home, My Launch, MY GROWTH — owner only), **Workspace** (staff), **Pipelines**, **Revenue**, **People**, **Settings**; owners also get a **Pipelines** list from `my_pipeline_status` (active → MY GROWTH; locked → Unlock / Requested). Items are filtered by the same `canAccess` as the guard. Staff get the top-bar hotel search; everyone gets the bell. BD users see the dual-tracker banner until 30 Nov (**Approved Q23**).

Computed by running `canAccess` from `src/lib/access.ts` for each sidebar item:

| Role (example) | Workspace | Pipelines | Revenue | People | Settings |
|---|---|---|---|---|---|
| admin | Dashboard, Clients, Launches, My Tasks, BD Onboarding, Action Tracker, Client Questions, Onboarding SOP | Weekly Performance, GBP Performance, Google Business Profile, Social Performance, Social Media KPIs, OTA, 8 form pipelines, Monthly KPIs, KPI back-entry | Finance, Sales & Bookings, Reservation Desk, My Performance, KPI Targets | Team, Team Scorecard, HR, Access | Activity & Holidays, Data sync, Plans, KPI Library, Activation Requests, North Star Review, Notifications |
| management | as admin | as admin | as admin | as admin | as admin minus Activity & Holidays and Data sync |
| bd_manager (Shalini) | as admin | GBP ×2, Social ×2 (oversight), Monthly KPIs | — (KPI Targets only if also a pipeline manager) | Team, Team Scorecard | Plans, Activation Requests, Notifications |
| pipeline_manager / team_member, GBP | Dashboard, Clients, My Tasks, Action Tracker, Client Questions | GBP Performance, Google Business Profile, Monthly KPIs | KPI Targets | Team Scorecard | Notifications |
| same, Social | as above | Social Performance, Social Media KPIs, Monthly KPIs | KPI Targets | Team Scorecard | Notifications |
| same, OTA / Corporate Comms / other form pipeline | as above | own page (OTA or `/pipeline-kpis?code=`), Monthly KPIs | KPI Targets | Team Scorecard | Notifications |
| Reservation Desk head | as above | Reservations Desk KPIs, Monthly KPIs | Sales & Bookings, Reservation Desk, My Performance, KPI Targets | Team Scorecard | Notifications |
| Reservation associate | as above | Reservations Desk KPIs, Monthly KPIs | My Performance, KPI Targets | Team Scorecard | Notifications |
| finance | Clients | — | Finance, Sales & Bookings | — | Plans, Notifications |
| hr | — | — | — | Team Scorecard, HR | Notifications |
| client (owner) | Home, My Launch, MY GROWTH + owner Pipelines list | — | — | — | Notifications |

Not in the sidebar but routable: `/clients/new`, `/clients/$id`, `/launches/$id` (staff + finance), `/reports/$id` (staff), `/gbp/performance/$id`, `/social/performance/$id`, `/styleguide` (management; component reference only). Pages missing from ACCESS_MAP default to admin + management.

## (d) Page-by-page flows

Writes not listed as RPCs are direct table writes under RLS.

### Public and auth
| Page | Who | Entry | Primary actions → result |
|---|---|---|---|
| `/` | anyone | URL | Redirect only (see b) |
| `/auth` | anyone | `/`, sign-out, guard | Sign in → `/`; Forgot password → reset email; first-admin sign-up when `setup_required` |
| `/change-password` | flagged users | guard redirect | Change → `completeForcedPasswordChange` → `/` |
| `/reset-password` | recovery link | email | Set password → `updateUser` + `clearPasswordFlagAfterRecovery` → toast "Password updated" → `/` |
| `/no-access` | no role | `homeFor` | Sign out → `/auth` |
| `POST /api/public/hooks/outbox-sender` | pg_cron | every 5 min | See (f) |
| `POST /api/public/hooks/kpi-source-sync` | pg_cron | nightly | `runMappedHistory` (Localo + Metricool) with `x-kpi-sync-secret` |
| `/lovable/email/transactional/preview` | Lovable tooling | — | Email template preview (**Unresolved**: reachable in production?) |

### Staff workspace
| Page | Who | Entry | Primary actions → result |
|---|---|---|---|
| `/dashboard` | staff | home, sidebar | Period pill; property filter (URL); cards link to `/reports`, `/launch-overview`, `/scorecard`, `/weekly`, `/clients/new`. Reads `dashboard_pipeline_scores`, `launch_reporting_counts`, `portfolio_report_health`; BD targets panel (`bd_target_progress`, add target) |
| `/clients` | staff, finance | sidebar | Search/filter; open client → `/clients/$id`; New → `/clients/new`; "Compare with BD tracker" upload lists differences only (**Approved Q23**) |
| `/clients/new` | admin, management, BD | Clients, BD Onboarding | Steps Basics → Plan → Day 0 → Team (see e.1). Ends at `/launches/$id` |
| `/clients/$id` | staff, finance | Clients, search | Tabs Overview, Pipelines, GBP, Commercials, Documents, Performance, Targets, History. Edit → "Hotel details saved"; Add/remove person (`addClientAssignment`/`removeClientAssignment`), Reset to automatic (`recalculateClientAssignments`); Merge duplicate (`merge_clients`); Upgrade plan (`start_upgrade`); Re-launch (`relaunch_client`); Close launch (`close_launch`); owner login button: "Create owner login" when none exists, otherwise "Queue new invite" (held set-password email via the outbox); terms change / downgrade / Who pays (CommercialsSection); proposal PDF; pre-launch history (`record_prelaunch_work`); KPI targets tab; hotel scorecard PDF |
| `/launch-overview` | admin, management, BD | sidebar, dashboard | Tabs; "worst first"; row → `/launches/$id` |
| `/launches/$id` | staff, finance | many | Task board → TaskSheet (e.2); Sign gate (`sign_gate`); Change plan (`change_plan`); Shift Day 0 (`shift_day0`, reason); Hold/Resume; Record notice (`record_termination_notice` + `min_term_check` warning); Withdraw notice; Cancel launch (`cancel_launch`, reason); exit checklist (`exit_workspace`, `update_exit_item`); Close client (`complete_offboarding`); Admin offboarding override (`override_offboarding`); edit exit template |
| `/onboarding` | admin, management, BD | sidebar | Drafts list → resume `/clients/new?clientId=&step=`; link to SOP |
| `/onboarding-sop` | admin, management, BD | sidebar | Read SOP sections (client and BD) |
| `/my-tasks` | staff | sidebar (overdue badge) | Groups Overdue / This week / Waiting on client / Later; open task (e.2); recurring duties (`update_recurring_task`); influencer programmes; blocked & escalated list; launch link → `/launches/$id` |
| `/actions` | staff | sidebar | New action → "Action added"; status pick; Completed/Dropped dialog needs evidence or reason → "Action updated"; evidence upload → "Evidence file attached"; filters incl. "completed this month"; imported issues panel (`assign_imported_issue`) |
| `/questions` | staff | sidebar | Filter by pipeline; reply → owner sees it; set status |
| `/activation-requests` | admin, management, BD | sidebar | Status pending/contacted/declined ("activated" not selectable); "Save follow-up" → `complete_activation_followup` (scope, onboarded, assigned); overdue count |

### Pipelines
| Page | Who | Entry | Primary actions → result |
|---|---|---|---|
| `/gbp` (tabs performance / entry) | M, GBP members, BD (view) | sidebar, home | Performance: portfolio dashboard + property filter. Entry: pick hotel/month, save → "Google Business Profile numbers saved"; fetched panel Mark reviewed / Approve (e.3); Upload report → "Report uploaded"; GMB SEO duty tasks; baselines; activity plan |
| `/gbp/performance/$id` | same | dashboard rows | Single-hotel GBP dashboard; link to client |
| `/social` (tabs) | M, Social members, BD (view) | sidebar, home | As GBP for Metricool data; save → "Social numbers saved" |
| `/social/performance/$id` | same | dashboard rows | Single-hotel Social dashboard |
| `/ota` | M, OTA members | sidebar | Save → "OTA numbers saved"; management Approve → "Approved — the hotel can now see this month" |
| `/weekly` | M, performance marketing members | sidebar, dashboard | Weekly spend, leads, CPL, campaigns → "Weekly numbers saved" |
| `/pipeline-kpis?code=` | M, members of that code | sidebar (8 items) | Save → "Numbers saved"; management Approve; department scorecard (BD, Corporate Comms); baselines |
| `/reports` | staff | sidebar, dashboard | New report → "Report created"; management "create all" (`create_monthly_reports`); paging; row → `/reports/$id` |
| `/reports/$id` | staff | list, dashboard, review | Refresh numbers (`refresh_report_kpis`); Save narrative; Submit; management Approve / Reopen; review comment; PDF (e.4) |
| `/kpi-progress` | admin, management | sidebar | Back-entry progress per hotel/pipeline (`kpi_backentry_progress`), deadline 5 Nov 2026 |

### Revenue, people, settings
| Page | Who | Entry | Primary actions → result |
|---|---|---|---|
| `/finance` | M, finance | home | MRR, deposits, active launches; commission due (`commission_due`); invoices add/update; exit checklist finance items; Export CSV; link `/sales` |
| `/sales` | M, finance, RD head | sidebar | Add booking → "Booking saved"; CSV import; Void → `void_booking` → "Booking voided"; goals vs achieved; checkout billing |
| `/reservation-desk` | M, RD head | sidebar | Grades (`rd_grades`), call handling → "Call handling saved", yearly goal, week override, follow-ups |
| `/my-performance` | M, RD members | sidebar | Daily log (today/yesterday), follow-ups (`create_rd_followup`), pacing |
| `/targets` | M, pipeline members | sidebar, GBP page | Propose / Save as approved; management Approve queue (e.5); `targets_due` |
| `/team` | admin, management, BD | sidebar | Create user (`inviteUser`), set role (`setUserRole`), temporary password, Deactivate (transfer work, ban), Reactivate (`reactivate_team_member`), pipeline members, backup (`set_pipeline_backup`), vendors, staff import, client import (dry run then apply) |
| `/scorecard` | staff, hr | sidebar, dashboard | Person scorecards (`team_scorecard`), settings (management) → "Scoring settings saved"; department scorecards; links to reports |
| `/hr` | M, hr | home | Read-only staff overview (`hr_staff_overview`), RD grades, department scorecards |
| `/access` | M | sidebar | Overview (`access_overview`), person detail (`person_access_summary`), Export CSV, email panel (status, preview, send login emails, test email) |
| `/plans` | M, BD, finance | sidebar | Standard plans, add-ons, custom plans: New → "Custom plan saved"; approve/reject → "Decision saved"; tools tick (`set_plan_tools`); proposal PDF |
| `/kpis` | M | sidebar | Edit KPI definition → "KPI updated" |
| `/review` | M | sidebar | Portfolio score, hotels on track / at risk → `/reports/$id` |
| `/activity-settings` | admin | sidebar | Holidays add/remove; pipeline activity types |
| `/data-sync` | admin | sidebar | Refresh profiles; confirm mapping; Fetch month; Fetch from onboarding (e.9) |
| `/notifications` | all signed-in | sidebar, bell | Mark all read; "Email me task reminders" toggle (profiles) |

### Owner pages
| Page | Who | Entry | Primary actions → result |
|---|---|---|---|
| `/home` | client (+ M) | home | Score, monthly reports (download PDF), documents, invoices, My team at Alcor, notifications, questions (e.6), activity plan decision, influencer decisions, delayed-approval pop-up (`approve_recurring_blocker`) |
| `/my-launch` | client (+ M) | sidebar, home | Waiting on you: Approve (`client_approve_task`), Request changes (`client_request_changes`), Upload (`owner_launch_upload`), Input (`owner_launch_input`); gate approval (`client_approve_gate`); overall % ; exit checklist when offboarding |
| `/my-growth` | client (+ M) | sidebar, owner Pipelines list | Scorecard month; Main KPIs then All KPIs; GBP, Social, OTA, ads sections; combined report and PDF; questions |

## (e) Key multi-step flows

1. **Onboarding wizard** (`clients.new.tsx`)
   1. Basics: hotel name and owner email required → new client runs `find_client_duplicates`; matches → pick existing or "Proceed as new" → "Basics saved" (URL gets `clientId`, `step=1`).
   2. Plan: choose plan (+ add-ons) → "Plan saved". If Day 0 already confirmed → "ask management"; management Change plan needs a reason (`change_plan`) → back to draft, Day 0 again.
   3. Day 0: date ≤ today (IST); checklist agreement, NOC if `day0_requires_noc`, advance amount/date, reference or screenshot → uploads as new `documents` rows → `confirm_day0` → toast "Day 0 … · Go-live …" → `ensureClientLogin` (creates the login, sends nothing) → "Owner login created — invite email is held until email is switched on" (or "queued" when both email switches are on) or "already active"; failure toast does not undo Day 0.
   4. Team: primary (and backup, client contact) per module → `client_module_assignments` upsert → `activate_client_launch` → "N tasks created" → `/launches/$id`.
2. **Task status, evidence and client approval** (`TaskSheet.tsx`, `my-launch.tsx`)
   1. Staff opens a task; if `task_gate_a_locked` → read-only "Locked: waiting for Gate A"; admin/management may "Override this task" with reason (`override_gate_a_task`, audited).
   2. Set status (Not started, In progress, Waiting on client, Blocked, Done, Not applicable), evidence link or upload (PDF/PNG/JPEG ≤10 MB to `client-files/<client>/task-evidence/`).
   3. Approval task → Waiting on client requires evidence first; owner sees it on My Launch → Approve / Request changes / Upload / Input.
   4. Blocked or Waiting on client → blocker reason + impact; escalation 48 h Head → 96 h Shalini → 144 h Mohnish; client-approval blockers over 5 working days → owner pop-up + held reminder email (CC Shalini, Mohnish), weekly until resolved (**Approved Q36**).
   5. Gate D tasks cannot be Done without evidence (DB). Gate ready → designated signer signs; final gate needs owner Approve or approval file → launch `live`.
3. **Monthly KPI entry → reviewed → approved → owner sees**
   1. Fetched sources: nightly sync stores complete months only; head "Mark reviewed" (last month only on the 1st–3rd, earlier any time) → `confirmed`.
   2. Management "Approve" (`approve_fetched_kpis`) → `approved`.
   3. Manual pages: save numbers → management Approve → "Approved — the hotel can now see this month". Editing an approved month sends it back for approval.
   4. Owner MY GROWTH and reports read approved months only; staff charts show unapproved months marked.
4. **Report draft → submit → approve → PDF**
   1. `create_monthly_reports` (1st, 09:10 IST) or New report → `draft`.
   2. Refresh numbers from pipeline pages; write Work completed, Highlights, Challenges, Next month's focus; each red KPI needs what went wrong, action, owner, deadline.
   3. Submit → `submitted` (targets may be approved, provisional or baseline; only approved targets score).
   4. Management Approve → `approved` (locked) → owner PDF queued (held by `owner_emails_enabled`); Reopen → `draft`.
5. **Targets propose → approve**: head enters values (pre-fill: higher-better last month +10%, lower-better same; first month = baseline, no target) → `provisional` → management selects queue → `approve_kpi_targets` → `approved`; management saves directly as approved. "Targets due" on the 25th (`notify_targets_due`).
6. **Owner question → staff reply**: owner asks (subject, body, optional pipeline) → "Question sent to your Alcor team" → staff reply on `/questions` (status `answered`) → owner follow-up sets `open` again.
7. **Activation request**: owner clicks Unlock → `request_pipeline_activation` → "Requested"; Shalini follow-up due in 1 working day; co-founder copy held → `/activation-requests` status contacted/declined, or Save follow-up (scope, onboarded, assigned). Nothing activates automatically.
8. **Data sync**: admin Refresh profiles (`sourceProfiles`) → choose client pipeline (name suggestion) → `confirm_kpi_mapping` → Fetch month (complete months only) or Fetch from onboarding (n/N progress from `historyPlan`) → "N months fetched; M errors". Scheduled reads use confirmed mappings only.
9. **Action create → complete**: New action (hotel, pipeline, issue, action required, responsible, due, priority) → `not_started` → in progress/delayed → Completed needs evidence link or file; Dropped needs reason → `completed_at/by` stamped by trigger → shown "Completed DD Mon YYYY".

## (f) Scheduled and background flows

| Job | Schedule | What it does | Evidence |
|---|---|---|---|
| `north-star-staff-duties` | `30 1 * * *` UTC = 07:00 IST | `generate_staff_duties()` creates recurring duties | `0095_gbp_ops_duties.sql` |
| `north-star-monthly-activity-review` | `10 18 * * *` UTC = 23:40 IST | `flag_monthly_activity_missed()` marks missed activity tasks | `0038_monthly_activity_plans_q33.sql` |
| KPI source sync | 02:00 IST daily | Hook `kpi-source-sync` → `runMappedHistory`; skips running month; partial rows ignored | CONTEXT; schedule not in repo |
| Task digests | 11:00, 15:00, 18:00 IST Mon–Sat minus holidays | `build_task_digests` → `queue_overdue_digest` → `staff_digest_outbox` + notification | `0122_action_completion_and_task_digest.sql` |
| Escalations | **Unresolved** frequency | `escalate_blocked_tasks`, `escalate_overdue_tasks`, `queue_blocker_reminders` | `0061`, `0071` |
| Monthly reports | 1st, 09:10 IST | `create_monthly_reports` | CONTEXT |
| Annual revisions | daily | `run_annual_revisions`; 30-day notice `annual_revision_notice` | CONTEXT, migrations |
| Upgrade activation | daily, IST date | `activate_due_upgrades` | `AGENTS.md` (`north-star-upgrade-activation`) |
| Outbox worker | every 5 min | Hook `outbox-sender` | `src/routes/api/public/hooks/outbox-sender.ts` |

Only the first two schedules are defined in repo migrations; the others were verified in the database (CONTEXT, 26–27 Oct) and their exact cron strings are **Unresolved** from files.

**Emails held behind the switch.** The worker returns `paused` while `email_sending_enabled` is false. When on, it selects up to ten eligible `login_emails` through service-role-only `pending_login_emails()` (personal recovery link generated at send time, never a password). Eligibility is checked before the oldest-first batch limit, so held owner invites cannot block staff welcomes; owners resume automatically when both switches are on. Each row is rechecked before generating a link. It also sends `staff_digest_outbox`, and `client_message_outbox` rows that are not held plus kinds `approval_blocker_reminder` and `activation_request`; `owner_monthly_report` also needs `owner_emails_enabled`. Other kinds queued: `red_score_alert` (**Approved Q61**), annual revision notices. 3 attempts, then failed; missing Gmail connector leaves rows pending without counting an attempt. Sender in code: Gmail connector "Alcor North Star <admin@alcorgetaways.com>" (`src/lib/gmail.server.ts`).

## (g) Error, empty and unauthorized states

| State | Behaviour | Evidence |
|---|---|---|
| Not signed in | Redirect to `/auth` | `route.tsx` |
| Password flag set or unreadable | Redirect to `/change-password` | `route.tsx` (QA-30) |
| Page not allowed | Toast "You don't have access to that page" → role home (silent on preload) | `route.tsx` |
| No role | `/no-access` | `access.ts` |
| Owner login without hotel | "Let's connect your hotel … Ask your Alcor contact" | `home.tsx` |
| No hotels assigned | "No … hotels assigned yet — BD assigns hotels during onboarding" | `gbp.tsx`, `social.tsx`, `ota.tsx`, `weekly.tsx`, `pipeline-kpis.tsx` |
| Nothing to do | "Nothing assigned to you right now.", "You're all caught up.", "Your reports will appear here" | respective routes |
| Missing data | Missing ≠ zero; "Not tracked yet" before tracking; commission "Not specified" | `source-analytics.ts`, `MissingValue.tsx`, `commission.ts` |
| Query failure | Inline `QueryErrorAlert` (role="alert"); 4xx not retried | `ResDesk.tsx`, roadmap |
| Route not found | 404 page | `__root.tsx` |
| Render crash | "Something went wrong on our end" + reported to Lovable; server error page "This page didn't load / Try again" | `__root.tsx`, `src/lib/error-page.ts` |
| Closed client | Banner; database blocks edits on closed launches | roadmap 27 Oct |
| On hold | Banner; tasks, KPIs, reports, reminders paused | `ClientExtras.tsx` |
| Locked pipeline (owner) | Lock icon + Unlock / Requested | `AppShell.tsx` |
| Hooks | 401 on bad/missing secret; 413 payload >1 KB; 405 on GET | hook routes |

## Contradictions and unresolved points found
1. Email path decided: Gmail connector as `admin@alcorgetaways.com` (Manu, 26 Oct; replaces the Q58 `support@` answer and the Q6 Hostinger address). `smtp.server.ts` is dormant. `AGENTS.md` still says Hostinger SMTP and must be corrected.
2. ~~Owner invites bypassed the email switch~~ — **Fixed 29 Oct**: owner logins are created without any email and the invite waits in the held login-email queue until both email switches are on. The 4 invites already sent 26–28 Oct were left as they are.
3. Gate A can be signed only by the `bd_manager` role (`sign_gate`, `0070`); admin/management can only override single tasks.
4. `/sales` lists `bd_manager` in roles but its `head:reservations_desk` pipeline rule blocks BD unless they head the desk.
5. `FetchedKpiReview.tsx` is not used by any route.

# Product Requirements Document — Alcor North Star

Status: Documented from live system 29 Oct 2026 — Approved items marked; Unresolved items listed

Legend: **Approved (Qn)** = owner decision in the STAGE 3 QUESTIONS sheet; **Unresolved** = not known from code or sheet; **Proposal** = suggestion, not yet agreed.

## Project context
- Product: Alcor North Star ("North Star Growth"), live at https://northstar.alcorgetaways.com. Lovable project, TanStack Start + React 19 + Supabase (Lovable Cloud).
- Owner: Manu (Mohnish Sapra), co-founder & CRO, Alcor Getaways. Founder: Tonny Sapra.
- Status: Live. Built in stages; Stage 3 decisions Q1–Q67 answered in the sheet; later items pending (see Open decisions).
- Problem: Each hotel client's onboarding, monthly pipeline delivery, KPI reporting and commercials lived in spreadsheets (BD tracker, Hotel Growth Report tab, reservation staff sheets). Status, accountability and proof of results were hard to see and impossible to show safely to owners.
- Target users: management/admin (Tonny, Mohnish), BD manager (Shalini), pipeline heads (GBP Anju, Social Dinesh, Reservations Mohnish, others), team members (Nisha, Aashish, Arvind Kumar, reservation associates), finance (Amit), HR (Sushma Kumari), hotel owners (client role).
- Desired outcome: support the company North Star — help independent hotel owners reach sustainable 70% profitable occupancy through the HSM 9-pipeline system — by running every launch on time, proving monthly KPI movement, and showing owners only approved results. Note: 70% occupancy itself is not captured in the app (**Unresolved**, Q72).

## MVP scope

### Live now (evidence: `src/routes/**`, `roadmap.md`, sheet status "Built ✓")
| Area | What is live | Decision refs |
|---|---|---|
| Sign-in and roles | Email/password sign-in, forced first-login password change, password reset, role routing, page access map (`src/lib/access.ts`) | Q1, Q6 |
| Client onboarding | 4-step wizard Basics → Plan → Day 0 → Team; duplicate detection; Day 0 requires signed agreement, NOC (if plan needs it) and advance | Q24, Q42 |
| Launches | Task board, gates A–D, Gate A lock of P1–P9, Gate D evidence, blocker escalation 48/96/144 h, client approvals, hold/resume, cancel | Q33–Q36, Q43–Q45, Q47 |
| Owner portal | Home, My Launch, MY GROWTH, questions, documents, invoices, activation (Unlock) requests | Q37, Q47, Q53, Q55 |
| Monthly operations | Monthly activity plans (owner-approved), recurring staff duties, missed-task review | Q33, Q66 |
| KPIs | Per-pipeline entry pages, fetched values from Localo/Metricool, mark reviewed → management approve, Main KPIs then All KPIs | Q49–Q51, Q57, Q83 |
| Analytics | GBP and Social performance dashboards (portfolio + hotel), property filter | Q67, Q84 |
| Reports | Monthly report draft → submit → approve; combined owner report + PDF | Q52, Q53, Q59 |
| Targets & baselines | Head proposes, management approves; Day-0 baselines; KPI back-entry tracker (deadline 5 Nov 2026) | Q49–Q51 |
| Scorecards | Team scorecard 50/20/20/10 with bands 90/70; department scorecards (BD, Corporate Comms) | Q31, Q40, Q54 |
| Action Tracker | Create, assign, complete with evidence (link or file), completion date stamped by trigger | Q27 |
| Commercials | Plans, custom plans, Who pays, commission, terms changes, upgrades/downgrades, annual revision, termination notice, exit checklists | Q7–Q17, Q48 |
| Finance & sales | Finance overview, invoices (status only), commission due, Sales & Bookings ledger, goals | Q10, Q11, Q13, Q28 |
| Reservation Desk | Associate daily logs, follow-ups, pacing, grades, call handling | Q30 |
| Team, access, HR | Team admin, staff/client import, Access page with email panel, HR overview | Q38–Q40 |
| Notifications & email | In-app notifications, task digests 11:00/15:00/18:00 IST, email outbox — all email held behind switches | Q46, Q58–Q61 |

### Explicitly excluded / deferred
- Prospects and pre-client CRM: North Star starts at the signed client; prospects stay in NeoDove (**Approved Q65**).
- Agreement generation: only the proposal PDF is generated; signed agreements are uploads (**Approved Q12**).
- Invoice creation: invoices are raised outside North Star; Amit records status only (**Approved Q13**).
- WhatsApp alerts: email first, WhatsApp later (**Approved Q60**).
- Outbound email: built but held — `app_settings.email_sending_enabled = false`, `owner_emails_enabled = false`.
- Occupancy tracking (70% North Star): not built (**Unresolved**, Q72).
- GMB Reports tab links: stay in the sheet (Q26, Open).
- Day-30 review deck generation: not built (**Unresolved**; old-list default "Later").
- Database-level must-change-password lock: drafted in `supabase/pending/s6b_must_change_password_gate.sql`, not applied (Q71).

### Constraints
- Platform: Lovable (do not rewrite published git history — `AGENTS.md`); Supabase RLS on every table; all page access from `src/lib/access.ts` only.
- Integrations: Localo (GBP), Metricool (social), Gmail connector for email as admin@alcorgetaways.com (Manu, 26 Oct), pg_cron.
- Calendar: Asia/Kolkata; working days Mon–Sat minus holidays; the running month is never treated as complete.
- Data rules: "Before Alcor" months never score; demo hotels are always test hotels and hidden from counts (`src/lib/demo.ts`).

## User journeys

### 1. Management / admin (Tonny, Mohnish)
- Trigger: daily review or month end.
- Steps: sign in → `/dashboard` (Needs you now, portfolio score, top 3 / bottom 3 / at risk) → open `/reports` and approve submitted reports → `/targets` approve provisional targets → approve fetched months on `/gbp` and `/social` → `/review` for the monthly ranking → `/access` and `/team` for people changes; admin also `/data-sync` and `/activity-settings`.
- Result: approved months, targets and reports become visible to owners; scorecards update.
- Failure/recovery: a report with red KPIs missing a recovery plan cannot be submitted; an approved report can be reopened to draft by management; Gate A tasks can be overridden one at a time with an audited reason.

### 2. BD manager (Shalini)
- Trigger: signed agreement and advance received.
- Steps: `/clients/new` Basics (duplicate check) → Plan → Day 0 uploads and confirm → Team assignments → Activate launch → `/launches/$id` work P0 tasks → sign Gate A → follow activation requests on `/activation-requests` within 1 working day → handle escalations at 96 h.
- Result: launch active with tasks, gates and an owner login; P1–P9 unlocked after Gate A.
- Failure/recovery: drafts resume from `/onboarding`; Day 0 refuses missing documents or a future date; plan change after Day 0 needs management; dual-tracker banner until 30 Nov (Q23).

### 3. Pipeline head (e.g. Anju GBP, Dinesh Social)
- Trigger: monthly cycle; tasks due; month end.
- Steps: lands on `/gbp` or `/social` → review fetched months (Mark reviewed) or enter numbers → upload reports → propose next month's targets on `/targets` → draft monthly activity plan and send to owner → reassign or reschedule missed duties → answer `/questions` → resolve blockers escalated at 48 h.
- Result: months ready for management approval; plan approved by owner; duties generated.
- Failure/recovery: last month can be marked reviewed only on the 1st–3rd (earlier months any time); missed tasks must be rescheduled or closed with a reason.

### 4. Team member (e.g. Nisha, Aashish)
- Trigger: daily duties and launch tasks.
- Steps: `/my-tasks` (Overdue, This week, Waiting on client, Later) → open task → set status, add evidence link/file, blocker reason → save; check `/notifications` digest.
- Result: tasks done on time; evidence visible to owner where approval is required.
- Failure/recovery: P1–P9 tasks show "Locked: waiting for Gate A"; Gate D tasks refuse Done without evidence; Waiting on client needs an evidence link first.

### 5. Finance (Amit)
- Trigger: 1st of month invoicing; bookings reported.
- Steps: lands on `/finance` → MRR, deposits, commissions due, invoices (record/update status) → `/sales` add or import bookings, void with reason → `/plans` read terms.
- Result: invoice status and booked revenue drive commission/incentive due.
- Failure/recovery: commission NULL shows "Not specified" (no amount computed); invoices auto-overdue after due date.

### 6. HR (Sushma Kumari)
- Trigger: monthly staff review.
- Steps: lands on `/hr` (staff roster, pipelines, monthly performance, read-only) → `/scorecard`.
- Result: staff performance visible without client commercial data.
- Failure/recovery: read-only; corrections go to management.

### 7. Reservations associate (e.g. Neha, Aman)
- Trigger: each working day.
- Steps: `/my-performance` → fill today's log (about a minute) → add follow-ups → view pacing vs week goal and grade.
- Result: desk KPIs (response time, conversion) and grade computed.
- Failure/recovery: only today's or yesterday's log is editable; older days via the Reservation Desk head on `/reservation-desk`.

### 8. Hotel owner (client role)
- Trigger: login email after Day 0; monthly report; approval request.
- Steps: sign in → forced password change → `/home` (score, reports, documents, invoices, My team at Alcor, questions) → `/my-launch` approve / request changes / upload / answer inputs → `/my-growth` approved KPIs, combined report PDF → click Unlock on a locked pipeline.
- Result: owner sees own hotel only, approved months only, tasks needing them plus overall %.
- Failure/recovery: login not linked to a hotel shows "Let's connect your hotel"; approval blockers over 5 working days raise a high-priority pop-up and a held reminder email (Q36).

## Feature specifications

| ID | User need | Behavior (inputs, result, permissions; evidence) | Acceptance criteria | Priority |
|---|---|---|---|---|
| F-01 | As BD, I need to onboard a signed hotel | 4-step wizard; `find_client_duplicates`, `change_plan`, `confirm_day0`, `activate_client_launch`; roles admin/management/bd_manager (`clients.new.tsx`) | Given a new hotel name matching an existing client, when Save & continue, then the duplicate list shows and nothing is saved until "Proceed as new" | Must |
| F-02 | As BD, I need Day 0 to mean "signed and paid" | Day 0 needs agreement, NOC if plan requires, advance date, amount, reference or screenshot; not in the future; DB `_day0_missing` is the real gate (**Approved Q42**) | Given no agreement uploaded, when Confirm Day 0, then toast "Before Day 0, add: signed agreement" and no launch date is set | Must |
| F-03 | As BD, I need a launch team and tasks | Every module needs a primary owner; activation creates tasks from templates; owner login invited (`ensureClientLogin`) | Given all modules have a primary, when Activate launch, then toast "N tasks created" and `/launches/$id` opens | Must |
| F-04 | As management, I need P1–P9 blocked until onboarding clears | Gate A covers P0 tasks due by its week; P1–P9 locked; only `bd_manager` can sign Gate A (`sign_gate`); single-task override by admin/management, audited; due dates recount from sign-off (**Approved Q43**, Q76 batch) | Given Gate A unsigned, when a team member opens a P3 task, then it shows "Locked: waiting for Gate A" and cannot be saved | Must |
| F-05 | As staff, I need gates to reflect real work | Gate status open → ready → signed; final gate requires owner Approve or uploaded approval file; Gate D tasks require link/file before Done (**Approved Q34, Q44**) | Given a final gate with no approval, when Sign gate, then error "Upload the hotel approval file or ask the owner to Approve in North Star" | Must |
| F-06 | As management, I need stuck tasks escalated | `blocked_escalation_level`: 48 h → Pipeline Head, 96 h → Shalini (BD), 144 h → Mohnish (admin) (**Approved Q35**) | Given a task blocked 100 h, when viewed, then its level reads "Shalini · BD" | Must |
| F-07 | As owner, I need to see only what needs me | My Launch lists approval/upload/input tasks and overall %; Approve, Request changes, Upload, Input RPCs (**Approved Q47**) | Given an owner session, when `/my-launch` loads, then internal-only tasks are not listed | Must |
| F-08 | As owner, I need a home and growth view | `/home`: score, reports, documents, invoices, My team at Alcor (AM + heads), questions; `/my-growth`: Main then All KPIs, GBP/Social/OTA sections, PDF (**Approved Q53, Q55, Q83**) | Given an unapproved month, when the owner opens MY GROWTH, then that month is not shown | Must |
| F-09 | As owner, I need to ask Alcor a question | Insert into `client_questions` (pipeline optional); staff reply on `/questions`; status open/answered | Given an owner question, when a staff member replies, then the reply shows on the owner panel and status becomes "answered" | Must |
| F-10 | As owner, I need to request a locked pipeline | Sidebar Unlock → `request_pipeline_activation`; routed to Shalini, follow-up due 1 working day; copy email to co-founder held (**Approved Q37**) | Given a locked pipeline, when Unlock, then toast "Your request has been sent…" and the item reads "Requested" | Should |
| F-11 | As a head, I need a monthly activity plan approved by the owner | `save_activity_plan` (draft/send), owner `decide_activity_plan` approve/request changes; versions kept; recurring tasks generated; publishing dates fixed; prep on working days (**Approved Q33**) | Given an approved plan, when the month starts, then recurring tasks with owner and backup appear in My Tasks | Must |
| F-12 | As a head, I need recurring duties tracked | `generate_staff_duties` daily 07:00 IST; `flag_monthly_activity_missed` marks missed; head must reschedule or close with reason | Given a missed duty, when a team member tries to set it done, then it requires head review | Must |
| F-13 | As staff, I need to enter monthly KPIs per pipeline | Pages `/gbp`, `/social`, `/ota`, `/weekly`, `/pipeline-kpis?code=`; pipeline-gated in `ACCESS_MAP`; blank inputs stay missing (QA-02) | Given a hotel not assigned to me, when I open the page, then it is not in my list | Must |
| F-14 | As management, I need to approve months before owners see them | Fetched rows: head "Mark reviewed" (`review_fetched_kpis`) → management "Approve" (`approve_fetched_kpis`); manual rows approved via status update | Given a confirmed month, when management approves, then toast "Approved — the hotel can now see this month" | Must |
| F-15 | As anyone, I need the official Main KPIs first | `kpi_definitions.is_main/main_position` per KPI Center; new definitions unscored (`0128_main_kpi_flags_and_definitions.sql`) (**Approved Q83**) | Given a pipeline section, when rendered, then Main KPIs appear in KPI Center order above All KPIs | Must |
| F-16 | As oversight roles, I need GBP and Social analytics | `SourcePerformance.tsx` + `src/lib/source-analytics.ts`; month/quarter/year; like-for-like %; running IST month excluded; "Not tracked" leading zeros; URL property filter (**Approved Q67, Q84**) | Given property X selected, when the page is refreshed, then the filter persists and only X's rows show | Must |
| F-17 | As management, I need monthly reports | `create_monthly_reports` (1st, 09:10 IST, or New report); draft → submitted → approved; red KPIs need recovery plan; only management/admin approve (**Approved Q52**) | Given a red KPI without corrective action, when Submit, then error "Every red KPI needs what went wrong, corrective action, owner and deadline" | Must |
| F-18 | As owner, I need one combined report PDF | `combined_monthly_report` feeds UI and PDF; approved PDF queued to owner, held (**Approved Q53, Q59**) | Given an approved month, when the owner clicks download, then a PDF with one section per pipeline is produced | Must |
| F-19 | As a head, I need targets approved | Head saves → provisional; management saves → approved; `approve_kpi_targets` bulk; pre-fill +10% / same; first month baseline (**Approved Q49**) | Given provisional targets, when a report is scored, then those KPIs are not scored | Must |
| F-20 | As staff, I need baselines and back-entry | `save_pipeline_baseline` / `approve_pipeline_baseline`; `/kpi-progress` (`kpi_backentry_progress`), deadline 5 Nov 2026 (**Approved Q50, Q51**) | Given an approved baseline, when a head edits it, then the edit is refused (management only, audited) | Must |
| F-21 | As staff, I need a fair scorecard | `team_scorecard`; weights 50/20/20/10, bands ≥90 / 70–89 / <70, admin-configurable (`set_scorecard_bands`); visibility per Q40 (**Approved Q40, Q54**) | Given a team member, when opening `/scorecard`, then only their own card is visible | Must |
| F-22 | As staff, I need an Action Tracker | `action_items` insert/update; complete needs evidence link or file (`client-files`); drop needs reason; `completed_at/by` trigger-only; overdue flag | Given an action set to Completed, when saved, then a completion date shows "Completed DD Mon YYYY" | Must |
| F-23 | As staff, I need task digests | `build_task_digests` → `queue_overdue_digest` at 11:00/15:00/18:00 IST Mon–Sat minus holidays; only people with items; opt-out "Email me task reminders" (**Approved Q46**) | Given a person with nothing overdue, when a slot runs, then no digest is created | Must |
| F-24 | As management, I need plans and commercials | Plans/plan_versions/plan_services; custom plans approve/reject; Who pays (12 items); terms via `request_terms_change`/`decide_terms_change`; proposal PDF (**Approved Q8, Q9, Q12**) | Given a terms change, when approved, then every screen reads the new terms and history keeps the old | Must |
| F-25 | As management, I need upgrades and downgrades | `start_upgrade` / `start_downgrade` create proposed linked launches; `activate_due_upgrades` switches on start date; predecessor closed upgraded/downgraded, not churn (**Approved Q16**) | Given a downgrade dated 1 Dec, when 1 Dec (IST) runs, then MRR changes that day and the old launch reads Downgraded | Must |
| F-26 | As management, I need the annual revision | `run_annual_revisions` applies % on anniversary for active launches; 30-day notice in-app, email held; catch-up >7 days needs setting (**Approved Q14**) | Given an offboarded client, when its anniversary passes, then no revision is applied | Must |
| F-27 | As management, I need exits handled | `record_termination_notice` warns inside min term (never blocks); exit checklist per plan (GMB 9 / Start & Grow 10 / Scale 11 items); `complete_offboarding` needs all Done; admin override audited (**Approved Q15, Q48**) | Given an open exit item, when Close client, then closure is refused | Must |
| F-28 | As finance, I need money views | `finance_overview`, `commission_due`, invoices panel, CSV export; `/sales` bookings, CSV import, goals, `void_booking`; guest contacts hidden from owners/pipeline/HR (**Approved Q10, Q11, Q13**) | Given commission "Not specified", when commission due is computed, then no amount is shown | Must |
| F-29 | As the desk head, I need the Reservation Desk | `rd_daily_logs`, `rd_followups`, `rd_pacing`, `rd_grades`, goals and overrides, checkout billing (**Approved Q30**) | Given an associate, when editing a log from 3 days ago, then it is refused | Should |
| F-30 | As admin, I need data sync control | `/data-sync` (admin only): refresh profiles, confirm mapping (`confirm_kpi_mapping`), Fetch month (`syncSourceMonth`), Fetch from onboarding (`syncMappedHistory`); nightly hook `kpi-source-sync` (**Approved Q57**) | Given the running month, when Fetch month, then toast "Only complete months can be fetched" | Must |
| F-31 | As admin, I need access, team and HR | `/team` invite, role, temp password, deactivate with work transfer, pipeline members/backups/vendors, imports; `/access` overview + email panel; `/hr` read-only (**Approved Q38, Q39**) | Given a deactivated member, when deactivation completes, then their open tasks move to the chosen person | Must |
| F-32 | As any user, I need notifications | Bell with unread count, mark all read; `/notifications` grouped; links navigate | Given an unread notification with a link, when clicked, then it is marked read and the link opens | Must |
| F-33 | As owner of the system, I need email held until released | Outbox worker every 5 min (`/api/public/hooks/outbox-sender`, `x-cron-secret`); pauses when `email_sending_enabled` false; owner reports also need `owner_emails_enabled`; 3 attempts then failed | Given the switch is false, when the worker runs, then it returns `paused: true` and nothing is sent | Must |
| F-34 | As management, I need holds | `hold_launch` / `resume_launch`; hold pauses tasks, KPIs, reports, scores, reminders; resume shifts dates (**Approved Q22**) | Given a launch on hold, when viewed, then the on-hold banner shows and no reminders are queued | Should |

## Success measures
- Hotels at 70% profitable occupancy — the North Star; **Unresolved**: no data source in app (Q72). **Proposal**: add a monthly occupancy KPI per hotel once Manu names the source.
- On-time launch delivery: % of gate sign-offs on or before due date; % of P0 tasks done before Gate A week. Target **Unresolved**. Old-list default (Q79): 80% of pipelines live by Day 15, all by Day 30 — not confirmed in the Stage 3 sheet.
- KPI target achievement per hotel and pipeline (`kpi_achievement`), bands green ≥90, amber 70–89, red <70 (**Approved Q54**).
- Report timeliness: % of monthly reports approved by due date (20% scorecard weight).
- Team scorecard average and number of red staff per month.
- Data freshness: all confirmed mappings fetched for the last complete month by the 3rd.
- Retention: churn % and MRR on dashboard (old-list default, settled 23 Oct).
- Accessibility/performance: pages work at 390 px (verified on admin screenshots, `roadmap.md`); 0 console errors on 12 key pages (live smoke 27 Oct). Formal targets (load time, WCAG level) **Unresolved**.

## Open decisions
| # | Question | Owner | Needed before |
|---|---|---|---|
| Q1 | Auth rate limits and CAPTCHA in Lovable Cloud (status "Waiting on you") | Manu | Wider rollout |
| Q6 / Q58 | Sender is decided: Gmail connector as `admin@alcorgetaways.com` (Manu, 26 Oct). Open: when to switch `email_sending_enabled` / `owner_emails_enabled` on | Manu | Owner reports by email |
| Q26 | GMB Reports tab links into documents (Open) | Manu | — |
| Q41 | SOP monthly routine tasks as recurring tasks (Open) | Manu | Next activity cycle |
| Q67 | Sheet says "In progress"; roadmap shows dashboards built — confirm acceptance | Manu | Sign-off |
| Q68 | Apply missed annual revisions (Dental centre, Yogu's Woodside) | Manu | Next invoice run |
| Q69 | Yogu's Woodside already-submitted October report | Manu | Nov report cycle |
| Q70 | Statuses of inactive clients with active pipelines (avoid reports for ~40 inactive clients) | Manu | 1 Nov report job |
| Q71 | Apply DB-level must-change-password lock (`supabase/pending/s6b_must_change_password_gate.sql`) | Manu | Password rollout |
| Q72 | Source of 70% occupancy data | Manu | Success measure |
| Q73 | Keep Review thresholds 90 / 70 (default: keep) | Manu | Monthly review |
| Q74 | Allow preview-only test sign-in as the Palm Spring demo owner (default: yes) | Manu | Owner QA |
| Q75 | Share Alcor's 2026–27 holiday list (default: no holidays) | Manu | Due dates, digests |
| Q76 | Shalini as BD owner for the 23 clients with none (default: yes) | Manu | BD dashboard |
| Q77 | Treat 20 launches without tasks/Day 0 as legacy live (default: yes) | Manu | Launch overview |
| Q78–Q81 | Ads prorated by days; ongoing duties excluded from on-time %; October partial data re-fetched 2 and 5 Nov; reminders inside the existing digests — **built with the stated default**, awaiting Manu's confirmation | Manu | — |
| — | Owner login invites currently go out through the sign-in service directly, bypassing `owner_emails_enabled` (`src/lib/team.functions.ts`; 4 invites 26–28 Oct) — fix to hold them in the outbox | Claude/Lovable | Before more onboarding |
| — | "Demo Hotel", "Shalini Resort", "dvdfdfd" created 27–28 Oct as real (not test) clients — confirm whether to flag as test | Manu | Dashboard counts |
| Q82–Q84 | Answered (B2B in Email Marketing; Main then All KPIs; Social views per channel and publications by format) | — | Done |
| — | Re-verify Cabana Affair Localo profile (not_verified) | Manu | Cabana GBP history |
| — | Facebook/LinkedIn/YouTube account-wide metrics vs Metricool publication timelines | Manu | Social reporting |
| Q3, Q62, Q63 | Demo script, training sessions, project docs (Queued) | Manu | After launch |

## Definition of ready
Scope, journeys, and acceptance criteria are approved. Unresolved blocking questions are identified (Q1, Q6/Q58, Q70, Q71, Q72 are blocking for email release, report runs, password enforcement and the North Star measure).

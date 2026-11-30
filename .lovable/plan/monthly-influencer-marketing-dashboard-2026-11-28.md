# Monthly Influencer Marketing Dashboard

## Result
Clients see an interactive report in their existing Influencer Marketing tab, using the uploaded PDF's section structure and the app's existing visual system.

## Nisha’s monthly workflow
1. Select the hotel and reporting month.
2. Create a report with the same fixed fields, optionally copying the previous report as a draft.
3. Manually update visits, creators, deliverables, performance numbers, highlights and next steps; attach the PDF if available.
4. Submit the previous month's report on the 1st. Keep the existing Management/Admin approval requirement before clients see it.
5. Preserve previous reports, with a reporting-month selector on the client dashboard.

Uploading a PDF alone does not automatically populate the numbers; the structured fields drive the dashboard.

## Fixed client sections
- Programme overview: collaboration model, visit target, agreed deliverables and schedule.
- Summary: visits against target, combined follower base, tracked reel views, likes and comments.
- Creator summary: names, handles, stay dates, city, followers, niche and milestone progress.
- Reel performance: views, likes, comments and calculated interaction rates.
- Deliverable status: completed milestones and outstanding work.
- Highlights, next steps and attached report download.

Label programme-to-date totals separately from monthly activity. Follower base is not unique reach. Reel metrics are dated snapshots, not monthly views unless a monthly measurement exists. Unknown values remain “Awaiting” or “Not tracked”, not zero.

## Yadus Jawai initial report
Use the uploaded report as a historical snapshot **as of 26 November 2026**, not an October-only report:
- 4 of 5 visits; four creators.
- Combined reported follower base: 396,900 (approximately 397K).
- Three tracked reels: 249,700 views, 6,431 likes and 89 comments.
- Weighted interaction rate: approximately 2.61%.
- Milestone progress: 6/9, 6/9, 6/9 and 3/9.

Preserve the PDF's stated outstanding work without inventing individual completion dates or content links. This snapshot does not approve or alter the existing influencer contract. Publish only through an authorized reporting approval path.

## Scope and impact checks
Before implementation, audit repository and live database objects together:
- Client My Growth tab, internal influencer reporting workspace and shared report display.
- Existing page access and sidebar rules; avoid a new page unless required.
- Influencer program records, report storage, grants, RLS, write validation and owner-safe read functions.
- Existing monthly-report approval and combined report/PDF integration: prevent conflicting figures or approval paths.
- Generated types, relevant unit tests and SQL access suites.
- Confirm no effect on onboarding tasks, gates, commercial terms, existing KPI scoring, reminders or other pipelines.

## Technical implementation
- Store dated structured report snapshots separately from approved influencer contracts.
- Authorize edits through existing scoped influencer-head permissions; identify Nisha by her actual staff account and assignment, never by display name alone.
- Owner reads require the hotel's subscribed influencer pipeline and approved report visibility; drafts stay staff-only.
- Reuse one calculation layer for dashboard and report totals.
- Test month selection, totals, weighted rates, missing values, draft visibility and cross-hotel isolation.
- Verify Nisha’s save/submit flow and the owner’s approved-report read-back.

## Delivery
Follow the standing **GitHub-first** rule: implement outside Lovable, open a PR with the complete impact analysis, then sync the reviewed change into Lovable. No application code or database records have been changed here.

# Influencer collaboration reporting

## Staff workflow
Open the existing influencer programme list in My Tasks or the hotel’s details, then choose **Monthly reports** for the hotel.

Create a monthly report for the previous month. The default reporting month is the previous IST calendar month and the default measurement date is its final day. A previous report can be copied as a draft, but its cumulative measurements must be updated to match the new measurement date.

The fixed form contains programme details, creators and visits, tracked reels, milestone progress, outstanding deliverables, highlights and next steps. Save the draft before uploading a PDF; save again to attach the uploaded file. The PDF is a supporting document, not an automatic numeric import.

Submit after the reporting month ends. Management/Admin approves the saved report or returns it to draft. Approved reports cannot be edited. The client’s existing Influencer Marketing tab lists approved report periods and uses the same shared display as staff preview.

## Measurement definitions
- Visits completed and follower base are programme-to-date snapshot values. Followers are summed creator audiences, not unique people reached.
- Visits completed in the reporting month use recorded checkout dates and confirmed visit completion.
- Views, likes and comments are cumulative measurements of recorded reels at the report date, not monthly activity or account-wide metrics.
- Unknown values remain unknown. Totals cover only measured content.
- Interaction rate is aggregate likes plus comments divided by aggregate views, using only fully measured reels; a missing or zero denominator yields no rate.
- These snapshots are separate from scored KPI entries and the existing combined monthly report. No scores, targets, contracts, onboarding tasks, reminders or email schedules are modified.

## Initial Yadus snapshot
The uploaded PDF is dated 26 November 2026. Its four completed visits and three tracked reels are stored as a historical snapshot, not an October monthly report. Exact totals: 396,900 follower base; 249,700 views; 6,431 likes; 89 comments; approximately 2.61% weighted interaction rate. Mansi’s reel numbers remain awaiting measurement. The original PDF is attached privately.

The initial snapshot remains submitted until an authorized manager approves it. Existing influencer contract status is unchanged.

## Verification and reference
- Unit rules: `bunx vitest run src/lib/influencer-report.test.ts --maxWorkers=2`.
- Access suite: `supabase/tests/influencer_reports_q85.sql`, staged using the repository’s SQL test procedure; fixtures roll back.
- Form state follows React 19.2’s documented `useState` pattern: https://react.dev/reference/react/useState.
- Scoped report queries follow the existing query-key pattern: https://tanstack.com/query/latest/docs/framework/react/guides/queries.
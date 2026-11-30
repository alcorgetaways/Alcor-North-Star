# Owner monthly marketing data

## Data and display
- My Growth uses `my_marketing_source_history` for Google Profile / Social, not copied manual rows. The caller must be a client owner; client identity is resolved server-side. Only that hotel's approved, non-partial, complete IST months from active subscribed pipelines are returned.
- Values merge extras, originals, then corrections in the same order as staff `source_profile_monthly`. Keywords and non-numeric data are omitted. No raw source tables, credentials, internal notes or other hotels are exposed.
- Monthly maths remain in `source-analytics.ts`: flow metrics sum; review deltas use the immediately previous calendar month's endpoint for each mapping separately. Missing endpoints stay unknown. Negative net subscriber flows remain negative. Already-monthly subscriber values are not differenced again.
- Verified subscriber/interaction keys win over legacy values, including verified zero. Content views never substitute account views. Platform totals include recorded values only, with missing platform cells labelled Not tracked.
- One calendar month selector drives the scorecard and source cards. History clicks update it. Monthly charts have calendar-month buckets and missing-value gaps, twelve months ending at the selection. History is newest-first with twelve-month paging. Cumulative review totals are labelled separately from monthly gains.
- Approved team-entered GBP posts/photos and private report links remain available separately; they are not substituted for source traffic metrics.

## Website SEO
`my_pipeline_status` distinguishes the recorded `Website Audit & CRO` service from ongoing Website SEO. An audit alone does not enable the SEO KPI tab; actual included SEO services or activated SEO add-ons do. Custom website terms take precedence over the default plan. Other pipeline logic is unchanged. Paid audit services, default plan inclusions, staff pipelines, permissions and historical records are preserved.

## Impact boundaries
Changed My Growth, the owner source view, source normalization, owner-only read RPC, website owner-visibility RPC, generated types and tests. `access.ts`, existing raw-data RLS, operational triggers, emails/reminders/notifications, onboarding, weekly Ads, scoring, combined reports and PDFs remain unchanged. No source data or weekly rows were updated by the implementation.

## Verification (28 November 2026)
- Real Yadus owner checked at 759×679, 390×844 and 1280×1800. Calendar/history selection, paging, missing month and SEO absence verified without runtime errors or horizontal overflow.
- October GBP: 12,830 views, 116 calls, 303 directions, 129 website clicks, 52 reviews and 50 five-star reviews added; cumulative five-star total 1,095. September monthly five-star gain 66.
- October Social: 42 posts, 9,162 publication views, 461 recorded interactions, 34 net subscribers. Instagram account views 57,092 are excluded. Missing historic Facebook/Instagram values are not invented.
- Google Ads retained 53 weeks, ₹8,22,484 spend; Meta retained 21 weeks, ₹49,259 spend. SQL suite Q86 verified owner isolation, exact approved values, pending/partial/running-month exclusion, audit versus paid SEO and unchanged source/weekly records. Test changes rolled back; staging and temporary runner removed.
- 32 targeted tests passed. Full suite: 262 passed, one existing unrelated `launch-phases.test.ts` board-first test failed; onboarding logic was not changed. New files lint clean; existing touched files retain pre-existing formatting differences. Automatic preview build passed.
- Q67 visibility passed 49/49 after its existing test was scoped to Localo/Metricool rather than counting the newly added Mailchimp source. Q68 passed 6/7: seven existing unapproved Localo rows lack Search/Maps splits (Cabana Aug–Oct; Alcor, both Medicare properties and Spring Hill Oct). Source totals remain available; no split was fabricated or source record modified. Complete splits require a verified provider re-fetch.
- These changes are not published by a GitHub commit. Local environments must load the updated source and use a database with the new RPC definitions.

## Sources
- TanStack Query v5 query pattern: https://tanstack.com/query/latest/docs/framework/react/guides/queries
- Recharts 2.15.4 official composed-chart implementation: https://github.com/recharts/recharts/blob/v2.15.4/src/chart/ComposedChart.tsx
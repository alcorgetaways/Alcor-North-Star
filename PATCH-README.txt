Alcor North Star — GBP consolidation patch

Copy the src/ folder into the project, merging folders and replacing files when prompted.

Run the complete SQL in supabase/migrations/20261030180000_gbp_fetch_corrections_anytime.sql in the connected Supabase project (Supabase Dashboard → SQL Editor). This self-contained migration adds nullable review_responses and citation_updates fields, permits pipeline staff to save corrections for completed unapproved Localo fetches, and refreshes the PostgREST schema cache. Existing months remain NULL (unknown), not zero. The equivalent Drizzle migration is also included. Running the Supabase CLI migrations applies it in sequence.

Then run the application build from the project directory with: npm run build

GBP property selection fix: RPC results are normalized to row arrays before rendering, and the stale SelectedPropertyTrend render reference has been removed.
The GBP page also removes a stale render reference to a missing SelectedPropertyTrend component that caused a ReferenceError after selecting one client.

The GBP KPI entry page now includes a Localo correction form for each fetched profile and month. Saving a correction writes the corrected_values overlay used by source_profile_monthly, so GBP Performance reads the corrected value while the original fetched value remains available for audit. Corrections are available only in the existing fetched-data review window and before management approval.

GBP performance interface refresh (31 Oct 2026)
- Chat clicks and booking clicks retain null/missing source values instead of coercing them to zero. The metric help text clarifies that a returned zero does not prove Localo tracked the action correctly.
- The portfolio period controls no longer show the separate comparison selector row.
- The property picker now allows one property only, opens by click, and is positioned below its trigger with viewport collision handling.
- This interface refresh does not add a database migration or change stored KPI data.

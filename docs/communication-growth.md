# Email and WhatsApp growth

## Scope

The Email and WhatsApp tabs in MY GROWTH show three sections: Main KPIs, Growth before Alcor, and Growth after Alcor. The visible manual baseline forms are removed from Pipeline KPIs and Social. Stored baselines, targets, scoring, reports/PDFs, onboarding and access rules remain unchanged.

## Source history

- Mailchimp reads every page of the account's campaign reports, matching only the confirmed property's keyword. Apostrophes, spaces and letter case are normalized. Campaigns are assigned to their actual IST send month, not the month written in the title.
- Once all account reports have been read, intervening no-send months can be recorded as zero. History is not extended before the property's first matching campaign. A missing match is not evidence of zero activity.
- Outreachable reads every page of its YCloud message feed. The connected endpoint returns template names as strings. Only sent/delivered/read statuses count as successful sends; failed messages are separate. No guest phone numbers or message bodies are stored in this integration's summaries.
- Source HTTP failures, non-advancing pagination and safety-limit exhaustion withhold totals instead of storing a partial or false zero result. The connected WhatsApp message-list endpoint caps page at 100 (10,000 messages with limit 100); tested date/template filters are ignored. A full final page blocks historical ingestion until a complete export or a documented historical feed is available.
- The running IST month is never stored. Reviewed and approved rows remain unchanged. An old unreviewed unmatched-zero Mailchimp row may be atomically re-fetched under the existing provenance guard, retaining original values and timestamp in `raw_data.previous_fetch`.
- History fetching needs an active, administrator-confirmed mapping. New hotel mappings are not guessed.

## Client reads

`my_communication_growth` resolves the caller's hotel through `my_client_id()`. It accepts only Mailchimp or Outreachable, returns the matching non-ended pipeline's recorded start date, and exposes only allowlisted numerical fields from approved, complete source rows. It returns neither raw source responses nor internal notes. Anonymous and unlinked callers are rejected. No existing RLS policy is widened.

Monthly counts are summed across mappings. Rates are recalculated from the aggregate numerator and denominator, never summed or averaged as percentages. A zero/missing denominator leaves the rate unavailable. Before/after averages use complete available months; joining month belongs to After Alcor. Missing joining dates leave both periods unclassified, never guessed. Growth percentage is unavailable when the prior average is zero or missing.

The ordered official Main KPIs still use `main_kpi_values`; source delivery/activity cards are factual context, not new scored definitions. Email opens/clicks are never relabelled as leads, meetings or agent bookings.

## Approval and operation

Source fetches remain `fetched`. The assigned pipeline head reviews them through `review_fetched_kpis`; Management/Admin approves through `approve_fetched_kpis`. The client sees them only after approval. Removing the visible baseline form does not remove either approval gate.

In Data sync, confirm the hotel's source mapping, then use **Fetch all available history**. The Email/WhatsApp staff page shows the fetched months and existing review/approval actions. The scheduled source hook forwards both communication credentials but keeps its existing secret verification and schedule.

## Verification

- `bunx vitest run src/lib/communication-growth.test.ts src/lib/kpi-source.test.ts --maxWorkers=2`
- `supabase/tests/communication_growth_q84.sql` follows the rollback-only staged runner process in the tests directory's instructions.
- Owner account verification requires permission to open that account; staff preview is not evidence that the owner sees approved results.

## References

- Mailchimp campaign report pagination: https://mailchimp.com/developer/marketing/api/reports/list/
- Mailchimp general pagination: https://mailchimp.com/developer/marketing/docs/methods-parameters/#pagination
- YCloud official schema (the connected account's message-list extension was verified live; the published schema does not document that GET endpoint): https://github.com/YCloud-Developers/ycloud-whatsapp-mcp-server/blob/main/ycloud-api-v2.yaml

## Impact boundary

Changed surfaces are Pipeline KPIs, the Social baseline form, MY GROWTH communication tabs, source history/review panels, Data sync and its existing scheduled hook. The new owner-only read does not change `get_my_kpis`, `source_profile_monthly`, page permissions, RLS, triggers, digests, notifications, source metric definitions or scorecard/report calculations. Generated database types contain the new RPC signature. Temporary SQL test runners are retired after verification. Root AGENTS.md is already over its size budget; its owner-written rules are preserved verbatim.
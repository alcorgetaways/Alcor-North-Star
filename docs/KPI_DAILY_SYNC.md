# Daily marketing KPI sync on Hostinger

North Star uses the server environment supplied to its Hostinger app. Keep source keys and tokens in that runtime environment. Existing confirmed mappings are reused for active pipelines. In **Data Sync**, refresh and confirm any missing accounts, especially Google Ads and Meta Ads.

| Source | Runtime settings | Collection |
| --- | --- | --- |
| Localo | `LOCALO_MCP_TOKEN`, `LOCALO_ORG_ID` | Profile activity from day +3. Reviews and rankings are captured monthly. |
| Metricool | `METRICOOL_API_TOKEN`, `METRICOOL_USER_ID` | Daily platform values from day +1. The monthly report adds format breakdowns. |
| Google Ads | `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`. Set `GOOGLE_ADS_LOGIN_CUSTOMER_ID` for manager access. Optional `GOOGLE_ADS_API_VERSION` defaults to `v26`. | Account clicks, impressions, conversions, and spend from day +1. Confirm an INR account reporting in Asia/Kolkata. |
| Meta Ads | `META_ADS_ACCESS_TOKEN` with ads read access. Optional `META_ADS_API_VERSION` defaults to `v26.0`. `META_ADS_LEAD_ACTION_TYPES` defaults to `lead`. Set `META_ADS_CONTACT_ACTION_TYPES` for website contacts. | Account totals from day +1. Confirm an INR account reporting in Asia/Kolkata. Set the lead campaign IDs in Data Sync before collecting history. Cost per lead uses spend and results from those campaigns, including configured campaigns with spend and zero leads. |
| Mailchimp | `MAILCHIMP_API_KEY` | Campaigns scoped to the IST send date using the report counts available at the time of each poll. |
| Outreachable | `OUTREACHABLE_API_KEY` | Message status by IST creation date. The account's message-list endpoint must return complete history. If the feed reaches its 10,000-message limit, the worker withholds the total and logs a fetch error. |

## Scheduler and rollout

1. Have the database owner apply the pending Drizzle migrations through **0177** on the intended database. Deploy the app with the existing server-side `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `KPI_SYNC_SECRET`.
2. Use the secret-protected **GET** to check the schema, required environment variable names, and confirmed active mapping counts. Append `?probe=1` to make one sample API read for a confirmed account per source without saving any observations. In **Data Sync**, refresh profiles to see which accounts the credentials expose.
3. Configure the Hostinger or Coolify scheduler to **POST** at **02:00, 10:00 and 18:00 IST**. For a UTC scheduler use `30 4,12,20 * * *`. Duplicate requests within a slot are skipped. Use the runtime secret in the header.

   ```sh
   # Read-only readiness check
   curl -fsS -H "x-kpi-sync-secret: ${KPI_SYNC_SECRET}" \
     https://northstar.alcorgetaways.com/api/public/hooks/kpi-daily-sync

   # Scheduled request
   curl -fsS -X POST -H "x-kpi-sync-secret: ${KPI_SYNC_SECRET}" \
     https://northstar.alcorgetaways.com/api/public/hooks/kpi-daily-sync
   ```

4. Check **Data Sync** and the staff KPI panels for fetch failures and stability counts. Compare a completed month against provider reports using the same account, campaign scope, dates, time zone, and attribution settings. When ready to use the daily totals for monthly review, set `KPI_DAILY_MONTHLY_MATERIALIZATION=true`. This also switches off the legacy monthly hook in code.

## Locking and approval

Every date, including backfill, uses the same rule across all six sources. For example, `12 → 14 → 14 → 14` locks at `14`. Later runs skip the date. After ten successful checks without a stable known value, the date goes to management review. Management can reopen it with an audit reason.

The worker submits completed months once every required date has locked. Localo and Metricool add supplemental monthly metrics such as reviews, rankings, and content formats. Prior fetches are retained when unreviewed rows are refreshed. Confirmed and approved rows require management reconciliation. Completed daily totals can be reviewed after the usual third-day cutoff, with the same staff review and management approval.

## My Growth reconciliation

- Use the same hotel account, source, and date range in both systems. Some source cards use approved calendar months. For a pipeline that starts mid-month, its first daily total covers the days from pipeline start onward.
- For a Google Ads month with a verified export, the official account total takes precedence. The October 2026 Yadu’s Jawai account row reports 3,586 clicks, 27,188 impressions, 489.01 conversions, ₹1,12,124.28 spend, and ₹229.29 cost per conversion. Adding the printed daily rows gives 488.99 conversions and ₹1,12,124.26, because the displayed daily rows are rounded.
- Migration 0176 loads the Yadu’s Jawai October Meta export with ₹10,614.68 total spend and 45 website contacts. The five lead campaigns, including two with no reported leads, total ₹9,621.93 and 103 leads, or ₹93.42 per lead. Use those five campaign IDs to reproduce the lead scope in Ads Manager.
- Migration 0177 corrects the four audited Yadu’s Jawai October Localo metrics when the approved record still matches the audited figures. It preserves the original fetch and records the correction in source history.
- Compare Metricool publication views against content published during the period. For YouTube use views during the period. Profile views only use fields explicitly reported as profile or page visits.

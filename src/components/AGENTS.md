# Owner marketing source dashboard
- OwnerSourceDashboard reads only my_marketing_source_history; never query raw fetched tables as a hotel owner, because raw access is staff-only.
- Keep owner source normalization and monthly calculations in source-analytics.ts; mapping-specific review endpoints and already-monthly subscriber flows prevent false increments.
- OwnerAdsGrowth passes ownerAdsMain totals for its selected channel/weeks to GrowthDashboard cards; never sum monthly CPL or fall back to the last month, so cards agree with the range summary without changing read scope.
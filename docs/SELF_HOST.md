# Self-hosting North Star (Coolify on our Hostinger server)

Lovable keeps working unchanged; these settings only take effect where they are set.

## Build time (Coolify "build variables")
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`: our self-hosted API. Vite gives variables already in the build environment priority over the committed `.env`, so the `.env` (Lovable's values, needed by Lovable builds) stays in the repo and is overridden on our server. Check after each build: the browser bundle must not contain the Lovable `*.supabase.co` host.
- `NITRO_PRESET=node-server`. Start with `node .output/server/index.mjs`.

## Run time
- `SELF_HOST_API_ORIGIN`: https origin of our API (e.g. `https://nsr-api.example.com`). It's added to the CSP `connect-src` (https + wss). Unset = header unchanged.
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `KPI_SYNC_SECRET` (= DB `cron_secrets.kpi_source_sync`), plus the existing integration keys.
- Email (decision D3, Hostinger SMTP): `SMTP_USER` (mailbox address) and `SMTP_PASSWORD`. When both are set, `sendEmail` uses `smtp.hostinger.com:465` instead of the Lovable Gmail gateway. Attachments are not supported over SMTP yet: such messages fail loudly instead of sending without the file.

Values live in Coolify only, never in git or chat.

import { createFileRoute } from "@tanstack/react-router";
import { plausibleSecretHeader, secretsMatch } from "@/lib/security-rules";

async function canRun(request: Request) {
  const provided = request.headers.get("x-kpi-sync-secret");
  return plausibleSecretHeader(provided) && await secretsMatch(provided, process.env["KPI_SYNC_SECRET"] ?? "");
}

const privateHeaders = { "Cache-Control": "no-store" };

export const Route = createFileRoute("/api/public/hooks/kpi-daily-sync")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await canRun(request))) return new Response("Unauthorized", { status: 401, headers: privateHeaders });
        const { sourceCredentialsFromEnv } = await import("@/lib/kpi-source.server");
        const { dailyKpiReadiness } = await import("@/lib/kpi-daily-runner.server");
        try {
          const probe = new URL(request.url).searchParams.get("probe") === "1";
          return Response.json(await dailyKpiReadiness(sourceCredentialsFromEnv(), probe), { headers: privateHeaders });
        } catch (error) {
          console.error("[kpi-daily-readiness]", error);
          return Response.json({ error: "Check the server database credentials and daily KPI migrations." }, { status: 503, headers: privateHeaders });
        }
      },
      POST: async ({ request }) => {
        if (!(await canRun(request))) return new Response("Unauthorized", { status: 401, headers: privateHeaders });
        const { sourceCredentialsFromEnv } = await import("@/lib/kpi-source.server");
        const credentials = sourceCredentialsFromEnv();
        const { runDailyKpiSync } = await import("@/lib/kpi-daily-runner.server");
        const result = await runDailyKpiSync(credentials);
        return Response.json(result, { headers: privateHeaders });
      },
    },
  },
});

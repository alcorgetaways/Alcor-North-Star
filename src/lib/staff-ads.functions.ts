import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requirePasswordChanged } from "@/lib/password.functions";
import { monthKey } from "@/lib/kpi";
import type { GoogleAdsExport } from "@/lib/google-ads-export";

export const readStaffAdsExports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requirePasswordChanged])
  .inputValidator((input: unknown) => z.string().uuid().parse(input))
  .handler(async ({ data: pipelineId, context: { supabase, userId } }) => {
    const [clientRole, access, pipeline] = await Promise.all([
      supabase.rpc("has_role", { _user_id: userId, _role: "client" }),
      supabase.rpc("can_view_pipeline", { _client_pipeline_id: pipelineId }),
      supabase.from("client_pipelines")
        .select("client_id, pipelines!inner(code)")
        .eq("id", pipelineId)
        .eq("pipelines.code", "performance_marketing")
        .neq("status", "ended")
        .maybeSingle(),
    ]);

    if (clientRole.error || clientRole.data !== false ||
      access.error || access.data !== true || pipeline.error || !pipeline.data) {
      throw new Error("Active Performance Marketing pipeline access required.");
    }

    // The upload tables are server-only. Read the authorized hotel's completed exports.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const clientId = pipeline.data.client_id;
    const completedBefore = monthKey();
    const [google, meta] = await Promise.all([
      supabaseAdmin.from("google_ads_monthly_exports")
        .select("month, account_total, daily_totals")
        .eq("client_id", clientId)
        .lt("month", completedBefore)
        .order("month"),
      supabaseAdmin.from("meta_ads_monthly_exports")
        .select("month, total_spend, lead_spend, leads, website_contacts")
        .eq("client_id", clientId)
        .lt("month", completedBefore)
        .order("month"),
    ]);
    if (google.error || meta.error) throw new Error("Verified advertising exports could not be loaded.");

    return {
      googleExports: google.data.map((row) => ({
        month: row.month,
        accountTotal: row.account_total as GoogleAdsExport["accountTotal"],
        dailyTotals: row.daily_totals as GoogleAdsExport["dailyTotals"],
      })),
      sources: {
        google_ads: [],
        meta_ads: meta.data.map((row) => ({
          month: row.month,
          values: {
            spend: row.total_spend,
            lead_spend: row.lead_spend,
            leads: row.leads,
            website_contacts: row.website_contacts,
          },
        })),
      },
    };
  });

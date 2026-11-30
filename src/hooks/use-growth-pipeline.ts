import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useGrowthPipeline(clientId: string, code: string) {
  return useQuery({
    queryKey: ["owner-growth-pipeline", clientId, code],
    enabled: Boolean(clientId && code),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_pipelines")
        .select("id, start_date, clients(is_internal), pipelines!inner(code)")
        .eq("client_id", clientId)
        .eq("pipelines.code", code)
        .neq("status", "ended")
        .maybeSingle();
      if (error) throw error;
      return {
        id: data?.id,
        start: data?.clients?.is_internal ? null : (data?.start_date ?? null),
      };
    },
  });
}

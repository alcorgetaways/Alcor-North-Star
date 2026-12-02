import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type DailyRow = {
  id: string;
  day: string;
  source: string;
  client_pipeline_id: string;
  mapping_id: string;
  status: "open" | "locked" | "not_settled";
  fetch_count: number;
  same_answer_count: number;
};

const formatSource = (source: string) => ({
  localo: "Google Profile",
  metricool: "Social / Metricool",
  google_ads: "Google Ads",
  meta_ads: "Meta Ads",
  mailchimp: "Mailchimp",
  outreachable: "Outreachable",
} as Record<string, string>)[source] ?? source;

/** Management-only review surface for open/closed daily source observations. */
export function KpiDailyReview({ source }: { source: "localo" | "metricool" | "google_ads" | "meta_ads" | "mailchimp" | "outreachable" }) {
  const { isManager } = useAuth();
  const queryClient = useQueryClient();
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["kpi-daily-review", source],
    enabled: isManager,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("kpi_daily_values")
        .select("id,day,source,client_pipeline_id,mapping_id,status,fetch_count,same_answer_count")
        .eq("source", source)
        .order("day", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data as DailyRow[];
    },
  });

  if (!isManager) return null;
  const reopen = async (row: DailyRow) => {
    const reason = window.prompt(`Why should ${row.day} be reopened? Enter at least 10 characters.`);
    if (reason == null) return;
    if (reason.trim().length < 10) {
      toast.error("Please enter a reason of at least 10 characters");
      return;
    }
    const { error } = await supabase.rpc("reopen_kpi_daily_value", { _id: row.id, _reason: reason.trim() });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${row.day} reopened; earlier fetch history was preserved`);
    await queryClient.invalidateQueries({ queryKey: ["kpi-daily-review", source] });
  };

  return (
    <section className="card-surface mt-5 space-y-3 rounded-xl p-4" aria-label={`${formatSource(source)} daily fetch review`}>
      <div>
        <h3 className="font-heading text-base font-semibold">Daily fetch stability · {formatSource(source)}</h3>
        <p className="text-sm text-muted-foreground">Three matching known snapshots lock a day. Ten successful but changing or unknown answers need management review.</p>
      </div>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading daily observations…</p> : rows.length ? (
        <div className="divide-y divide-border">
          {rows.map((row) => (
            <div className="flex flex-wrap items-center justify-between gap-3 py-2" key={row.id}>
              <div className="min-w-0">
                <p className="text-sm font-medium">{row.day} <span className="text-muted-foreground">· {row.client_pipeline_id.slice(0, 8)} · mapping {row.mapping_id.slice(0, 8)}</span></p>
                <p className="text-xs text-muted-foreground">{row.fetch_count} checks · {row.same_answer_count}/3 same</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={row.status === "locked" ? "default" : "secondary"}>{row.status.replace("_", " ")}</Badge>
                {row.status !== "open" ? <Button type="button" size="sm" variant="outline" onClick={() => void reopen(row)}>Reopen</Button> : null}
              </div>
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-muted-foreground">No daily observations yet. The scheduled fetch starts after the migration is applied and the scheduler is configured.</p>}
    </section>
  );
}

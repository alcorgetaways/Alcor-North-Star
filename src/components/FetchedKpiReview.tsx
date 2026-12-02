import { useState } from "react";
import { ConfirmButton } from "@/components/ConfirmButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FETCHED_QUERY_PREFIXES, fetchedCorrectionOpen, fetchedRowOpen } from "@/lib/kpi-review";
import { fetchedLabel } from "@/components/FetchedSourcePanel";
type Fetched = { id: string; source: string; month: string; is_partial: boolean; raw_data: { aggregation?: string } | null; fetched_at: string; fetched_values: Record<string, number | null>; corrected_values: Record<string, number | null> | null; status: string; kpi_source_mappings?: { external_name: string } | null };
export function FetchedKpiReview({ cp, month }: { cp: string; month: string }) {
  const { isManager } = useAuth(); const qc = useQueryClient();
  const { data: rows = [], isLoading, error } = useQuery({ queryKey: ["fetched-kpis", cp, month], enabled: !!cp, queryFn: async () => {
    const { data, error } = await supabase.from("kpi_fetched_values").select("*, kpi_source_mappings(external_name)").eq("client_pipeline_id", cp).eq("source", "localo").eq("month", month).eq("is_partial", false); if (error) throw error; return data as unknown as Fetched[];
  } });
  const { data: startDate } = useQuery({ queryKey: ["cp-start", cp], enabled: !!cp, queryFn: async () => {
    const { data, error } = await supabase.from("client_pipelines").select("start_date").eq("id", cp).single(); if (error) throw error; return String(data.start_date ?? "").slice(0, 7);
  } });
  if (isLoading) return <p className="py-2 text-sm text-muted-foreground">Loading fetched source values…</p>;
  if (error) return <p role="alert" className="py-2 text-sm text-destructive">Could not load Localo values for this month.</p>;
  if (!rows.length) return <p className="py-2 text-sm text-muted-foreground">No Localo fetch exists for this month. The manual entry below will not change the fetched performance data.</p>;
  return <div className="space-y-4"><p className="text-xs text-muted-foreground">You can correct any completed fetch before management approves it. Saving a correction updates GBP Performance immediately; the original fetched values remain visible.</p>{rows.map((row) => <FetchedRow key={row.id} row={row} isManager={isManager} beforeAlcor={!!startDate && row.month.slice(0, 7) < startDate} refresh={() => { for (const k of FETCHED_QUERY_PREFIXES) void qc.invalidateQueries({ queryKey: [...k] }); }} />)}</div>;
}
function FetchedRow({ row, isManager, beforeAlcor, refresh }: { row: Fetched; isManager: boolean; beforeAlcor: boolean; refresh: () => void }) {
  const [edits, setEdits] = useState<Record<string,string>>({}); const [busy, setBusy] = useState(false);
  const at = new Date();
  const open = fetchedRowOpen({ ...row, daily_collection: row.raw_data?.aggregation ?? null }, at);
  const canCorrect = fetchedCorrectionOpen(row, at);
  async function save(action: "save" | "confirm" | "approve"): Promise<boolean> {
    setBusy(true);
    try {
      const current = { ...row.fetched_values, ...row.corrected_values };
      for (const [k, v] of Object.entries(edits)) {
        if (v.trim() === "") current[k] = null;
        else {
          const value = Number(v);
          if (!Number.isFinite(value) || value < 0) throw new Error(`${fetchedLabel(k)} must be a non-negative number`);
          current[k] = value;
        }
      }
      const { error } = action === "approve" ? await supabase.rpc("approve_fetched_kpis", { _id: row.id }) : await supabase.rpc("review_fetched_kpis", { _id: row.id, _values: current, _confirm: action === "confirm" });
      if (error) throw error; toast.success(action === "approve" ? "Localo values approved" : "Corrections saved to GBP Performance"); refresh(); return true;
    } catch(e) { toast.error(e instanceof Error ? e.message : "Review failed"); return false; } finally { setBusy(false); }
  }
  return <section className="space-y-3 border-y border-border py-4"><h3 className="font-semibold">Fetched from {row.source}{row.kpi_source_mappings?.external_name ? ` · ${row.kpi_source_mappings.external_name}` : ""} · {row.status}</h3>{beforeAlcor && <p className="text-xs font-medium text-amber-700">Before Alcor — historic context; does not count toward targets or scorecards</p>}<p className="text-xs text-muted-foreground">Fetched {new Date(row.fetched_at).toLocaleString("en-IN")} · correction edits are available until management approval</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(row.fetched_values).map(([key,value]) => <div key={key}><Label>{fetchedLabel(key)}</Label><p className="text-xs text-muted-foreground">Fetched: {value ?? "Not available"}</p><Input type="number" min="0" step="any" value={edits[key] ?? String(row.corrected_values?.[key] ?? value ?? "")} onChange={(e) => setEdits((v) => ({ ...v, [key]: e.target.value }))} disabled={!canCorrect || row.status === "approved" || isManager} /></div>)}</div>
    <div className="flex flex-wrap gap-2">{!isManager && <><Button variant="outline" disabled={!canCorrect || busy || row.status === "approved"} onClick={() => save("save")}>Save corrections</Button><ConfirmButton doneLabel="Confirmed" disabled={!open || busy || row.status === "approved"} onConfirm={() => save("confirm")}>Confirm for management</ConfirmButton></>}{isManager && row.status === "confirmed" && <ConfirmButton doneLabel="Approved" disabled={busy} onConfirm={() => save("approve")}>Approve source values</ConfirmButton>}</div>
  </section>;
}

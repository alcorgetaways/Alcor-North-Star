import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIST } from "@/lib/launch";
import { currency } from "@/lib/kpi";

export const Route = createFileRoute("/_authenticated/cash-flow")({
  head: () => ({ meta: [{ title: "Cash Flow — Alcor North Star" }] }),
  component: CashFlowPage,
});

type Category = "debit" | "credit" | "bad_debt";
type CashFlowItem = {
  id: string;
  entry_date: string;
  category: Category;
  party_name: string;
  amount: number | string;
  due_date: string;
  remarks: string;
  as_per_gst: boolean;
  complaint_filed: boolean;
  sort_order: number;
};

const emptyItem = (entryDate: string, category: Category, sortOrder: number): CashFlowItem => ({
  id: newRowId(), entry_date: entryDate, category, party_name: "", amount: "", due_date: "", remarks: "", as_per_gst: false, complaint_filed: false, sort_order: sortOrder,
});

function newRowId() {
  return globalThis.crypto?.randomUUID?.() ?? "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const n = Math.floor(Math.random() * 16);
    return (ch === "x" ? n : (n & 0x3) | 0x8).toString(16);
  });
}

function CashFlowPage() {
  const [entryDate, setEntryDate] = useState(todayIST);
  const [accountBalance, setAccountBalance] = useState("0");
  const [items, setItems] = useState<CashFlowItem[]>([]);
  const qc = useQueryClient();
  const db = supabase as any;

  const { data, isLoading, error } = useQuery({
    queryKey: ["cash-flow-day", entryDate],
    queryFn: async () => {
      const [dayResult, itemResult] = await Promise.all([
        db.from("cash_flow_days").select("entry_date, account_balance").eq("entry_date", entryDate).maybeSingle(),
        db.from("cash_flow_items").select("*").eq("entry_date", entryDate).order("sort_order").order("created_at"),
      ]);
      if (dayResult.error) throw dayResult.error;
      if (itemResult.error) throw itemResult.error;
      return { entryDate, day: dayResult.data, items: (itemResult.data ?? []) as CashFlowItem[] };
    },
  });

  useEffect(() => {
    if (data?.entryDate !== entryDate) return;
    setAccountBalance(String(data?.day?.account_balance ?? 0));
    setItems(data?.items ?? []);
  }, [data, entryDate]);

  const totals = useMemo(() => {
    const sum = (category: Category) => items.filter((item) => item.category === category)
      .reduce((total, item) => total + (Number(item.amount) || 0), 0);
    const payables = sum("debit");
    const receivables = sum("credit");
    const badDebts = sum("bad_debt");
    const balance = Number(accountBalance) || 0;
    return { payables, receivables, badDebts, balance, closing: balance + receivables - payables - badDebts };
  }, [items, accountBalance]);

  const save = useMutation({
    mutationFn: async () => {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      const { error: dayError } = await db.from("cash_flow_days").upsert({
        entry_date: entryDate, account_balance: Number(accountBalance) || 0, created_by: userId, updated_by: userId, updated_at: new Date().toISOString(),
      }, { onConflict: "entry_date" });
      if (dayError) throw dayError;
      if (items.length) {
        const existingIds = new Set((data?.items ?? []).map((item: CashFlowItem) => item.id));
        const rows = items.map((item) => ({
          ...item,
          entry_date: entryDate,
          party_name: item.party_name.trim(),
          amount: Number(item.amount) || 0,
          due_date: item.due_date || null,
          remarks: item.remarks.trim(),
          ...(!existingIds.has(item.id) ? { created_by: userId } : {}),
          updated_by: userId,
          updated_at: new Date().toISOString(),
        }));
        const { error: itemError } = await db.from("cash_flow_items").upsert(rows, { onConflict: "id" });
        if (itemError) throw itemError;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cash-flow-day", entryDate] });
      toast.success("Cash flow saved.");
    },
    onError: (e: Error) => toast.error(`Could not save cash flow: ${e.message}`),
  });

  const addItem = (category: Category) => setItems((current) => [
    ...current,
    emptyItem(entryDate, category, current.filter((item) => item.category === category).length),
  ]);
  const updateItem = (id: string, patch: Partial<CashFlowItem>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));

  return (
    <div className="space-y-6">
      <PageHeader title="Cash Flow" description="Daily payables, receivables, bad debts and cash position." />
      <section className="card-surface space-y-5 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="grid gap-1 text-small text-muted-foreground">
            Report date
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="w-48" />
          </label>
          <Button onClick={() => save.mutate()} disabled={save.isPending || isLoading || !!error}>
            <Save className="mr-2 h-4 w-4" /> {save.isPending ? "Saving…" : "Save cash flow"}
          </Button>
        </div>
        {error ? <p role="alert" className="text-small text-destructive">Could not load this day’s cash flow: {(error as Error).message}</p> : null}

        <EntryTable title="DEBIT – Payables / Expenses" category="debit" items={items} addItem={addItem} updateItem={updateItem} />
        <EntryTable title="CREDIT – Receivables" category="credit" items={items} addItem={addItem} updateItem={updateItem} />

        <EntryTable title="BAD DEBTS" category="bad_debt" items={items} addItem={addItem} updateItem={updateItem} showGstAndComplaint />

        <section className="rounded-lg border border-border/70 p-4">
          <h2 className="text-card-title font-semibold">Bank / Account Balance</h2>
          <label className="mt-3 block max-w-sm text-small text-muted-foreground">
            Account Balance
            <Input type="number" step="0.01" value={accountBalance} onChange={(e) => setAccountBalance(e.target.value)} className="mt-1" />
          </label>
        </section>

        <section className="rounded-lg border border-border/70 p-4">
          <h2 className="text-card-title font-semibold">SUMMARY – TODAY CASH POSITION</h2>
          <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
            <SummaryValue label="Total Payables (Debit)" value={totals.payables} />
            <SummaryValue label="Total Receivables (Credit)" value={totals.receivables} />
            <SummaryValue label="Total Bad Debts" value={totals.badDebts} />
            <SummaryValue label="Account Balance" value={totals.balance} />
            <SummaryValue label="Closing Balance" value={totals.closing} emphasize />
          </dl>
          <p className="mt-4 text-label text-muted-foreground">Closing Balance = Account Balance + Total Receivables (Credit) − Total Payables (Debit) − Total Bad Debts. Totals update as amounts are entered.</p>
        </section>
      </section>
    </div>
  );
}

function SummaryValue({ label, value, emphasize = false }: { label: string; value: number; emphasize?: boolean }) {
  return <div className="rounded-md bg-muted/40 p-3"><dt className="text-label text-muted-foreground">{label}</dt><dd className={`mt-1 text-card-title tabular-nums ${emphasize ? "font-semibold text-foreground" : ""}`}>{currency(value)}</dd></div>;
}

function EntryTable({
  title, category, items, addItem, updateItem, showGstAndComplaint = false,
}: {
  title: string;
  category: Category;
  items: CashFlowItem[];
  addItem: (category: Category) => void;
  updateItem: (id: string, patch: Partial<CashFlowItem>) => void;
  showGstAndComplaint?: boolean;
}) {
  const filtered = items.filter((item) => item.category === category);
  const columns = showGstAndComplaint ? "grid-cols-[minmax(130px,1.2fr)_minmax(100px,.8fr)_minmax(130px,1fr)_minmax(150px,1.2fr)_minmax(115px,.8fr)_minmax(125px,.9fr)]" : "grid-cols-[minmax(150px,1.2fr)_minmax(110px,.8fr)_minmax(140px,1fr)_minmax(180px,1.4fr)]";
  return (
    <section className="rounded-lg border border-border/70 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-card-title font-semibold">{title}</h2>
        <Button variant="outline" size="sm" onClick={() => addItem(category)}><Plus className="mr-1 h-4 w-4" /> Add row</Button>
      </div>
      <div className="mt-3 overflow-x-auto">
        <div className="min-w-[760px]">
          <div className={`grid ${columns} gap-2 border-b px-1 pb-2 text-label font-medium text-muted-foreground`}>
            <span>Party Name</span><span>Amount</span><span>Due Date</span><span>Remarks</span>
            {showGstAndComplaint ? <><span>As per GST</span><span>Complain Filed</span></> : null}
          </div>
          {filtered.length ? filtered.map((item) => (
            <div key={item.id} className={`grid ${columns} items-center gap-2 border-b border-border/50 py-2 last:border-0`}>
              <Input aria-label="Party Name" value={item.party_name} onChange={(e) => updateItem(item.id, { party_name: e.target.value })} />
              <Input aria-label="Amount" type="number" min="0" step="0.01" value={item.amount} onChange={(e) => updateItem(item.id, { amount: e.target.value })} />
              <Input aria-label="Due Date" type="date" value={item.due_date ?? ""} onChange={(e) => updateItem(item.id, { due_date: e.target.value })} />
              <Input aria-label="Remarks" value={item.remarks} onChange={(e) => updateItem(item.id, { remarks: e.target.value })} />
              {showGstAndComplaint ? <>
                <label className="flex items-center gap-2 text-small"><input type="checkbox" checked={item.as_per_gst} onChange={(e) => updateItem(item.id, { as_per_gst: e.target.checked })} /> Yes</label>
                <label className="flex items-center gap-2 text-small"><input type="checkbox" checked={item.complaint_filed} onChange={(e) => updateItem(item.id, { complaint_filed: e.target.checked })} /> Yes</label>
              </> : null}
            </div>
          )) : <p className="px-1 py-4 text-small text-muted-foreground">No records for this date. Select Add row to enter one.</p>}
        </div>
      </div>
    </section>
  );
}

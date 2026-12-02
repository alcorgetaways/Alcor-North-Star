import { useState, type ReactNode } from "react";
import { GrowthRangeContext } from "@/hooks/use-growth-range";
import { monthEnd } from "@/lib/reporting-range";
import { addMonths, clipPeriod, lastCompleteMonth, periodOptions, type Compare, type Granularity } from "@/lib/source-analytics";
import { monthLabel } from "@/lib/kpi";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function usePeriod(allMonths: string[] = []) {
  const [gran, setGran] = useState<Granularity>("month");
  const [compare, setCompare] = useState<Compare>("previous");
  const [anchorSel, setAnchor] = useState<string>("");
  const last = lastCompleteMonth();
  // Keep the period control usable for a newly added property before Localo has
  // returned any rows for it. The fetch range starts in January two years back.
  const first = `${Number(last.slice(0, 4)) - 2}-01`;
  const calendarMonths: string[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) calendarMonths.push(month);
  const complete = calendarMonths.length ? calendarMonths : allMonths.filter((m) => m <= last);
  const opts = periodOptions(gran, complete);
  const anchor = opts.includes(anchorSel) ? anchorSel : (opts[0] ?? last);
  const c = clipPeriod(gran, anchor, compare, last);
  const months = c.months.length ? c.months : [last];
  return { gran, setGran, compare, setCompare, anchor, setAnchor, opts, last, months, cmp: c.cmp, label: c.label, cmpLabel: c.cmpLabel, partial: c.partial };
}
export type Period = ReturnType<typeof usePeriod>;

export function PeriodBar({ p, children, showComparison = true }: { p: Period; children?: ReactNode; showComparison?: boolean }) {
  return (
    <div className="card-surface flex flex-wrap items-center gap-3 px-4 py-3">
      <ToggleGroup aria-label="Reporting frequency" type="single" value={p.gran} onValueChange={(v) => v && p.setGran(v as Granularity)} className="rounded-md border border-border p-0.5">
        {(["month", "quarter", "year", "ytd"] as const).map((g) => (
          <ToggleGroupItem key={g} value={g} size="sm" className="px-3 text-small data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
            {g === "ytd" ? "Year-to-date" : g.charAt(0).toUpperCase() + g.slice(1)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Select value={p.anchor} onValueChange={p.setAnchor}>
        <SelectTrigger aria-label="Reporting period" className="h-9 w-56"><SelectValue /></SelectTrigger>
        <SelectContent>
          {p.opts.map((o) => <SelectItem key={o} value={o}>{clipPeriod(p.gran, o, p.compare, p.last).label}</SelectItem>)}
        </SelectContent>
      </Select>
      {children}
      {showComparison ? <div className="ml-auto flex flex-wrap items-center gap-2 text-small text-muted-foreground">
        Compare to
        <Select value={p.compare} onValueChange={(v) => p.setCompare(v as Compare)}>
          <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="previous">Previous period</SelectItem>
            <SelectItem value="last_year">Same period last year</SelectItem>
          </SelectContent>
        </Select>
        <span className="hidden text-label lg:inline">{p.cmpLabel}</span>
      </div> : null}
      <p className="w-full text-label text-muted-foreground">
        Complete months only — {monthLabel(addMonths(p.last, 1))} is still running (India time) and is never counted.{showComparison && p.partial ? " Partial period: compared with the same months of the comparison period." : ""}
      </p>
    </div>
  );
}

export function CompletedPeriodScope({ p, children }: { p: Period; children: ReactNode }) {
  const first = p.months[0] ?? p.last;
  const last = p.months.at(-1) ?? p.last;
  return <GrowthRangeContext.Provider value={{ range: { from: first, to: monthEnd(last) }, select: () => undefined }}>
    {children}
  </GrowthRangeContext.Provider>;
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { GrowthRangeContext, useGrowthRange, type RangeState } from "@/hooks/use-growth-range";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  completedReportingRange,
  istToday,
  rangeLabel,
  monthStart,
  plusMonths,
  validDate,
  type GrowthRangePreset,
  type ReportingRange,
} from "@/lib/reporting-range";

export function GrowthRangeProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(istToday);
  const [selection, setSelection] = useState<ReportingRange | GrowthRangePreset>("last");
  useEffect(() => {
    const refresh = () => setToday(istToday());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const range = typeof selection === "string" ? completedReportingRange(selection, today) : selection;
  return (
    <GrowthRangeContext.Provider value={{ range, select: setSelection, today, selectPreset: setSelection }}>
      {children}
    </GrowthRangeContext.Provider>
  );
}

const presets: Array<[GrowthRangePreset, string]> = [
  ["last", "Last Month"],
  ["60", "Last 2 Months"],
  ["90", "Last 3 Months"],
  ["all", "Since Start (All Time)"],
];
const calendarDate = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(0);
  value.setFullYear(year!, month! - 1, day!);
  value.setHours(12, 0, 0, 0);
  return value;
};
const calendarKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");

export function GrowthRangePicker({ label = "Reporting date range" }: { label?: string }) {
  const scope = useGrowthRange();
  if (!scope) return null;
  return <RangePopover label={label} {...scope} />;
}

function RangePopover({ range, select, selectPreset, today: providerToday, label }: RangeState & { label: string }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => calendarDate(range.to));
  const [anchor, setAnchor] = useState<string | null>(null);
  const startInput = useRef<HTMLInputElement>(null);
  const today = providerToday ?? istToday();
  const latest = completedReportingRange("last", today).to;
  const valid = validDate(from) && validDate(to) && from <= to && to <= latest;

  function apply(next: ReportingRange) {
    if (!validDate(next.to) || next.to > latest || (next.from && (!validDate(next.from) || next.from > next.to))) return;
    select(next);
    setOpen(false);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setFrom(range.from ?? "");
          setTo(range.to);
          setCalendarMonth(calendarDate(range.to));
          setAnchor(null);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={label + ": " + rangeLabel(range)}
          className="h-auto min-h-10 max-w-full whitespace-normal rounded-full border-transparent bg-card px-4 text-left shadow-sm"
        >
          <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
          <span>{rangeLabel(range)}</span>
          <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex max-h-[90dvh] w-[min(96vw,32rem)] flex-col overflow-hidden p-0"
      >
        <div className="grid min-h-0 flex-1 overflow-auto sm:grid-cols-[10rem_minmax(0,1fr)]">
          <div className="grid grid-cols-2 content-start gap-0.5 border-b border-border bg-muted/20 p-2 sm:grid-cols-1 sm:border-r sm:border-b-0">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="col-span-full justify-start bg-muted font-semibold sm:col-span-1"
              onClick={() => startInput.current?.focus()}
            >
              Custom
            </Button>
            {presets.map(([id, title]) => {
              const next = completedReportingRange(id, today);
              const active = next.from === range.from && next.to === range.to;
              return (
                <Button
                  key={id}
                  type="button"
                  size="sm"
                  variant={active ? "secondary" : "ghost"}
                  aria-pressed={active}
                  className="h-auto min-h-8 justify-start whitespace-normal px-2 text-left"
                  onClick={() => {
                    if (selectPreset) {
                      selectPreset(id);
                      setOpen(false);
                    } else {
                      apply(next);
                    }
                  }}
                >
                  {title}
                  {id === "60" ? " (60 days)" : id === "90" ? " (90 days)" : ""}
                </Button>
              );
            })}
          </div>
          <div className="min-w-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2 p-3">
              <label className="min-w-0 space-y-1 text-xs font-medium">
                Start date
                <Input
                  ref={startInput}
                  aria-label="From"
                  type="date"
                  max={latest}
                  value={from}
                  onChange={(event) => {
                    const value = event.target.value;
                    setFrom(value);
                    setAnchor(null);
                    if (validDate(value) && value <= latest) setCalendarMonth(calendarDate(value));
                  }}
                />
              </label>
              <span className="pb-2 text-muted-foreground" aria-hidden="true">
                –
              </span>
              <label className="min-w-0 space-y-1 text-xs font-medium">
                End date
                <Input
                  aria-label="To"
                  type="date"
                  max={latest}
                  value={to}
                  onChange={(event) => {
                    const value = event.target.value;
                    setTo(value);
                    setAnchor(null);
                    if (validDate(value) && value <= latest) setCalendarMonth(calendarDate(value));
                  }}
                />
              </label>
            </div>
            {from > latest || to > latest ? (
              <p role="alert" className="px-3 pb-2 text-xs text-destructive">
                Choose dates through the end of the last completed month.
              </p>
            ) : validDate(from) && validDate(to) && from > to ? (
              <p role="alert" className="px-3 pb-2 text-xs text-destructive">
                End date must be on or after the start date.
              </p>
            ) : null}
            <div className="flex items-center gap-1 border-y border-border px-3 py-2">
              <Input
                type="month"
                aria-label="Jump to month"
                max={latest.slice(0, 7)}
                value={calendarKey(calendarMonth).slice(0, 7)}
                className="mr-auto h-8 max-w-40"
                onChange={(event) => {
                  const date = event.target.value + "-01";
                  if (validDate(date) && date <= latest) setCalendarMonth(calendarDate(date));
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Previous calendar month"
                className="size-8"
                onClick={() =>
                  setCalendarMonth(calendarDate(plusMonths(calendarKey(calendarMonth), -1)))
                }
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Next calendar month"
                className="size-8"
                disabled={monthStart(calendarKey(calendarMonth)) >= monthStart(latest)}
                onClick={() =>
                  setCalendarMonth(calendarDate(plusMonths(calendarKey(calendarMonth), 1)))
                }
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
            <div
              key={monthStart(calendarKey(calendarMonth))}
              role="region"
              aria-label="Scrollable calendar months"
              tabIndex={0}
              className="h-[min(43dvh,25rem)] overflow-y-auto overscroll-contain"
            >
              <Calendar
                mode="range"
                month={calendarMonth}
                numberOfMonths={
                  Array.from({ length: 4 }, (_, index) =>
                    plusMonths(calendarKey(calendarMonth), index),
                  ).filter((date) => date <= latest).length
                }
                hideNavigation
                showOutsideDays={false}
                selected={
                  validDate(from)
                    ? { from: calendarDate(from), to: valid ? calendarDate(to) : undefined }
                    : undefined
                }
                endMonth={calendarDate(latest)}
                disabled={{ after: calendarDate(latest) }}
                today={calendarDate(today)}
                className="w-full px-3 py-2 [--cell-size:2.1rem]"
                classNames={{
                  root: "w-full",
                  months: "flex w-full flex-col gap-3",
                  month_caption: "flex h-8 items-center border-b border-border px-1",
                }}
                onDayClick={(day, modifiers, event) => {
                  if (modifiers["disabled"]) return;
                  const key = calendarKey(day);
                  if (event.detail === 2) {
                    apply({ from: key, to: key });
                    return;
                  }
                  if (!anchor) {
                    setAnchor(key);
                    setFrom(key);
                    setTo("");
                    return;
                  }
                  setFrom(anchor <= key ? anchor : key);
                  setTo(anchor <= key ? key : anchor);
                  setAnchor(null);
                }}
              />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-popover px-3 py-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={!valid} onClick={() => apply({ from, to })}>
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

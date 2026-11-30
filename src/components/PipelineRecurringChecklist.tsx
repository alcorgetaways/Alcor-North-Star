import { useState } from "react";
import { CalendarDays, Circle, Repeat2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import {
  GBP_DM_RECURRING_CHECKLIST,
  GBP_DM_RECURRING_CHECKLIST_EMAIL,
  PIPELINE_RECURRING_CHECKLISTS,
  WEBSITE_SEO_DM_RECURRING_CHECKLIST,
  type RecurringCadence,
} from "@/lib/pipeline-recurring-checklists";

const PERIODS: Array<{ value: RecurringCadence; label: string }> = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

const GBP_DM_PERIODS: Array<{ value: RecurringCadence; label: string }> = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
];

export function PipelineRecurringChecklist({ code }: { code: string }) {
  const [period, setPeriod] = useState<RecurringCadence>("daily");
  const { user } = useAuth();
  const email = user?.email?.trim().toLowerCase();
  const isAnjuAccount = email === GBP_DM_RECURRING_CHECKLIST_EMAIL && (code === "gbp" || code === "website_seo");
  const tasks = isAnjuAccount
    ? code === "gbp" ? GBP_DM_RECURRING_CHECKLIST : WEBSITE_SEO_DM_RECURRING_CHECKLIST
    : PIPELINE_RECURRING_CHECKLISTS[code] ?? [];
  const periods = isAnjuAccount ? GBP_DM_PERIODS : PERIODS;
  const selectedPeriod = periods.some((item) => item.value === period) ? period : "daily";
  const visibleTasks = tasks.filter((task) => task.cadence === selectedPeriod);
  const titleId = `pipeline-recurring-checklist-title-${code}`;
  if (!tasks.length) return null;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Repeat2 className="h-4 w-4 text-gold" aria-hidden="true" />
            <h2 id={titleId} className="text-section-title font-semibold">Recurring pipeline checklist</h2>
          </div>
          <p className="mt-1 text-label text-muted-foreground">Standard daily, weekly and monthly work for this pipeline. Launch-only steps stay in the onboarding checklist.</p>
        </div>
        <div role="group" aria-label="Recurring checklist frequency" className="inline-flex rounded-lg border border-border bg-background p-1">
          {periods.map(({ value, label }) => {
            const count = tasks.filter((task) => task.cadence === value).length;
            return (
              <button key={value} type="button" aria-pressed={selectedPeriod === value} onClick={() => setPeriod(value)} className={`rounded-md px-3 py-1.5 text-label font-medium transition-colors ${selectedPeriod === value ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
                {label}<span className="ml-1.5 opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {visibleTasks.length ? (
        <ul className="grid gap-2 md:grid-cols-2">
          {visibleTasks.map((task, index) => (
            <li key={`${task.title}-${index}`} className="flex gap-3 rounded-xl border border-border/80 bg-background/70 p-3.5">
              <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{task.title}</p>
                {task.detail ? <p className="mt-1 text-label leading-relaxed text-muted-foreground">{task.detail}</p> : null}
                {task.tiers ? <div className="mt-2 flex flex-wrap gap-1">{task.tiers.map((tier) => <Badge key={tier} variant="outline" className="text-[0.65rem]">{tier} plan</Badge>)}</div> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <CalendarDays className="h-4 w-4" aria-hidden="true" />No {period} recurring tasks are listed for this pipeline.
        </div>
      )}
    </section>
  );
}

import { GrowthRangeContext } from "@/hooks/use-growth-range";
import { plusDays, plusMonths, type ReportingRange } from "@/lib/reporting-range";
import type { ReactNode } from "react";
import { CompletedPeriodScope, PeriodBar, usePeriod } from "@/components/PerformancePeriodBar";
import { OwnerCommunicationGrowth } from "@/components/CommunicationGrowth";
import { OwnerSourceDashboard } from "@/components/OwnerSourceDashboard";

export function hasSharedGrowth(code: string) {
  return ["gbp", "social_media", "email_marketing", "whatsapp"].includes(code);
}

export function SharedStaffGrowth({ code, clientId, month, months, propertyPicker }: { code: string; clientId: string; month: string; months?: string[]; propertyPicker?: ReactNode }) {
  const period = usePeriod();
  const first = months?.[0];
  const last = months?.at(-1);
  const range: ReportingRange | undefined = first && last
    ? { from: first.slice(0, 7) + "-01", to: plusDays(plusMonths(last.slice(0, 7) + "-01", 1), -1) }
    : undefined;
  const displayMonth = range ? month : (period.months.at(-1) ?? period.last);
  const cards = code === "gbp" || code === "social_media" ? (
        <OwnerSourceDashboard staff source={code === "gbp" ? "localo" : "metricool"} clientId={clientId} month={displayMonth} actions={null} />
      ) : (
        <OwnerCommunicationGrowth staff source={code === "email_marketing" ? "mailchimp" : "outreachable"} clientId={clientId} month={displayMonth} actions={null} />
      );
  return range
    ? <GrowthRangeContext.Provider value={{ range, select: () => undefined }}>{cards}</GrowthRangeContext.Provider>
    : <>
      <PeriodBar p={period} showComparison={false}>{propertyPicker}</PeriodBar>
      <CompletedPeriodScope p={period}>{cards}</CompletedPeriodScope>
    </>;
}

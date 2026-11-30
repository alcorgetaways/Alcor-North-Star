import { createContext, useContext } from "react";
import type { ReportingRange } from "@/lib/reporting-range";

export type RangeState = { range: ReportingRange; select: (range: ReportingRange) => void };
export const GrowthRangeContext = createContext<RangeState | null>(null);
export function useGrowthRange() {
  return useContext(GrowthRangeContext);
}

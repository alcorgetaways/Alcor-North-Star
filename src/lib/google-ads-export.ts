import { includesMonth, monthEnd, plusDays, type ReportingRange } from "./reporting-range";

type Totals = [clicks: number, impressions: number, conversionHundredths: number, paise: number];

export type GoogleAdsExport = {
  month: string;
  accountTotal: Totals;
  dailyTotals: Record<string, Totals>;
};

const fixed = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
export const formatAdsDecimal = (value: number) => value.toLocaleString("en-IN", fixed);
export const formatAdsCurrency = (value: number) => "₹" + formatAdsDecimal(value);

export function googleAdsRange(rows: GoogleAdsExport[], range: ReportingRange) {
  return rows.flatMap(({ month, accountTotal, dailyTotals }) => {
    if (includesMonth(range, month)) return [{ month, totals: accountTotal }];
    const from = range.from && range.from > month ? range.from : month;
    const end = monthEnd(month);
    const to = range.to < end ? range.to : end;
    const days: Totals[] = [];
    for (let date = from; date <= to; date = plusDays(date, 1)) {
      const totals = dailyTotals[date];
      if (!totals) return [];
      days.push(totals);
    }
    return days.length ? [{ month, totals: sumAdsTotals(days) }] : [];
  });
}

export function sumAdsTotals(rows: Totals[]) {
  return rows.reduce<Totals>(
    ([clicks, impressions, conversions, paise], row) => [
      clicks + row[0],
      impressions + row[1],
      conversions + row[2],
      paise + row[3],
    ],
    [0, 0, 0, 0],
  );
}

export function googleAdsMetrics([clicks, impressions, conversions, paise]: Totals) {
  return {
    clicks,
    impressions,
    conversions: conversions / 100,
    spend: paise / 100,
    cpa: conversions ? paise / conversions : null,
  };
}

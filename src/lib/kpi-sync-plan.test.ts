import { expect, it } from "vitest";
import { historyPlan, runQueue } from "./kpi-sync-plan";

// 26 Oct 2026 10:00 UTC = 15:30 IST — the running IST month is October, last complete is September.
const NOW = new Date("2026-10-26T10:00:00Z");

it("never includes the running IST month", () => {
  expect(historyPlan({ startDate: "2026-08-14", source: "metricool", now: NOW })).toEqual([
    "2026-08-01",
    "2026-09-01",
  ]);
});

it("caps Localo history at 18 months but not Metricool", () => {
  const localo = historyPlan({ startDate: "2024-01-10", source: "localo", now: NOW, cap: 99 });
  expect(localo[0]).toBe("2025-04-01");
  expect(localo).toHaveLength(18);
  expect(
    historyPlan({ startDate: "2024-01-10", source: "metricool", now: NOW, cap: 99 }),
  ).toHaveLength(33);
});

it("backfills Localo before onboarding without replacing stored complete months", () => {
  const existing = new Map([
    ["2026-08-01", { status: "approved", is_partial: false, raw_data: null }],
    ["2026-09-01", { status: "fetched", is_partial: false, raw_data: null }],
  ]);
  const months = historyPlan({
    startDate: "2026-09-12",
    source: "localo",
    now: NOW,
    existing,
    cap: 18,
  });
  expect(months[0]).toBe("2025-04-01");
  expect(months).toContain("2026-07-01");
  expect(months).not.toContain("2026-08-01");
  expect(months).not.toContain("2026-09-01");
  expect(months).not.toContain("2026-10-01");
});

it("skips stored complete months and re-attempts partial ones", () => {
  const existing = new Map([
    ["2026-08-01", { status: "fetched", is_partial: false, raw_data: null }],
    ["2026-09-01", { status: "fetched", is_partial: true, raw_data: null }],
  ]);
  expect(historyPlan({ startDate: "2026-08-01", source: "metricool", now: NOW, existing })).toEqual(
    ["2026-09-01"],
  );
});

it("attempts at most 12 months per run so the progress total matches the runner", () => {
  expect(historyPlan({ startDate: "2024-01-10", source: "metricool", now: NOW })).toHaveLength(12);
});

// 1 Dec 2026 20:30 UTC = 2 Dec 02:00 IST: the nightly run. Last complete month is November,
// and the 2nd is a re-fetch day.
const NIGHT_OF_2ND = new Date("2026-12-01T20:30:00Z");
// 30 Nov 2026 20:30 UTC = 1 Dec 02:00 IST: the first nightly run of the month, not a re-fetch day.
const NIGHT_OF_1ST = new Date("2026-11-30T20:30:00Z");
const stored = (months: string[], status = "fetched") =>
  new Map(months.map((m) => [m, { status, is_partial: false, raw_data: null }]));

it("puts the last complete month of every mapping in the first pass, older months in the second", () => {
  // The first mapping has nothing stored: 18 Localo months. The other two miss only November.
  const queue = runQueue(
    [
      { id: "gaps", source: "localo", startDate: "2026-06-01" },
      { id: "metricool-1", source: "metricool", startDate: "2026-11-05" },
      {
        id: "localo-2",
        source: "localo",
        startDate: "2026-06-01",
        existing: stored(monthsBefore("2026-11-01", 17)),
      },
    ],
    NIGHT_OF_1ST,
  );
  expect(queue.current).toEqual([
    { mappingId: "gaps", month: "2026-11-01" },
    { mappingId: "metricool-1", month: "2026-11-01" },
    { mappingId: "localo-2", month: "2026-11-01" },
  ]);
  expect(queue.backfill).toEqual([{ mappingId: "gaps", months: monthsBefore("2026-11-01", 17) }]);
});

it("gives every mapping its last complete month whatever the others need", () => {
  // The live case of 1 Dec 2026: 28 Localo and 19 Metricool mappings, one run a day.
  const mappings = [
    ...Array.from({ length: 28 }, (_, i) => ({
      id: `localo-${i}`,
      source: "localo",
      startDate: "2026-01-01",
    })),
    ...Array.from({ length: 19 }, (_, i) => ({
      id: `metricool-${i}`,
      source: "metricool",
      startDate: "2026-11-01",
    })),
  ];
  const { current, backfill } = runQueue(mappings, NIGHT_OF_1ST);
  expect(current).toHaveLength(47);
  expect(new Set(current.map((a) => a.mappingId)).size).toBe(47);
  expect(current.every((a) => a.month === "2026-11-01")).toBe(true);
  expect(backfill).toHaveLength(28);
});

it("re-fetches every unreviewed last month on the 2nd, and leaves reviewed ones alone", () => {
  const all = monthsBefore("2026-12-01", 18);
  const queue = runQueue(
    [
      { id: "fetched", source: "localo", startDate: "2026-01-01", existing: stored(all) },
      {
        id: "approved",
        source: "localo",
        startDate: "2026-01-01",
        existing: stored(all, "approved"),
      },
      {
        id: "done-today",
        source: "localo",
        startDate: "2026-01-01",
        existing: new Map(
          all.map((m) => [
            m,
            {
              status: "fetched",
              is_partial: false,
              raw_data: { refetch_checkpoint: "2026-11-01:2" },
            },
          ]),
        ),
      },
    ],
    NIGHT_OF_2ND,
  );
  expect(queue).toEqual({ current: [{ mappingId: "fetched", month: "2026-11-01" }], backfill: [] });
});

it("queues nothing when every month is stored and no re-fetch is due", () => {
  expect(
    runQueue(
      [
        {
          id: "a",
          source: "localo",
          startDate: "2026-01-01",
          existing: stored(monthsBefore("2026-12-01", 18)),
        },
      ],
      NIGHT_OF_1ST,
    ),
  ).toEqual({ current: [], backfill: [] });
});

/** The `count` month keys before `month`, oldest first. */
function monthsBefore(month: string, count: number) {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - count + i, 1)).toISOString().slice(0, 10),
  );
}

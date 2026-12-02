import { beforeEach, expect, it, vi } from "vitest";

// An in-memory stand-in for the service-role client: just the calls the runner makes.
const db = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = {
    mappings: [] as Row[],
    startDates: {} as Record<string, string | null>,
    stored: [] as Row[],
    inserted: [] as Row[],
    updated: [] as Row[],
    runs: [] as Row[],
  };
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    let op: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    const result = () => {
      if (table === "kpi_source_mappings") {
        return {
          data: state.mappings.filter((m) => !filters["id"] || m["id"] === filters["id"]),
          error: null,
        };
      }
      if (table === "client_pipelines") {
        return {
          data: { start_date: state.startDates[String(filters["id"])] ?? null },
          error: null,
        };
      }
      if (table === "kpi_sync_runs") {
        state.runs.push(payload);
        return { data: null, error: null };
      }
      if (op === "insert") state.inserted.push(payload);
      if (op === "update") state.updated.push({ ...payload, id: filters["id"] });
      if (op !== "select") return { data: null, error: null };
      return {
        data: state.stored.filter((r) => r["mapping_id"] === filters["mapping_id"]),
        error: null,
      };
    };
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return builder;
      },
      not: () => builder,
      single: () => Promise.resolve(result()),
      insert: (row: Row) => {
        op = "insert";
        payload = row;
        return builder;
      },
      update: (row: Row) => {
        op = "update";
        payload = row;
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return builder;
  };
  return { state, from };
});

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: db.from } }));
vi.mock("@/lib/communication-source.server", () => ({
  fetchCommunicationHistory: vi.fn(async () => []),
}));
vi.mock("@/lib/kpi-source.server", () => ({ fetchSourceMonth: vi.fn() }));

import { fetchSourceMonth } from "@/lib/kpi-source.server";
import { LOCALO_COOLDOWN_MS, LOCALO_PAUSE_MS, runMappedHistory } from "./kpi-sync-runner.server";

// 30 Nov 2026 20:30 UTC = 1 Dec 02:00 IST: the first nightly run of December, last complete month November.
const NOW = new Date("2026-11-30T20:30:00Z");
const fetchMonth = vi.mocked(fetchSourceMonth);
// Never read: the source fetch is replaced above.
const CREDENTIALS = { metricoolToken: "", metricoolUser: "", localoToken: "", localoOrg: "" };
const mapping = (id: string, source: string) => ({
  id,
  source,
  external_id: id,
  client_pipeline_id: `cp-${id}`,
  confirmed_by: "admin",
  active: true,
});
const months = (rows: Array<Record<string, unknown>>) =>
  rows.map((r) => `${String(r["mapping_id"])}:${String(r["month"])}`);
const olderMonths = (id: string) =>
  Array.from({ length: 17 }, (_, i) => ({
    mapping_id: id,
    id: `${id}-${i}`,
    month: new Date(Date.UTC(2025, 5 + i, 1)).toISOString().slice(0, 10),
    status: "approved",
    is_partial: false,
    fetched_values: {},
    fetched_at: "2026-11-01T00:00:00Z",
    raw_data: null,
  }));

beforeEach(() => {
  Object.assign(db.state, {
    mappings: [],
    startDates: {},
    stored: [],
    inserted: [],
    updated: [],
    runs: [],
  });
  fetchMonth.mockReset();
  fetchMonth.mockImplementation(async () => ({ values: { views: 1 }, raw: {} }));
});

it("fetches the last complete month for every mapping even when earlier mappings fail or need backfill", async () => {
  // The live case of 1 Dec 2026, in small: a hotel Localo cannot serve, a hotel with 17 old gaps, then Metricool.
  db.state.mappings = [
    mapping("no-google", "localo"),
    mapping("gaps", "localo"),
    mapping("social", "metricool"),
  ];
  db.state.startDates = {
    "cp-no-google": "2026-01-01",
    "cp-gaps": "2026-01-01",
    "cp-social": "2026-11-01",
  };
  db.state.stored = olderMonths("no-google");
  fetchMonth.mockImplementation(async (_source, external) => {
    if (external === "no-google") throw new Error("place_without_corresponding_google_account");
    return { values: { views: 1 }, raw: {} };
  });
  const pause = vi.fn(async () => {});

  const result = await runMappedHistory(CREDENTIALS, undefined, NOW, { pause });

  const saved = months(db.state.inserted);
  expect(saved.slice(0, 2)).toEqual(["gaps:2026-11-01", "social:2026-11-01"]);
  expect(saved.filter((m) => m.startsWith("gaps:") && m !== "gaps:2026-11-01")).toHaveLength(12);
  expect(db.state.runs.filter((r) => r["status"] === "error")).toHaveLength(1);
  expect(result).toEqual({ fetched: 14, refetched: 0, failures: 1 });
  // One pause before every Localo fetch after the first: 1 + 12 of them here.
  expect(pause).toHaveBeenCalledTimes(13);
  expect(pause).toHaveBeenCalledWith(LOCALO_PAUSE_MS);
});

it("waits longer after a Localo rate limit and leaves the rest of that mapping for the next run", async () => {
  db.state.mappings = [mapping("limited", "localo"), mapping("next", "localo")];
  db.state.startDates = { "cp-limited": "2026-01-01", "cp-next": "2026-01-01" };
  db.state.stored = olderMonths("next");
  fetchMonth.mockImplementation(async (_source, external) => {
    if (external === "limited") throw new Error('[{"message":"Rate limit exceeded"}]');
    return { values: { views: 1 }, raw: {} };
  });
  const pause = vi.fn(async () => {});

  const result = await runMappedHistory(CREDENTIALS, undefined, NOW, { pause });

  expect(months(db.state.inserted)).toEqual(["next:2026-11-01"]);
  expect(fetchMonth).toHaveBeenCalledTimes(2);
  expect(pause.mock.calls).toEqual([[LOCALO_COOLDOWN_MS]]);
  expect(result).toEqual({ fetched: 1, refetched: 0, failures: 1 });
});

it("counts a failed older month against the budget once and gives the rest to the next mapping", async () => {
  db.state.mappings = [mapping("old-fails", "localo"), mapping("gaps", "localo")];
  db.state.startDates = { "cp-old-fails": "2026-01-01", "cp-gaps": "2026-01-01" };
  fetchMonth.mockImplementation(async (_source, external, month) => {
    if (external === "old-fails" && month < "2026-11-01") throw new Error("not_verified");
    return { values: { views: 1 }, raw: {} };
  });

  const result = await runMappedHistory(CREDENTIALS, undefined, NOW, { pause: async () => {} });

  const saved = months(db.state.inserted);
  expect(saved.slice(0, 2)).toEqual(["old-fails:2026-11-01", "gaps:2026-11-01"]);
  expect(saved.filter((m) => m.startsWith("old-fails:"))).toHaveLength(1);
  // 12 older attempts in all: one failed for the first mapping, eleven left for the second.
  expect(saved.filter((m) => m.startsWith("gaps:") && m !== "gaps:2026-11-01")).toHaveLength(11);
  expect(result).toEqual({ fetched: 13, refetched: 0, failures: 1 });
});

it("keeps the Data Sync history button as it was: one mapping, oldest month first, at most 12", async () => {
  db.state.mappings = [mapping("gaps", "localo"), mapping("other", "localo")];
  db.state.startDates = { "cp-gaps": "2026-01-01", "cp-other": "2026-01-01" };
  const pause = vi.fn(async () => {});

  const result = await runMappedHistory(CREDENTIALS, "gaps", NOW, { pause });

  const saved = months(db.state.inserted);
  expect(saved).toHaveLength(12);
  expect(saved[0]).toBe("gaps:2025-06-01");
  expect(saved.every((m) => m.startsWith("gaps:"))).toBe(true);
  expect(pause).not.toHaveBeenCalled();
  expect(result).toEqual({ fetched: 12, refetched: 0, failures: 0 });
});

it("re-fetches an unreviewed last month on the 2nd and keeps the previous values", async () => {
  db.state.mappings = [mapping("social", "metricool")];
  db.state.startDates = { "cp-social": "2026-11-01" };
  db.state.stored = [
    {
      mapping_id: "social",
      id: "row-1",
      month: "2026-11-01",
      status: "fetched",
      is_partial: false,
      fetched_values: { views: 5 },
      fetched_at: "2026-11-30T20:31:00Z",
      raw_data: null,
    },
  ];

  const result = await runMappedHistory(CREDENTIALS, undefined, new Date("2026-12-01T20:30:00Z"));

  expect(db.state.inserted).toEqual([]);
  expect(db.state.updated).toHaveLength(1);
  expect(db.state.updated[0]).toMatchObject({
    id: "row-1",
    fetched_values: { views: 1 },
    is_partial: false,
  });
  expect(
    (db.state.updated[0]?.["raw_data"] as Record<string, unknown>)["previous_fetch"],
  ).toMatchObject({
    values: { views: 5 },
  });
  expect(result).toEqual({ fetched: 0, refetched: 1, failures: 0 });
});

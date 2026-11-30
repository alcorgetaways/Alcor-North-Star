import { describe, expect, it, vi, afterEach } from "vitest";
import {
  communicationMonths,
  sourceNameMatches,
  splitCommunicationGrowth,
  communicationUplift,
} from "./communication-growth";
import { fetchCommunicationHistory } from "./communication-source.server";
const now = new Date("2026-11-28T07:55:00Z");
afterEach(() => vi.unstubAllGlobals());
describe("communication growth", () => {
  it("splits before and after the recorded joining month without guessing missing dates", () => {
    const rows = communicationMonths(
      ["2025-10-01", "2025-11-01", "2026-11-01"].map((month) => ({
        month,
        mapping_id: "a",
        values: { emails_sent: 10 },
      })),
      now,
    );
    expect(splitCommunicationGrowth(rows, "2025-11-01").before.map((r) => r.month)).toEqual([
      "2025-10-01",
    ]);
    expect(splitCommunicationGrowth(rows, "2025-11-01").after.map((r) => r.month)).toEqual([
      "2025-11-01",
    ]);
    expect(splitCommunicationGrowth(rows, null).after).toHaveLength(0);
    expect(splitCommunicationGrowth(rows, null).unknown).toHaveLength(2);
  });
  it("weights monthly rates across mappings instead of adding percentages", () => {
    const rows = communicationMonths(
      [
        {
          month: "2026-10-01",
          mapping_id: "a",
          values: { emails_sent: 100, unique_opens: 50, open_rate: 50 },
        },
        {
          month: "2026-10-01",
          mapping_id: "b",
          values: { emails_sent: 900, unique_opens: 90, open_rate: 10 },
        },
      ],
      now,
    );
    expect(rows[0]?.values["open_rate"]).toBe(14);
    expect(rows[0]?.values["emails_sent"]).toBe(1000);
  });
  it("does not fabricate growth from a zero base or missing metrics", () => {
    const rows = communicationMonths(
      [
        { month: "2025-10-01", mapping_id: "a", values: { emails_sent: 0 } },
        { month: "2025-11-01", mapping_id: "a", values: { emails_sent: 100 } },
      ],
      now,
    );
    const split = splitCommunicationGrowth(rows, "2025-11-01");
    expect(communicationUplift(split.before, split.after, "emails_sent")).toBeNull();
    expect(rows[0]?.values["open_rate"]).toBeUndefined();
  });
  it("matches apostrophe variants only against a confirmed keyword", () => {
    expect(sourceNameMatches("Holi Campaign Yadu's", "yadus")).toBe(true);
    expect(sourceNameMatches("Hardys summer campaign", "yadus")).toBe(false);
    expect(sourceNameMatches("anything", "")).toBe(false);
  });
  it("counts Mailchimp campaigns by IST send month, not the month in the title", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          total_items: 1,
          reports: [
            {
              campaign_title: "Yadus August",
              send_time: "2026-08-31T20:30:00Z",
              emails_sent: 100,
              opens: { unique_opens: 20 },
              clicks: { unique_clicks: 5 },
              unsubscribed: 2,
              bounces: { hard_bounces: 1, soft_bounces: 1 },
            },
          ],
        }),
      ),
    );
    const history = await fetchCommunicationHistory("mailchimp", "yadus", "test-us18");
    expect(history[0]?.month).toBe("2026-09-01");
    expect(history[0]?.values["emails_sent"]).toBe(100);
    expect(history[0]?.values["open_rate"]).toBe(20);
    expect(history[0]?.values["unsubscribes"]).toBe(2);
  });
  it("reads every WhatsApp page and supports the actual string template response", async () => {
    const fetcher = vi.fn(async (input: URL) => {
      const page = Number(input.searchParams.get("page"));
      return Response.json({
        offset: (page - 1) * 100,
        items:
          page === 1
            ? Array.from({ length: 100 }, (_, i) => ({
                id: String(i),
                status: "failed",
                template: "salesnurtureyadus24",
                createTime: "2026-10-12T10:00:00Z",
              }))
            : [
                {
                  id: "read",
                  status: "read",
                  template: "salesnurtureyadus24",
                  createTime: "2026-10-14T10:00:00Z",
                },
              ],
      });
    });
    vi.stubGlobal("fetch", fetcher);
    const history = await fetchCommunicationHistory("outreachable", "yadus", "test");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(history[0]?.values["messages_failed"]).toBe(100);
    expect(history[0]?.values["messages_sent"]).toBe(1);
    expect(history[0]?.values["messages_delivered"]).toBe(1);
    expect(history[0]?.values["messages_read"]).toBe(1);
  });
  it("withholds totals if a later WhatsApp page fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL) =>
        Number(input.searchParams.get("page")) === 1
          ? Response.json({ offset: 0, items: Array.from({ length: 100 }, () => ({})) })
          : new Response("", { status: 503 }),
      ),
    );
    await expect(fetchCommunicationHistory("outreachable", "yadus", "test")).rejects.toThrow(
      "totals withheld",
    );
  });
  it("fills proven Mailchimp no-send months but never invents earlier history or stores the running month", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          total_items: 1,
          reports: [
            {
              campaign_title: "Yadus campaign",
              send_time: "2026-08-01T10:00:00Z",
              emails_sent: 100,
              opens: { unique_opens: 20 },
              clicks: { unique_clicks: 0 },
              unsubscribed: 0,
              bounces: { hard_bounces: 0, soft_bounces: 0 },
            },
          ],
        }),
      ),
    );
    const rows = await fetchCommunicationHistory("mailchimp", "yadus", "test-us18", now);
    expect(rows.map((r) => r.month)).toEqual(["2026-08-01", "2026-09-01", "2026-10-01"]);
    expect(rows[1]?.values["emails_sent"]).toBe(0);
    expect(rows[1]?.values["open_rate"]).toBeNull();
  });
  it("refuses incomplete WhatsApp history at its verified 10,000-message limit", async () => {
    const fetcher = vi.fn(async (input: URL) =>
      Response.json({
        offset: (Number(input.searchParams.get("page")) - 1) * 100,
        items: Array.from({ length: 100 }, () => ({})),
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(fetchCommunicationHistory("outreachable", "yadus", "test")).rejects.toThrow(
      "10,000 messages",
    );
    expect(fetcher).toHaveBeenCalledTimes(100);
  });
});

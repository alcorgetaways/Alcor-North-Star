// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerAdsGrowth } from "@/components/OwnerGrowthPanels";
import { GrowthDashboard } from "@/components/GrowthDashboard";
import { OwnerSourceDashboard } from "@/components/OwnerSourceDashboard";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GrowthRangeContext } from "@/hooks/use-growth-range";
import { within } from "@testing-library/react";
import { growthMetrics } from "@/lib/owner-monthly-performance";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return { ...actual, ResponsiveContainer: () => <div /> };
});
vi.mock("@/hooks/use-growth-pipeline", () => ({
  useGrowthPipeline: () => ({ data: { start: "2024-02-14" } }),
}));
afterEach(cleanup);

const metrics = growthMetrics(
  [
    { month: "2024-01-01", rate: 20 },
    { month: "2024-03-01", rate: 25 },
    { month: "2024-04-01", rate: 0 },
  ],
  [{ id: "rate", name: "Open rate", type: "percentage", value: (row) => row.rate }],
);

it("shows the actual selected month's value and the property onboarding marker", () => {
  const { rerender } = render(
    <GrowthDashboard
      title="Email Marketing Growth"
      subtitle="Approved performance"
      icon={<span />}
      month="2024-03-01"
      start="2024-02-14"
      actions={null}
      metrics={metrics}
    />,
  );
  expect(screen.getByRole("heading", { name: "Email Marketing Growth" })).toBeTruthy();
  expect(screen.getAllByText("25%").length).toBeGreaterThan(0);
  expect(screen.getByText(/Onboarded to Alcor North Star/)).toBeTruthy();
  expect(screen.getByText(/\+5 pp across 1 matched completed month/)).toBeTruthy();
  rerender(
    <GrowthDashboard
      title="Email Marketing Growth"
      subtitle="Approved performance"
      icon={<span />}
      month="2024-04-01"
      start="2024-02-14"
      actions={null}
      metrics={metrics}
    />,
  );
  expect(screen.getByText("0%")).toBeTruthy();
});

it("keeps the layout and explains when reported history is empty", () => {
  render(
    <GrowthDashboard
      title="OTA Growth"
      subtitle="Approved performance"
      icon={<span />}
      month="2024-06-01"
      start={null}
      actions={null}
      metrics={[]}
    />,
  );
  expect(screen.getByRole("heading", { name: "OTA Growth" })).toBeTruthy();
  expect(screen.getByText(/No approved performance history/)).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Performance metric" })).toBeNull();
});

it("shows the Facebook follower snapshot and separate gains and losses", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["owner-source-history", "hotel", "metricool"], [{
    client_pipeline_id: "pipeline",
    start_date: "2024-02-14",
    months: [{
      month: "2024-10-01", mapping_id: "profile",
      values: { "facebook.posts": 13, "facebook.content_views": 527, "facebook.followers": 125, "facebook.new_subscribers": 0, "facebook.follower_increases": 2 },
    }],
  }]);
  render(
    <QueryClientProvider client={queryClient}>
      <GrowthRangeContext.Provider value={{ range: { from: "2024-10-01", to: "2024-10-31" }, select: vi.fn() }}>
        <OwnerSourceDashboard source="metricool" clientId="hotel" month="2024-10-01" actions={null} />
      </GrowthRangeContext.Provider>
    </QueryClientProvider>,
  );
  const audience = screen.getByRole("article", { name: /Total followers: 125/ });
  fireEvent.focus(audience);
  const tooltip = within(await screen.findByRole("tooltip"));
  expect(tooltip.getByText("Gained during this period").nextElementSibling?.textContent).toBe("+2");
  expect(tooltip.getByText("Lost during this period").nextElementSibling?.textContent).toBe("−2");
  expect(tooltip.getByText(/Estimated from daily audience changes/)).toBeTruthy();
  expect(screen.getByRole("article", { name: /Profile views: Not tracked/ })).toBeTruthy();
  expect(screen.getByText("October 2024 · One approved month")).toBeTruthy();
  expect(screen.getByText("No data before onboarding")).toBeTruthy();
});

it("retains the complete chart when the range narrows and keeps card totals in range", () => {
  const series = growthMetrics(
    [
      { month: "2024-01-01", views: 10 },
      { month: "2024-03-01", views: 40 },
      { month: "2024-04-01", views: 60 },
    ],
    [{ id: "views", name: "Views", aggregation: "sum", value: (row) => row.views }],
  );
  const view = (from: string, to: string) => (
    <GrowthRangeContext.Provider value={{ range: { from, to }, select: vi.fn() }}>
      <GrowthDashboard
        title="Google Profile"
        subtitle="Approved performance"
        summary="Since start: 110 views"
        icon={<span />}
        month="2024-04-01"
        start="2024-02-14"
        actions={null}
        metrics={series}
      />
    </GrowthRangeContext.Provider>
  );
  const { rerender } = render(view("2024-03-01", "2024-04-30"));
  expect(screen.queryByText("Approved performance")).toBeNull();
  expect(screen.queryByText("Since start: 110 views")).toBeNull();
  expect(screen.queryByText(/KPI cards ·/)).toBeNull();
  expect(within(screen.getByRole("article")).getByText("100")).toBeTruthy();
  expect(screen.getByText(/Onboarded to Alcor North Star/)).toBeTruthy();
  expect(
    screen.getByText("Full historical timeline before and after onboarding with Alcor North Star."),
  ).toBeTruthy();
  rerender(view("2024-04-01", "2024-04-30"));
  expect(within(screen.getByRole("article")).getByText("60")).toBeTruthy();
  expect(screen.getByText(/Onboarded to Alcor North Star/)).toBeTruthy();
  rerender(view("2024-04-01", "2024-04-15"));
  expect(within(screen.getByRole("article")).getByText("—")).toBeTruthy();
  expect(screen.getByText(/Onboarded to Alcor North Star/)).toBeTruthy();
});

it("shows exact Google Ads account figures instead of incomplete weekly totals", () => {
  render(
    <GrowthRangeContext.Provider
      value={{ range: { from: "2026-10-01", to: "2026-10-31" }, select: vi.fn() }}
    >
      <OwnerAdsGrowth
        clientId="hotel"
        month="2026-10-01"
        actions={null}
        weeks={[
          {
            week_start: "2026-10-05",
            channel: "google",
            campaigns_live: 2,
            ad_spend: 74915.12,
            leads: 307,
            cost_per_lead: 244,
          },
        ]}
        googleExports={[
          { month: "2026-10-01", accountTotal: [3586, 27188, 48901, 11212428], dailyTotals: {} },
        ]}
      />
    </GrowthRangeContext.Provider>,
  );
  const cards = screen.getAllByRole("article");
  expect(cards[0]?.textContent).toBe("Live ads2");
  for (const value of ["3,586", "27,188", "489.01", "₹1,12,124.28", "₹229.29"]) {
    expect(cards.some((card) => within(card).queryByText(value))).toBe(true);
  }
});

it("keeps the six Google Ads cards when verified source figures are unavailable", () => {
  render(<OwnerAdsGrowth clientId="another-hotel" month="2026-10-01" actions={null} weeks={[]} />);
  const cards = screen.getAllByRole("article");
  expect(cards).toHaveLength(6);
  for (const label of ["Live ads", "Clicks", "Impressions", "Conversions", "Ad spend", "Cost per conversion"]) {
    const card = cards.find((article) => within(article).queryByText(label));
    expect(card?.textContent).toContain("—");
  }
  expect(screen.getByText(/verified google ads figures are unavailable/i)).toBeTruthy();
});

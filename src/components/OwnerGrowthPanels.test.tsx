// @vitest-environment jsdom
import { cleanup, render, screen, within, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerAdsGrowth } from "./OwnerGrowthPanels";

const scope = vi.hoisted(() => ({ range: { from: "2025-11-10", to: "2026-11-16" } }));
vi.mock("@/hooks/use-growth-range", () => ({ useGrowthRange: () => scope }));
vi.mock("@/hooks/use-growth-pipeline", () => ({
  useGrowthPipeline: () => ({ data: { start: "2025-11-10" } }),
}));
vi.mock("recharts", async (original) => ({
  ...(await original<typeof import("recharts")>()),
  ResponsiveContainer: () => null,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <select
      aria-label="Channel"
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));
afterEach(() => {
  cleanup();
  scope.range = { from: "2025-11-10", to: "2026-11-16" };
});
const weeks = [
  {
    week_start: "2025-11-10",
    channel: "google",
    ad_spend: 760923,
    leads: 2712,
    campaigns_live: 2,
    cost_per_lead: null,
  },
  {
    week_start: "2026-11-02",
    channel: "google",
    ad_spend: 59242,
    leads: 271,
    campaigns_live: 3,
    cost_per_lead: null,
  },
  {
    week_start: "2026-11-16",
    channel: "google",
    ad_spend: 2319.72,
    leads: 14,
    campaigns_live: 4,
    cost_per_lead: null,
  },
  {
    week_start: "2026-11-02",
    channel: "meta",
    ad_spend: 10598,
    leads: 103,
    campaigns_live: 1,
    cost_per_lead: null,
  },
];
function card(name: string) {
  const article = screen
    .getAllByRole("article")
    .find((element) => within(element).queryByText(name));
  if (!article) throw new Error("Missing KPI card: " + name);
  return within(article);
}
function dashboard() {
  return <OwnerAdsGrowth clientId="test" month="2026-11-01" actions={null} weeks={weeks} />;
}
it("keeps the Google Ads KPI layout for a hotel with weekly history only", () => {
  render(dashboard());
  for (const label of ["Clicks", "Impressions", "Conversions", "Ad spend", "Cost per conversion"]) {
    expect(card(label).getByText("—")).toBeTruthy();
  }
  expect(screen.getAllByRole("article")).toHaveLength(6);
  expect(screen.getByText("Staff-reported weekly leads and cost per lead")).toBeTruthy();
});

it("keeps the full Meta Ads KPI layout when verified results are missing", () => {
  render(dashboard());
  const channel = screen.getAllByRole("combobox", { name: "Channel" })[0];
  if (!channel) throw new Error("Channel selector missing");
  fireEvent.change(channel, { target: { value: "Meta Ads" } });
  for (const label of ["Total ad spend", "Lead campaign spend", "Lead results", "Cost per lead"]) {
    expect(card(label).getByText("—")).toBeTruthy();
  }
  const cards = screen.getAllByRole("article");
  expect(cards).toHaveLength(5);
  expect(cards[0]?.textContent).toBe("Live ads1");
  expect(cards.some((article) => within(article).queryByText("Website contact conversions"))).toBe(false);
  expect(screen.getByText("Verified Meta Ads figures are unavailable for the selected dates.")).toBeTruthy();
});
it("keeps verified Meta figures scoped to the reporting month", () => {
  scope.range = { from: "2026-10-01", to: "2026-10-31" };
  render(
    <OwnerAdsGrowth clientId="test" month="2026-10-01" actions={null} weeks={weeks}
      approvedAds={{ google_ads: [], meta_ads: [{
        month: "2026-10-01",
        values: { spend: 10614.68, lead_spend: 9621.93, leads: 103, website_contacts: 45 },
      }] }} />,
  );
  const channel = screen.getAllByRole("combobox", { name: "Channel" })
    .find((select) => within(select).queryByRole("option", { name: "Meta Ads" }));
  if (!channel) throw new Error("Channel selector missing");
  fireEvent.change(channel, { target: { value: "Meta Ads" } });
  expect(card("Total ad spend").getByText("₹10,614.68")).toBeTruthy();
  expect(card("Lead campaign spend").getByText("₹9,621.93")).toBeTruthy();
  expect(card("Lead results").getByText("103")).toBeTruthy();
  expect(card("Cost per lead").getByText("₹93.42")).toBeTruthy();
  expect(card("Live ads").getByText("—")).toBeTruthy();
  expect(screen.getByText("Verified Meta Ads monthly breakdown")).toBeTruthy();
});

it("keeps the verified October breakdown without presenting it as a two-month Google Ads total", () => {
  scope.range = { from: "2026-10-01", to: "2026-11-30" };
  render(
    <OwnerAdsGrowth clientId="test" month="2026-11-01" actions={null} weeks={weeks}
      googleExports={[{ month: "2026-10-01", accountTotal: [3586, 27188, 48901, 11212428], dailyTotals: {} }]} />,
  );
  expect(card("Ad spend").getByText("—")).toBeTruthy();
  expect(card("Conversions").getByText("—")).toBeTruthy();
  expect(screen.getByText("Google Ads breakdown")).toBeTruthy();
  expect(screen.getByText("Verified Google Ads figures cover only part of the selected dates. Available figures are in the breakdown.")).toBeTruthy();
});

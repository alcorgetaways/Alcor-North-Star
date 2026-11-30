// @vitest-environment jsdom
import { cleanup, render, screen, within, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OwnerAdsGrowth } from "./OwnerGrowthPanels";
import { inr } from "@/lib/format";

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
it("uses all selected weeks for 820165 spend and 2983 leads, not just November", () => {
  render(dashboard());
  expect(card("Ad spend").getByText(inr(820165))).toBeTruthy();
  expect(card("Leads").getByText("2,983")).toBeTruthy();
  expect(card("Cost per lead").getByText(inr(820165 / 2983))).toBeTruthy();
  expect(card("Live ads").getByText("3")).toBeTruthy();
});
it("keeps a single calendar month's cards scoped to that month", () => {
  scope.range = { from: "2026-11-01", to: "2026-11-30" };
  render(dashboard());
  expect(card("Ad spend").getByText(inr(61561.72))).toBeTruthy();
  expect(card("Leads").getByText("285")).toBeTruthy();
});
it("updates range totals when switching from Google to Meta", () => {
  render(dashboard());
  const channel = screen.getAllByRole("combobox", { name: "Channel" })[0];
  if (!channel) throw new Error("Channel selector missing");
  fireEvent.change(channel, { target: { value: "Meta Ads" } });
  expect(card("Ad spend").getByText(inr(10598))).toBeTruthy();
  expect(card("Leads").getByText("103")).toBeTruthy();
  expect(card("Cost per lead").getByText(inr(10598 / 103))).toBeTruthy();
});
it("does not fall back to other months when the selected range has no complete weeks", () => {
  scope.range = { from: "2026-11-16", to: "2026-11-16" };
  render(dashboard());
  expect(card("Ad spend").getByText("—")).toBeTruthy();
  expect(card("Leads").getByText("—")).toBeTruthy();
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GrowthRangePicker, GrowthRangeProvider } from "@/components/GrowthRangePicker";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("applies a preset, exact typed dates, and a one-day calendar selection", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-28T04:00:00Z"));
  render(
    <GrowthRangeProvider>
      <GrowthRangePicker />
    </GrowthRangeProvider>,
  );
  const trigger = () => screen.getByRole("button", { name: /Reporting date range:/ });
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: "Last Month" }));
  expect(trigger().textContent).toContain("1 Oct 2026 – 31 Oct 2026 · 1 month");

  fireEvent.click(trigger());
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-15" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(trigger().textContent).toContain("15 Oct 2026 – 31 Oct 2026 · 17 days");

  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: /October 24th, 2026/i }), { detail: 2 });
  expect(trigger().textContent).toContain("24 Oct 2026 · 1 day");

  fireEvent.click(trigger());
  expect(screen.getByRole("region", { name: "Scrollable calendar months" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Jump to month"), { target: { value: "2026-08" } });
  fireEvent.click(screen.getByRole("button", { name: /August 28th, 2026/i }));
  fireEvent.click(screen.getByRole("button", { name: /September 5th, 2026/i }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(trigger().textContent).toContain("28 Aug 2026 – 5 Sep 2026 · 9 days");
}, 15000);

it("only offers completed-month presets and blocks current-month custom dates", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T04:00:00Z"));
  render(
    <GrowthRangeProvider>
      <GrowthRangePicker />
    </GrowthRangeProvider>,
  );
  const trigger = () => screen.getByRole("button", { name: /Reporting date range:/ });
  expect(trigger().textContent).toContain("1 Oct 2026 – 31 Oct 2026 · 1 month");

  fireEvent.click(trigger());
  for (const name of [
    "Today",
    "Yesterday",
    "Last 7 Days",
    "Last 14 Days",
    "Last 15 Days",
    "This Month",
    "Last 30 Days",
  ]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Next calendar month" }).disabled,
  ).toBe(true);
  expect(screen.getByLabelText("From").getAttribute("max")).toBe("2026-10-31");
  expect(screen.getByLabelText("To").getAttribute("max")).toBe("2026-10-31");
  fireEvent.change(screen.getByLabelText("Jump to month"), { target: { value: "2026-11" } });
  expect(screen.getByLabelText<HTMLInputElement>("Jump to month").value).toBe("2026-10");
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-01" } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply" }).disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Last 2 Months (60 days)" }));
  expect(trigger().textContent).toContain("2 Sep 2026 – 31 Oct 2026 · 60 days");
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: "Last 3 Months (90 days)" }));
  expect(trigger().textContent).toContain("3 Aug 2026 – 31 Oct 2026 · 90 days");
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: "Since Start (All Time)" }));
  fireEvent.click(trigger());
  expect(screen.getByLabelText<HTMLInputElement>("To").value).toBe("2026-10-31");
}, 15000);

it("rolls the default over on the IST month boundary and keeps a custom selection", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T18:29:00Z"));
  render(<GrowthRangeProvider><GrowthRangePicker /></GrowthRangeProvider>);
  const trigger = () => screen.getByRole("button", { name: /Reporting date range:/ });
  expect(trigger().textContent).toContain("1 Oct 2026 – 31 Oct 2026");

  vi.setSystemTime(new Date("2026-11-30T18:31:00Z"));
  fireEvent.focus(window);
  expect(trigger().textContent).toContain("1 Nov 2026 – 30 Nov 2026");
  fireEvent.click(trigger());
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-08" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));

  vi.setSystemTime(new Date("2026-12-31T18:31:00Z"));
  fireEvent.focus(window);
  expect(trigger().textContent).toContain("8 Nov 2026 – 30 Nov 2026");
});

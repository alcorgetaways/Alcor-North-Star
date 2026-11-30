import { describe, expect, it } from "vitest";
import { buildDays, countedDays, geoError, hours, isOffDay, monthRange, totals, unitsFor } from "./leave-attendance";

describe("leave days", () => {
  const off = (d: string) => isOffDay(d, [0], new Set(["2026-11-24"]));
  it("builds one row per day and flags offs", () => {
    const days = buildDays("2026-11-21", "2026-11-24", off);
    expect(days.map((d) => [d.day, d.off])).toEqual([["2026-11-21", false], ["2026-11-22", true], ["2026-11-23", false], ["2026-11-24", true]]);
    expect(buildDays("2026-11-24", "2026-11-21", off)).toEqual([]);
  });
  it("counts the sandwich case as 1.5", () => {
    const days = buildDays("2026-11-21", "2026-11-23", off);
    days[2]!.unit = "h1";
    expect(countedDays(days, { include_week_offs: false, include_holidays: false })).toBe(1.5);
  });
  it("offers units the type allows", () => {
    expect(unitsFor({ allow_half: true, allow_quarter: false })).toEqual(["full", "h1", "h2"]);
    expect(unitsFor({ allow_half: false, allow_quarter: true })).toHaveLength(5);
  });
});

describe("attendance", () => {
  it("totals per person", () => {
    const base = { full_name: "A", first_in: null, last_out: null, worked_minutes: null, late: false, verified: false, regularized: false, leave_amount: 0, status: "absent" };
    const t = totals([
      { ...base, user_id: "a", day: "2026-11-02", first_in: "x", worked_minutes: 480, verified: true, late: true, status: "present" },
      { ...base, user_id: "a", day: "2026-11-03", first_in: "x", worked_minutes: 300, regularized: true, status: "regularized" },
      { ...base, user_id: "a", day: "2026-11-04", leave_amount: 1, status: "leave" },
      { ...base, user_id: "a", day: "2026-11-05" },
    ]);
    expect(t).toEqual([{ user_id: "a", full_name: "A", present: 2, verified: 1, regularized: 1, late: 1, leave: 1, absent: 1, minutes: 780 }]);
    expect(hours(780)).toBe("13h 00m");
  });
  it("month range and geo checks", () => {
    expect(monthRange("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(geoError(null, "office_geofence")).toMatch(/location/);
    expect(geoError(null, "field")).toBeNull();
    expect(geoError({ lat: 1, lng: 1, accuracy: 5000 }, "remote_allowed")).toMatch(/rough/);
  });
});

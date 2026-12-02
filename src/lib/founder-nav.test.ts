import { describe, expect, it } from "vitest";
import { FOUNDER_SECTIONS, activeFounderPlace } from "./founder-nav";
import { ACCESS_MAP } from "./access";

const place = (p: string, s: Record<string, unknown> = {}) => {
  const r = activeFounderPlace(p, s);
  return r ? `${r.section.label} / ${r.item?.label ?? "-"}` : "none";
};

describe("founder nav", () => {
  it("has 8 headings (7–10 asked)", () => { expect(FOUNDER_SECTIONS).toHaveLength(8); });
  it("keeps every staff page reachable", () => {
    const linked = new Set(FOUNDER_SECTIONS.flatMap((s) => s.items.map((i) => i.to)));
    const staffPages = ACCESS_MAP.map((r) => r.path).filter((p) => !p.includes("$") && !["/home", "/my-account", "/my-launch", "/my-growth", "/clients/new", "/styleguide", "/my-performance"].includes(p));
    expect(staffPages.filter((p) => !linked.has(p))).toEqual([]);
  });
  it("matches tabs by page + search, with defaults", () => {
    expect(place("/dashboard")).toBe("Command Centre / Overview");
    expect(place("/gbp")).toBe("Hotel Performance / GMB SEO");
    expect(place("/social", { tab: "entry" })).toBe("Hotel Performance / Social Media");
    expect(place("/pipeline-kpis", { code: "whatsapp" })).toBe("Hotel Performance / WhatsApp Marketing");
    expect(place("/tasks")).toBe("Tasks / Assigned tasks");
    expect(place("/tasks", { view: "dashboard" })).toBe("Team Performance / Task traffic light");
    expect(place("/tasks", { view: "settings" })).toBe("Settings / Weekly offs & reporting");
    expect(place("/attendance", { view: "approvals" })).toBe("People & HR / Approvals");
    expect(place("/clients/abc")).toBe("Hotels / Clients");
    expect(place("/launches/abc")).toBe("Hotels / -");
    expect(place("/gbp/performance/x")).toBe("Hotel Performance / GMB SEO");
    expect(place("/nowhere")).toBe("none");
  });
});

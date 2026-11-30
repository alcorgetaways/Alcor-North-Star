// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  THEMES,
  THEME_BOOT_SCRIPT,
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredTheme,
  setTheme,
} from "./themes";

describe("portal themes", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.className = "";
  });

  it("defaults to HSM Ivory", () => {
    expect(getStoredTheme()).toBe("hsm");
  });

  it("saves, applies and toggles dark mode", () => {
    setTheme("plasma");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("plasma");
    expect(document.documentElement.dataset["theme"]).toBe("plasma");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setTheme("swiss");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    applyTheme("hsm");
    expect(document.documentElement.dataset["theme"]).toBeUndefined();
  });

  it("ignores junk in storage", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "<script>");
    expect(getStoredTheme()).toBe("hsm");
  });

  it("boot script applies saved theme before React", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "terminal");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.dataset["theme"]).toBe("terminal");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("every theme has CSS", async () => {
    const fs = await import("node:fs");
    const css = fs.readFileSync("src/styles.css", "utf8");
    for (const t of THEMES.filter((x) => x.id !== "hsm")) {
      expect(css).toContain(`:root[data-theme="${t.id}"] .client-app`);
    }
  });
});

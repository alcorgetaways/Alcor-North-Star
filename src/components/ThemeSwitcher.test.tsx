// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { THEMES, THEME_STORAGE_KEY } from "@/lib/themes";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.className = "";
});
afterEach(cleanup);

it("opens the picker, lists every theme and applies + saves the one picked", async () => {
  render(<ThemeSwitcher />);
  fireEvent.click(screen.getByRole("button", { name: /change theme/i }));
  const options = await screen.findAllByRole("radio");
  expect(options).toHaveLength(THEMES.length);
  expect(options[0]?.getAttribute("aria-checked")).toBe("true");

  fireEvent.click(screen.getByRole("radio", { name: /Neo-Brutalism/ }));
  await waitFor(() => expect(document.documentElement.dataset["theme"]).toBe("neo-brutal"));
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("neo-brutal");
  expect(screen.getByRole("radio", { name: /Neo-Brutalism/ }).getAttribute("aria-checked")).toBe(
    "true",
  );

  fireEvent.click(screen.getByRole("radio", { name: /Plasma Glow/ }));
  await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));

  fireEvent.click(screen.getByRole("radio", { name: /HSM Ivory/ }));
  await waitFor(() => expect(document.documentElement.dataset["theme"]).toBeUndefined());
  expect(document.documentElement.classList.contains("dark")).toBe(false);
});

it("loads each theme's fonts only when that theme is picked", async () => {
  render(<ThemeSwitcher />);
  fireEvent.click(screen.getByRole("button", { name: /change theme/i }));
  fireEvent.click(await screen.findByRole("radio", { name: /Risograph/ }));
  await waitFor(() => expect(document.getElementById("ns-font-riso")).not.toBeNull());
  expect(document.getElementById("ns-font-sketch")).toBeNull();
});

import { expect, it } from "vitest";
import { readFileSync } from "node:fs";

// kpi_fetched_values has row security with read policies only (drizzle 0082, 0102), so a signed-in
// user's client cannot insert. From 28 Nov to 1 Dec 2026 "Fetch month" did, and every click on
// Data Sync answered "Source unavailable". The save must go through the service role, after the
// admin check, as the scheduled worker's does.
it("Fetch month saves fetched values with the service role, not the signed-in user's client", () => {
  const src = readFileSync("src/lib/kpi-sync.functions.ts", "utf8");
  const fetchMonth = src.slice(
    src.indexOf("export const syncSourceMonth"),
    src.indexOf("export const syncMappedHistory"),
  );
  expect(fetchMonth).toContain("has_role");
  expect(fetchMonth).not.toMatch(
    /context\s*\.supabase\s*\.from\("kpi_fetched_values"\)\s*\.insert/,
  );
  expect(fetchMonth).toMatch(
    /import\("@\/integrations\/supabase\/client\.server"\)[\s\S]*\.from\("kpi_fetched_values"\)\s*\.insert/,
  );
});

/** Versions on the server: kept, looked at beside the design of today, and brought back as a new one. */
import { expect, test } from "@playwright/test";
import { createAccount } from "./business-helpers.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

test("a version in the cloud is kept, compared and restored as a new one", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await createAccount(page, `ver-${Date.now().toString(36)}@example.com`, "Vera Versions");
  await createProject(page, "Bakery");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await page.goto("/");
  const row = page.locator(".project-row", { hasText: "Bakery" });
  await row.getByRole("button", { name: "Actions for Bakery" }).click();
  await page.getByRole("menuitem", { name: "Upload" }).click();
  await expect(row).toContainText("Synced", { timeout: 30_000 });
  await row
    .getByRole("button", { name: /Bakery/ })
    .first()
    .click();
  const heading = canvas(page).locator("h1").first();
  await expect(heading).toBeVisible();

  await page.getByRole("button", { name: "History", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "History" });
  await panel.getByRole("radio", { name: "Cloud" }).click();
  await expect(panel).toContainText("No earlier versions");
  await panel.getByRole("textbox", { name: "Keep this version" }).fill("Sent to client");
  await panel.getByRole("button", { name: "Keep", exact: true }).click();
  const version = panel.getByRole("button", { name: /^Sent to client/ });
  await expect(version).toContainText("Vera Versions", { timeout: 15_000 });
  expect(await look(page, "versions-cloud", { widths: [360, 390, 1440] })).toEqual([]);

  await heading.click();
  await page.keyboard.press("Delete");
  await expect(heading).toHaveCount(0);
  await version.click();
  const compare = page.getByRole("dialog", { name: "Sent to client" });
  await expect(compare.getByText("Then", { exact: true })).toBeVisible();
  expect(await look(page, "versions-compare", { widths: [390, 1440] })).toEqual([]);
  await compare.getByRole("button", { name: "Restore everything" }).click();
  await expect(compare).toHaveCount(0);
  await expect(heading).toBeVisible();
  // What was there before the restore is a version of its own.
  await expect(panel.getByRole("button", { name: /^Before restoring/ })).toBeVisible();

  // It reaches the server as the newest state, not as a step back.
  await waitSaved(page);
  await page.goto("/");
  await expect(row).toContainText("Synced", { timeout: 30_000 });
});

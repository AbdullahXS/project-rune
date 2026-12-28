/** Each kind of work opens with its own material and panels; the rest stays one step away. */
import { expect, type Page, test } from "@playwright/test";

async function start(page: Page, kind: string) {
  await page.goto("/");
  await page
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(kind, { exact: true }).click();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("toolbar", { name: /tools/i }).first()).toBeVisible({
    timeout: 30_000,
  });
}

test("a print design shows its own parts and panels, and reaches the others", async ({ page }) => {
  await start(page, "Print");
  const bar = page.locator(".topbar");
  await expect(bar.getByRole("button", { name: "Tables and data" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Code", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Insert", exact: true }).click();
  const insert = page.getByRole("dialog", { name: "Insert" });
  await expect(insert.getByRole("button", { name: "Print", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // A part of another kind of work is found by its name and can be inserted.
  await insert.getByRole("searchbox").fill("data table");
  await insert.getByRole("menuitem", { name: "Data table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await bar.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name: "Code", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Code" })).toBeVisible();
});

test("a film takes material from Find as a layer", async ({ page }) => {
  await start(page, "Video");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  const find = page.getByRole("dialog", { name: "Find" });
  const kinds = find.getByRole("navigation", { name: "Kinds" });
  await expect(kinds.getByRole("button", { name: "Sounds" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await kinds.getByRole("button", { name: "Icons" }).click();
  await find.getByRole("searchbox", { name: "Search words" }).fill("anchor");
  await find
    .getByRole("button", { name: /anchor/i })
    .first()
    .click();
  await expect(find).toHaveCount(0);
  await expect(page.getByRole("button", { name: "anchor", exact: true })).toBeVisible();
});

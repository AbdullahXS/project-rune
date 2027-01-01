/** A project deleted from this device lies among the deleted ones, and comes back whole. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

test("delete a project, bring it back, and delete it for good", async ({ page }) => {
  await createProject(page, "Bakery");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  const address = page.url();
  await page.goto("/");

  const row = page.locator(".project-row", { hasText: "Bakery" });
  const dialog = page.getByRole("dialog");
  const remove = async () => {
    await row.getByRole("button", { name: "Actions for Bakery" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(dialog).toContainText("bring it back from Recently deleted for 30 days");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(row).toHaveCount(0);
  };
  const bin = async () => {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Recently deleted" }).click();
  };
  await remove();
  await page.reload();
  await bin();
  await expect(dialog).toContainText("30 days left");
  expect(await look(page, "deleted-projects", { widths: [390, 1440] })).toEqual([]);
  await dialog.getByRole("button", { name: "Bring back Bakery" }).click();
  await page.keyboard.press("Escape");
  await expect(row).toHaveCount(1);
  await page.goto(address);
  await expect(canvas(page).locator("h1")).toHaveCount(1);

  await page.goto("/");
  await remove();
  await bin();
  await dialog.getByRole("button", { name: "Delete for good: Bakery", exact: true }).click();
  await dialog.getByRole("button", { name: "Yes, delete for good: Bakery" }).click();
  await expect(dialog).toContainText("Nothing here.");
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
});

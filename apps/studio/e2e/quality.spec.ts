import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("finds a second main heading, selects it and fixes it as one undo step", async ({ page }) => {
  await createProject(page, "Quality");
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.hero);
  await expect(canvas(page).locator("h1")).toHaveCount(2);

  await page.getByRole("button", { name: /^Quality/ }).click();
  const panel = page.getByRole("complementary", { name: "Quality" });
  const issue = panel.locator('li[data-rule="multiple-h1"]');
  await expect(issue).toBeVisible();
  await issue.getByText("More than one main heading", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/quality-light.png" });

  await issue.getByRole("button", { name: /^Fix/ }).click();
  await expect(canvas(page).locator("h1")).toHaveCount(1);
  await expect(issue).toHaveCount(0);
  await undo(page);
  await expect(canvas(page).locator("h1")).toHaveCount(2);
  await expect(issue).toBeVisible();

  await page.getByRole("button", { name: /theme/i }).first().click();
  await page.screenshot({ path: "test-results/quality-dark.png" });
  await page.keyboard.press("Escape");
});

import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("two levels: easy choices, then exact fields; shortcuts on ?", async ({ page }) => {
  await createProject(page, "Levels");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const size = () => heading.evaluate((el) => getComputedStyle(el).fontSize);
  const before = await size();

  await page.getByRole("radio", { name: "Guided" }).click();
  await page
    .getByRole("radiogroup", { name: "Text size" })
    .getByRole("radio", { name: "S" })
    .click();
  await expect.poll(size).toBe("14px");
  await expect(page.getByRole("textbox", { name: "Size", exact: true })).toHaveCount(0);
  await undo(page);
  await expect.poll(size).toBe(before);

  await page.getByRole("radio", { name: "Advanced" }).click();
  await heading.click();
  await page.getByRole("textbox", { name: "Size", exact: true }).fill("20+4*2");
  await expect.poll(size).toBe("28px");

  await heading.click();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Shortcuts" });
  await expect(dialog).toContainText("Duplicate");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

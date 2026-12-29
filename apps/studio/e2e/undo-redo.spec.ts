import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, redo, undo } from "./helpers.ts";

test("undo and redo walk back and forward through insert, text, style and delete", async ({
  page,
}) => {
  await createProject(page, "History");
  const frame = canvas(page);
  const sections = frame.locator("body > *");
  const h1 = frame.locator("h1").first();
  const undoBtn = page.getByRole("button", { name: "Undo" });
  const redoBtn = page.getByRole("button", { name: "Redo" });

  await expect(undoBtn).toBeDisabled();

  // 1. insert hero, 2. insert features
  await insertSection(page, PATTERNS.hero);
  await insertSection(page, PATTERNS.features);
  await expect(sections).toHaveCount(2);
  const originalTitle = (await h1.textContent()) ?? "";
  expect(originalTitle).not.toBe("");

  // 3. text edit through the inspector: five keystrokes = one undo step
  await h1.click();
  const textField = page.getByRole("textbox", { name: "Text", exact: true });
  await textField.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Alpha", { delay: 25 });
  await expect(h1).toHaveText("Alpha");

  // 4. style edit on the hero section
  const hero = sections.first();
  const originalPadding = await hero.evaluate((el) => getComputedStyle(el).paddingTop);
  await hero.click({ position: { x: 3, y: 3 } });
  // Exact numbers belong to the advanced level.
  await page.getByRole("radio", { name: "Advanced" }).click();
  const paddingTop = page.getByRole("textbox", { name: "Padding top", exact: true });
  await paddingTop.fill("11px");
  await expect(hero).toHaveCSS("padding-top", "11px");

  // 5. delete the features section
  // Clear of the edge between them, which resizes the section above.
  await sections.nth(1).click({ position: { x: 3, y: 24 } });
  await page.keyboard.press("Delete");
  await expect(sections).toHaveCount(1);

  // Undo back through each step.
  await undo(page);
  await expect(sections).toHaveCount(2);
  await undo(page);
  await expect(hero).toHaveCSS("padding-top", originalPadding);
  await expect(h1).toHaveText("Alpha");
  await undo(page);
  await expect(h1).toHaveText(originalTitle); // the whole word was one step
  await undo(page);
  await expect(sections).toHaveCount(1); // features gone
  await undo(page);
  await expect(sections).toHaveCount(0); // hero gone
  await expect(undoBtn).toBeDisabled();
  await expect(redoBtn).toBeEnabled();

  // Redo forward through each step.
  await redo(page);
  await expect(sections).toHaveCount(1);
  await redo(page);
  await expect(sections).toHaveCount(2);
  await expect(h1).toHaveText(originalTitle);
  await redo(page);
  await expect(h1).toHaveText("Alpha");
  await redo(page);
  await expect(hero).toHaveCSS("padding-top", "11px");
  await redo(page);
  await expect(sections).toHaveCount(1);
  await expect(redoBtn).toBeDisabled();
});

test("Ctrl+Z / Ctrl+Shift+Z drive the same history", async ({ page }) => {
  await createProject(page, "Keys");
  const frame = canvas(page);
  await insertSection(page, PATTERNS.hero);
  await expect(frame.locator("body > *")).toHaveCount(1);
  await frame
    .locator("body > *")
    .first()
    .click({ position: { x: 3, y: 3 } });
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(frame.locator("body > *")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+Z");
  await expect(frame.locator("body > *")).toHaveCount(1);
});

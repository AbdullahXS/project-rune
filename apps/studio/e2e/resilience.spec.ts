import { BUILT, expect, NEEDS_SOURCES, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("a crashing inspector section leaves the canvas, undo and saving usable", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  await createProject(page, "Crash");
  await insertSection(page, PATTERNS.hero);
  await page.evaluate(async () => {
    const path = "/src/editor/extensions.ts";
    const { editorExtensions } = await import(/* @vite-ignore */ path);
    editorExtensions.inspector.push({
      id: "Broken section",
      applies: () => true,
      Component: () => {
        throw new Error("boom");
      },
    });
  });

  const heading = canvas(page).locator("h1").first();
  const before = await heading.textContent();
  await heading.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Broken section stopped working." }),
  ).toBeVisible();

  const field = page.getByRole("textbox", { name: "Text", exact: true });
  await field.fill("Still editing");
  await expect(heading).toHaveText("Still editing");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await undo(page);
  await expect(heading).toHaveText(before ?? "");
});

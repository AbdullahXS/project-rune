import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("choose an entrance, preview it, and be told about reduced motion", async ({ page }) => {
  await createProject(page, "Motion");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const motion = page.getByRole("region", { name: "Motion" });
  await expect(motion.getByRole("button", { name: "Preview motion" })).toBeDisabled();
  await motion.getByRole("combobox", { name: "When it appears" }).selectOption("rise");
  await motion.getByRole("spinbutton", { name: "Delay (ms)" }).fill("200");
  await motion.getByRole("button", { name: "Preview motion" }).click();
  await expect(heading).toHaveCSS("animation-name", "rm-rise");
  await motion.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/motion-light.png" });
  await expect(heading).toHaveCSS("animation-name", "none", { timeout: 5_000 });

  await undo(page);
  await undo(page);
  await expect(motion.getByRole("combobox", { name: "When it appears" })).toHaveValue("");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(motion.getByRole("note")).toContainText("reduced motion");
});

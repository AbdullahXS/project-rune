import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("choose an entrance, preview it, and be told about reduced motion", async ({ page }) => {
  await createProject(page, "Motion");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const motion = page.getByRole("region", { name: "Motion" });
  await expect(motion.getByRole("button", { name: "Preview motion" })).toBeDisabled();
  const title = motion.getByRole("button", { name: "Motion", exact: true });
  if ((await title.getAttribute("aria-expanded")) === "false") await title.click();
  await motion.getByRole("button", { name: /^When it appears/ }).click();
  await page.getByRole("menuitem", { name: "Rise up" }).click();
  await motion.getByRole("textbox", { name: "Delay" }).fill("200");
  await motion.getByRole("button", { name: "Preview motion" }).click();
  await expect(heading).toHaveCSS("animation-name", "rm-rise");
  await motion.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/motion-light.png" });
  await expect(heading).toHaveCSS("animation-name", "none", { timeout: 5_000 });

  await undo(page);
  await undo(page);
  await expect(motion.getByRole("button", { name: "When it appears: None" })).toBeVisible();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(motion.getByRole("note")).toContainText("reduced motion");
});

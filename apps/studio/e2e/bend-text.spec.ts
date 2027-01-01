/** Words on a curve: set from a heading, bent to a circle, and their words changed afterwards. */
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("a heading goes on a curve and its words can still be changed", async ({ page }) => {
  await createProject(page, "Curve");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  const heading = canvas(page).locator("h1");
  await heading.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set on a curve" }).click();
  await expect(heading).toHaveCount(0);
  const drawing = canvas(page).locator(".rv").first();
  const shape = async () => {
    const box = await drawing.boundingBox();
    return box ? box.width / box.height : 0;
  };
  const arc = await shape();
  expect(arc).toBeGreaterThan(1.2);

  const bend = page.getByRole("textbox", { name: "Bend value" });
  await bend.fill("100");
  await bend.press("Enter");
  await expect.poll(shape).toBeLessThan(1.2);

  const letters = drawing.locator("svg path");
  const words = page.getByRole("textbox", { name: "Words" });
  await words.fill("");
  await words.pressSequentially("Fresh bread");
  await expect(letters).toHaveCount(10);
  await expect(words).toHaveValue("Fresh bread");
  await expect(drawing).toHaveAttribute("aria-label", "Fresh bread");
  // It is made here, not by one of the generators in Create.
  await expect(page.getByRole("button", { name: "Edit in Create" })).toHaveCount(0);

  await words.fill("漢");
  await expect(page.getByRole("alert")).toContainText("no shapes");
  await expect(letters).toHaveCount(10);
});

test("one undo brings the heading back", async ({ page }) => {
  await createProject(page, "Curve undo");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1");
  await heading.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Set on a curve" }).click();
  await expect(heading).toHaveCount(0);
  await undo(page);
  await expect(heading).toHaveCount(1);
});

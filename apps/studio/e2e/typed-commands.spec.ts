/** A change typed in plain words: said first, done with Enter, taken back with one undo. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";

test("headings get the size that was typed", async ({ page }) => {
  await createProject(page, "Typed");
  await insertSection(page, PATTERNS.features);
  const sizes = () =>
    canvas(page)
      .locator("h1, h2, h3")
      .evaluateAll((all) => all.map((el) => getComputedStyle(el).fontSize));
  const before = await sizes();
  expect(new Set(before).size).toBeGreaterThan(1);

  await page.keyboard.press("ControlOrMeta+k");
  const search = page.getByRole("searchbox", { name: "Search commands" });
  await search.fill("make all headings 41");
  const change = page.getByRole("menuitem", { name: /^Size 41 for \d+ headings on this page/ });
  await expect(change).toContainText("Now ");
  // Nothing has happened yet.
  expect(await sizes()).toEqual(before);
  await page.keyboard.press("Enter");
  await expect(change).toHaveCount(0);
  await expect.poll(async () => [...new Set(await sizes())]).toEqual(["41px"]);
  await undo(page);
  await expect.poll(sizes).toEqual(before);

  await page.keyboard.press("ControlOrMeta+k");
  await search.fill("headings 9000");
  await expect(page.getByText("Size goes from 6 to 400.")).toBeVisible();
});

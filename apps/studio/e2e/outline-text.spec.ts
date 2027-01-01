/** Words turned into outlines look the same, can be edited as shapes, and come back with one undo. */
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";
import { difference } from "./pixels.ts";

test("a heading becomes shapes that lie where its letters were", async ({ page }) => {
  await createProject(page, "Outlines");
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
  const heading = canvas(page).locator("h1");
  const letters = ((await heading.textContent()) ?? "").replace(/\s/g, "").length;
  const place = await heading.boundingBox();
  const shot = () => page.screenshot({ clip: place!, animations: "disabled" });
  // Nothing selected, so that no frame lies over the letters.
  const plain = async () => {
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    return shot();
  };
  const before = await plain();

  await heading.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Turn into outlines" }).click();
  await expect(heading).toHaveCount(0);
  const paths = canvas(page).locator(".rv svg path");
  // Two letters may be one shape, like fi.
  await expect.poll(() => paths.count()).toBeGreaterThan(letters * 0.8);
  await expect(canvas(page).locator(".rv")).toHaveAttribute("aria-label", /\w/);
  const { strays } = await difference(page, before, await plain());
  // Letters one pixel further away, or 1 % larger, give 0.02 and 0.09.
  expect(strays).toBeLessThan(0.005);

  // Narrower than the words were: they shrink with the page and nothing sticks out.
  await page.getByRole("radio", { name: "Mobile" }).click({ force: true });
  const fits = () =>
    canvas(page)
      .locator(".rv")
      .first()
      .evaluate((el) => el.getBoundingClientRect().right <= el.ownerDocument.body.clientWidth);
  await expect.poll(fits).toBe(true);
  await page.getByRole("radio", { name: "Desktop" }).click({ force: true });

  await canvas(page).locator(".rv").first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Edit shape" })).toBeVisible();
  await page.keyboard.press("Escape");
  await undo(page);
  await expect(heading).toHaveCount(1);
  await expect(paths).toHaveCount(0);
});

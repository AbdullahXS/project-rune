/** The widths for tablets and phones can be chosen, and each screen is then shown with its design. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";
import { look } from "./look.ts";

test("a narrower tablet is shown at its width, with its own design", async ({ page }) => {
  await createProject(page, "Sizes");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Screen sizes…" }).click();
  const dialog = page.getByRole("dialog", { name: "Screen sizes" });
  await dialog.getByRole("textbox", { name: "Tablet" }).fill("700");
  await dialog.getByRole("textbox", { name: "Mobile" }).fill("500");
  expect(await look(page, "screen-sizes", { widths: [390, 1440] })).toEqual([]);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  const fits = (width: number) =>
    canvas(page)
      .locator("body")
      .evaluate(
        (b, w) => b.ownerDocument.defaultView!.matchMedia(`(max-width: ${w}px)`).matches,
        width,
      );
  expect(await fits(700)).toBe(false);
  await page.getByRole("radio", { name: "Tablet" }).click({ force: true });
  await expect.poll(() => fits(700)).toBe(true);
  expect(await fits(500)).toBe(false);
  await page.getByRole("radio", { name: "Mobile" }).click({ force: true });
  await expect.poll(() => fits(500)).toBe(true);
});

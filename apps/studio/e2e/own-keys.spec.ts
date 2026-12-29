import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";
import { look } from "./look.ts";

test("own keys: chosen in the list, with a warning, and kept", async ({ page }) => {
  await createProject(page, "Keys");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  const list = page.getByRole("dialog", { name: "Shortcuts" });

  await page.keyboard.press("?");
  await list.getByRole("button", { name: /^Text: T/ }).click();
  await page.keyboard.press("Control+z");
  await expect(list.getByRole("status")).toContainText("Undo");
  await page.keyboard.press("r");
  await expect(list.getByRole("status")).toContainText("“Rectangle”");
  expect(await look(page, "own-keys", { widths: [390, 1440] })).toEqual([]);
  await list.getByRole("button", { name: "Use it here" }).click();
  await expect(list.getByRole("button", { name: /^Text: R\./ })).toBeFocused();
  await expect(list.getByRole("button", { name: "Rectangle: no keys. Change" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);

  await page.keyboard.press("r");
  await expect(page.locator('[data-tool-id="text"]')).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(canvas(page).locator("h1").first()).toBeVisible();
  await page.keyboard.press("?");
  await expect(list.getByRole("button", { name: /^Text: R\./ })).toBeVisible();
  await list.getByRole("button", { name: "Usual keys" }).click();
  await expect(list.getByRole("button", { name: /^Text: T\./ })).toBeVisible();
});

test("a variable font has sliders for its axes", async ({ page }) => {
  await createProject(page, "Axes");
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  await page.getByRole("radio", { name: "Advanced" }).click();
  await page.getByRole("button", { name: /^Font:/ }).click();
  const fonts = page.getByRole("dialog", { name: "Font" });
  await fonts.getByRole("combobox", { name: "Search fonts" }).fill("fraunces");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(fonts).toHaveCount(0);

  await page.getByRole("button", { name: "More type settings" }).click();
  const more = page.getByRole("dialog", { name: "More type settings" });
  const css = (name: "fontVariationSettings" | "fontWeight") =>
    heading.evaluate((el, key) => getComputedStyle(el)[key], name);
  await more.getByRole("slider", { name: "Softness" }).press("End");
  await expect.poll(() => css("fontVariationSettings")).toBe('"SOFT" 100');
  const weight = more.getByRole("slider", { name: "Exact weight" });
  const before = Number(await weight.inputValue());
  await weight.press("ArrowRight");
  await expect.poll(() => css("fontWeight")).toBe(String(before + 1));
  await expect(canvas(page).locator("#rune-fonts")).toHaveAttribute(
    "href",
    /wght,SOFT@100\.\.900,0\.\.100/,
  );
  expect(await look(page, "font-axes", { widths: [1440] })).toEqual([]);
  await more.getByRole("button", { name: "Usual axes" }).click();
  await expect.poll(() => css("fontVariationSettings")).toBe("normal");
});

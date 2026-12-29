import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, createProject, insertSection, PATTERNS, undo } from "./helpers.ts";
import { look } from "./look.ts";

test("colours: opacity, and the design's own colours offered again", async ({ page }) => {
  test.setTimeout(60_000);
  await createProject(page, "Colours");
  await advancedMode(page);
  await insertSection(page, PATTERNS.hero);
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const field = page.getByRole("button", { name: /^Colour: / });
  await field.click();
  await page.getByRole("textbox", { name: "Colour hex" }).fill("#c2410c");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Colour" })).toBeHidden();
  await expect(heading).toHaveCSS("color", "rgb(194, 65, 12)");
  await expect(field).toContainText("#c2410c");

  const opacity = page.getByRole("textbox", { name: "Colour opacity" });
  await expect(opacity).toHaveValue("100%");
  // Quick changes to one property are a single undo step (history.ts, 800 ms).
  await page.waitForTimeout(900);
  await opacity.fill("50");
  await opacity.press("Tab");
  await expect(opacity).toHaveValue("50%");
  await expect(field).toContainText("#c2410c");
  const name = field.getByTestId("colour-name");
  expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await expect(heading).toHaveCSS("color", /rgba\(194, 65, 12, 0\.5\d*\)/);
  await undo(page);
  await expect(heading).toHaveCSS("color", "rgb(194, 65, 12)");

  await canvas(page).locator("p").first().click();
  await field.click();
  await page
    .getByRole("group", { name: "Colour: colours in this design" })
    .getByRole("button", { name: "#c2410c" })
    .click();
  await page.keyboard.press("Escape");
  await expect(canvas(page).locator("p").first()).toHaveCSS("color", "rgb(194, 65, 12)");
  expect(await look(page, "inspector", { widths: [390, 1440, 1920] })).toEqual([]);
});

test("rarely used type settings wait behind one button, which shows when they are used", async ({
  page,
}) => {
  await createProject(page, "Rare");
  await advancedMode(page);
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  const type = page.getByRole("region", { name: "Typography" });
  const wrap = page.getByRole("combobox", { name: "Text wrap" });
  const more = type.getByRole("button", { name: "More type settings" });
  await expect(wrap).toHaveCount(0);
  await expect(more.locator("i")).toHaveCount(0);
  await more.click();
  await wrap.selectOption("pretty");
  await page.keyboard.press("Escape");
  await expect(wrap).toHaveCount(0);
  await expect(more.locator("i")).toHaveCount(1);
  // Firefox has no such line breaks yet: the choice is kept, and other browsers show it.
  if (await page.evaluate(() => CSS.supports("text-wrap-style", "pretty"))) {
    await expect(canvas(page).locator("h1").first()).toHaveCSS("text-wrap-style", "pretty");
  }
  await more.click();
  await expect(wrap).toHaveValue("pretty");
});

test("an element can have several shadows of its own", async ({ page }) => {
  test.setTimeout(60_000);
  await createProject(page, "Shadows");
  await advancedMode(page);
  await insertSection(page, PATTERNS.hero);
  const button = canvas(page).getByText("Get started");
  await button.click();
  const effects = page.getByRole("region", { name: "Effects" });
  const heading = effects.getByRole("button", { name: "Effects" });
  if ((await heading.getAttribute("aria-expanded")) === "false") await heading.click();
  // The button already has the brand shadow; adding to it makes the shadow its own.
  await effects.getByRole("button", { name: "Add effect" }).click();
  await page.getByRole("button", { name: "Inner shadow" }).click();
  const list = effects.getByRole("list", { name: "Effects" }).getByRole("listitem");
  await expect(list).toHaveCount(2);
  await effects.getByRole("button", { name: /^Inner shadow: / }).click();
  const y = page.getByRole("textbox", { name: "Shadow Y" });
  await y.fill("-6");
  await y.press("Tab");
  await page.getByRole("textbox", { name: "Shadow blur value" }).fill("12");
  await expect(button).toHaveCSS(
    "box-shadow",
    "rgba(0, 0, 0, 0.25) 0px -6px 12px 0px inset, rgba(16, 18, 23, 0.06) 0px 1px 2px 0px",
  );
  await page.keyboard.press("Escape");
  await list.first().scrollIntoViewIfNeeded();
  expect(await look(page, "shadows", { widths: [1440] })).toEqual([]);

  await page.waitForTimeout(900);
  await effects.getByRole("button", { name: "Remove Drop shadow" }).click();
  await expect(button).toHaveCSS("box-shadow", /^rgba\(0, 0, 0, 0\.25\)[^,]*[^)]*inset$/);
  await page.waitForTimeout(900);
  await effects.getByRole("button", { name: "Remove Inner shadow" }).click();
  await expect(button).toHaveCSS("box-shadow", "none");
  await undo(page);
  await expect(button).toHaveCSS("box-shadow", /inset$/);
});

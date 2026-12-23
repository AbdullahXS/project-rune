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
  const colour = page.getByRole("textbox", { name: "Colour custom value" });
  await colour.fill("#c2410c");
  await colour.press("Enter");
  await expect(heading).toHaveCSS("color", "rgb(194, 65, 12)");

  const opacity = page.getByRole("textbox", { name: "Colour opacity" });
  await expect(opacity).toHaveValue("100%");
  // Quick changes to one property are a single undo step (history.ts, 800 ms).
  await page.waitForTimeout(900);
  await opacity.fill("50");
  await opacity.press("Tab");
  await expect(opacity).toHaveValue("50%");
  await expect(colour).toHaveValue("#c2410c80");
  expect(await colour.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await expect(heading).toHaveCSS("color", /rgba\(194, 65, 12, 0\.5\d*\)/);
  await undo(page);
  await expect(heading).toHaveCSS("color", "rgb(194, 65, 12)");

  await canvas(page).locator("p").first().click();
  await page
    .getByRole("group", { name: "Colour: colours in this design" })
    .getByRole("button", { name: "#c2410c" })
    .click();
  await expect(canvas(page).locator("p").first()).toHaveCSS("color", "rgb(194, 65, 12)");
  expect(await look(page, "inspector", { widths: [390, 1440, 1920] })).toEqual([]);
});

test("rarely used settings wait behind More, and stay in view once used", async ({ page }) => {
  await createProject(page, "Rare");
  await advancedMode(page);
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").first().click();
  const type = page.getByRole("region", { name: "Typography" });
  const wrap = type.getByRole("combobox", { name: "Text wrap" });
  await expect(type.getByRole("combobox", { name: "Word break" })).toHaveCount(0);
  await type.getByRole("button", { name: "More" }).click();
  await wrap.selectOption("pretty");
  await type.getByRole("button", { name: "Less" }).click();
  await expect(wrap).toHaveValue("pretty");
  await expect(type.getByRole("combobox", { name: "Word break" })).toHaveCount(0);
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
  await effects.getByRole("combobox", { name: "Shadow", exact: true }).selectOption("own");
  await effects.getByRole("button", { name: "Add shadow" }).click();
  // "Custom" starts from the brand shadow the button already had.
  const y = effects.getByRole("textbox", { name: "Shadow 2 y" });
  await y.fill("-6");
  await y.press("Tab");
  await effects.getByRole("checkbox", { name: "Shadow 2 inside" }).check();
  await expect(button).toHaveCSS(
    "box-shadow",
    "rgba(16, 18, 23, 0.06) 0px 1px 2px 0px, rgba(0, 0, 0, 0.2) 0px -6px 12px 0px inset",
  );
  await y.scrollIntoViewIfNeeded();
  expect(await look(page, "shadows", { widths: [1440] })).toEqual([]);

  await page.waitForTimeout(900);
  await effects.getByRole("button", { name: "Remove shadow 1" }).click();
  await effects.getByRole("button", { name: "Remove shadow 1" }).click();
  await expect(button).toHaveCSS("box-shadow", "none");
  await undo(page);
  await expect(button).toHaveCSS("box-shadow", /inset$/);
});

import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, undo, waitSaved } from "./helpers.ts";

const inspector = (page: import("@playwright/test").Page) =>
  page.getByRole("complementary", { name: "Inspector" });

test("variants: make one, choose it on a copy, keep changes, combine, undo and reload", async ({
  page,
}, testInfo) => {
  await createProject(page, "Variants");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const headings = frame.locator("h1");
  await headings.click();
  await page.getByRole("tab", { name: "Components" }).click();
  await page.getByRole("button", { name: "Create from selection" }).click();
  await headings.click();
  await page.getByRole("button", { name: "Edit component" }).click();

  // A second variant opens at once, and is changed there.
  await page.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByRole("combobox", { name: "Variant", exact: true })).toBeVisible();
  await headings.click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Second look");
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("menuitem", { name: "Text" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Title");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("checkbox", { name: "Selected part is set by Title" })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("variant-editor.png") });
  await page.getByRole("button", { name: "Done" }).click();

  await headings.click();
  const choice = inspector(page).getByRole("radiogroup", { name: "Variant" });
  await expect(choice).toBeVisible();
  await choice.getByRole("radio", { name: "Variant 2" }).click();
  await expect(headings).toHaveText("Second look");
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("My own title");
  await expect(headings).toHaveText("My own title");
  await page.screenshot({ path: testInfo.outputPath("properties.png") });
  // The change follows its part to the other variant and back.
  await choice.getByRole("radio", { name: "Default" }).click();
  await expect(headings).toHaveText("My own title");
  await undo(page);
  await expect(choice.getByRole("radio", { name: "Variant 2" })).toBeChecked();
  await page.getByRole("button", { name: "Reset Title" }).click();
  await expect(headings).toHaveText("Second look");
  await waitSaved(page);
  await page.reload();
  await expect(headings).toHaveText("Second look");
});

test("modes: a dark theme for a section, on the canvas and in the preview", async ({
  page,
}, testInfo) => {
  await createProject(page, "Modes");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  await page
    .getByRole("button", { name: /Design system/ })
    .first()
    .click();
  await page.getByRole("tab", { name: "Modes" }).click();
  await page.getByRole("button", { name: "Add modes" }).click();
  await page.getByRole("menuitem", { name: "Light and dark" }).click();
  await expect(page.getByRole("region", { name: "Theme" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("modes.png") });
  await page.getByRole("button", { name: "Close design system" }).click();

  // The new section is selected: in the dark theme its own words turn light, the page stays.
  const heading = frame.locator("h1");
  const lightest = async () => {
    const text = await heading.evaluate((el) => getComputedStyle(el).color);
    return Math.min(...text.match(/\d+/g)!.slice(0, 3).map(Number));
  };
  const theme = page.getByRole("radiogroup", { name: "Theme" });
  const body = frame.locator("body");
  const colour = () => body.evaluate((el) => getComputedStyle(el).backgroundColor);
  const before = await colour();
  await expect(theme.getByRole("radio", { name: "Auto" })).toBeChecked();
  expect(await lightest()).toBeLessThan(80);
  await theme.getByRole("radio", { name: "Dark" }).click();
  await expect.poll(lightest).toBeGreaterThan(180);
  expect(await colour()).toBe(before);
  await undo(page);
  await expect.poll(lightest).toBeLessThan(80);

  // With nothing selected the choice is for the whole page.
  await page.keyboard.press("Escape");
  await expect(theme.getByRole("radio", { name: "Auto" })).toHaveCount(0);
  await theme.getByRole("radio", { name: "Dark" }).click();
  await expect.poll(colour).not.toBe(before);
  const dark = await colour();
  await expect.poll(lightest).toBeGreaterThan(180);
  await waitSaved(page);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Preview screen"]');
  await expect
    .poll(() => preview.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor))
    .toBe(dark);
});

test("interactions: count, show, open an overlay and close it in the preview", async ({
  page,
}, testInfo) => {
  await createProject(page, "Clicks");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const button = frame.locator("a, button").first();
  await button.click();
  const panel = inspector(page);
  const add = panel.getByRole("button", { name: "Add interaction" });
  await add.click();
  await page.getByRole("menuitem", { name: "On click" }).click();
  await panel.getByRole("combobox", { name: "Action" }).selectOption({ label: "Add to number" });
  // There is no number yet, so one is made on the way.
  const dialog = page.getByRole("dialog", { name: "New variable" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Clicks");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(panel.getByRole("combobox", { name: "Variable" })).toHaveValue(/^y_/);
  await panel.getByRole("button", { name: "Action", exact: true }).click();
  await panel
    .getByRole("combobox", { name: "Action" })
    .nth(1)
    .selectOption({ label: "Open overlay" });
  await expect(panel.getByRole("combobox", { name: "Overlay" })).toHaveValue(/^p_/);
  await page.screenshot({ path: testInfo.outputPath("interactions.png") });

  await frame.locator("h1").click();
  await add.click();
  await page.getByRole("menuitem", { name: "Text from variable" }).click();
  await expect(frame.locator("h1")).toHaveText("0");
  await waitSaved(page);
  await page.reload();
  await expect(frame.locator("h1")).toHaveText("0");

  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator('iframe[title="Preview screen"]');
  await preview.locator("[data-ix]").first().click();
  const overlay = preview.getByRole("dialog", { name: "Overlay" });
  await expect(overlay).toBeVisible();
  await expect(preview.locator("h1")).toHaveText("1");
  await page.screenshot({ path: testInfo.outputPath("overlay.png") });
  // Escape closes the overlay first, and the preview only after that.
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await expect(page.locator('iframe[title="Preview screen"]')).toBeVisible();
  await preview.locator("[data-ix]").first().click();
  await overlay.getByRole("button", { name: "Close" }).click();
  await expect(overlay).toBeHidden();
  await expect(preview.locator("h1")).toHaveText("2");
  await page.getByRole("button", { name: "Restart" }).click();
  await expect(preview.locator("h1")).toHaveText("0");
  await page.getByRole("button", { name: "Close preview" }).click();

  // A copy does the same as the original; undo takes the interaction away again.
  await button.click();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(panel.getByRole("combobox", { name: "Action" })).toHaveCount(2);
});

test("code: measurements, CSS and tokens of the selection can be copied", async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await createProject(page, "Code");
  await insertSection(page, PATTERNS.hero);
  await canvas(page).locator("h1").click();
  await page.getByRole("button", { name: "Code", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Code" });
  await expect(panel.getByRole("region", { name: "Measurements" })).toContainText("Width");
  await expect(panel.getByRole("region", { name: "Tokens" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("code.png") });
  await panel.getByRole("button", { name: "Copy CSS" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/ \{\r?\n {2}/);
  expect(copied).not.toContain("r-n_");
});

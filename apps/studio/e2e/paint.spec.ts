import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  switchViewport,
  undo,
} from "./helpers.ts";

/** Pictures for a human eye: `RUNE_SHOTS=1`. */
async function shot(page: Page, name: string) {
  if (!process.env.RUNE_SHOTS) return;
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `../../.tmp/paint/${name}-${theme}.png` });
  }
}

async function start(page: Page, name: string) {
  test.setTimeout(120_000);
  await createProject(page, name);
  await advancedMode(page);
  await insertSection(page, PATTERNS.hero);
}

/** Opens a section of the inspector if it is closed. */
async function section(page: Page, name: string): Promise<Locator> {
  const region = page.getByRole("region", { name, exact: true });
  const title = region.getByRole("button", { name, exact: true });
  if ((await title.getAttribute("aria-expanded")) === "false") await title.click();
  return region;
}

const css = (el: Locator, name: string) =>
  el.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), name);

async function boxOf(el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (!box) throw new Error("not visible");
  return box;
}

test("the colour picker: live, one undo step per drag, Escape takes a drag back", async ({
  page,
}) => {
  await start(page, "Picker");
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  const colour = () => css(heading, "color");
  const first = await colour();
  await page.getByRole("button", { name: /^Colour: / }).click();
  const picker = page.getByRole("dialog", { name: "Colour", exact: true });
  await expect(picker.getByRole("textbox", { name: "Colour hex" })).toBeFocused();
  await shot(page, "picker");

  const box = await boxOf(picker.locator(".cp-area"));
  await page.mouse.move(box.x + 30, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 40, { steps: 4 });
  const middle = await colour();
  expect(middle).not.toBe(first);
  // A pause longer than the merge window is still the same drag.
  await page.waitForTimeout(1000);
  await page.mouse.move(box.x + 200, box.y + 90, { steps: 4 });
  await page.mouse.up();
  await expect.poll(colour).not.toBe(middle);
  const chosen = await colour();

  await page.waitForTimeout(900);
  await page.mouse.move(box.x + 200, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 10, { steps: 4 });
  await expect.poll(colour).not.toBe(chosen);
  await page.keyboard.press("Escape");
  await expect.poll(colour).toBe(chosen);
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.up();
  await expect.poll(colour).toBe(chosen);

  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await undo(page);
  await expect.poll(colour).toBe(first);
});

test("the picker: exact values, contrast with a fix, shades and a saved colour", async ({
  page,
}) => {
  await start(page, "Values");
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  await page.getByRole("button", { name: /^Colour: / }).click();
  const picker = page.getByRole("dialog", { name: "Colour", exact: true });
  await picker.getByRole("textbox", { name: "Colour hex" }).fill("#ffd000");
  await expect(heading).toHaveCSS("color", "rgb(255, 208, 0)");
  const contrast = picker.getByRole("group", { name: "Contrast" });
  await expect(contrast).toContainText("Low");
  await shot(page, "picker-low");
  await contrast.getByRole("button", { name: "Fix" }).click();
  await expect(contrast).toContainText("AA");

  await picker.getByRole("combobox", { name: "Format" }).selectOption("rgb");
  await picker.getByRole("textbox", { name: "Red" }).fill("10");
  await picker.getByRole("textbox", { name: "Green" }).fill("20");
  await picker.getByRole("textbox", { name: "Blue" }).fill("200");
  await expect(heading).toHaveCSS("color", "rgb(10, 20, 200)");
  await picker.getByRole("radio", { name: "Shades" }).click();
  await expect(picker.getByRole("group", { name: "Shades" }).getByRole("button")).toHaveCount(11);
  await shot(page, "picker-shades");
  await picker.getByRole("radio", { name: "Library" }).click();
  await picker.getByRole("button", { name: "Save as new colour" }).click();
  await picker.getByRole("textbox", { name: "Name" }).fill("ink blue");
  await picker.getByRole("button", { name: "Save", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Colour: / })).toContainText(/ink/i);
  await expect(heading).toHaveCSS("color", "rgb(10, 20, 200)");
});

test("a design-system colour changes everywhere, and its letters stay readable", async ({
  page,
}) => {
  await start(page, "Everywhere");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const fill = await section(page, "Fill");
  await fill.getByRole("button", { name: /^Fill: / }).click();
  const picker = page.getByRole("dialog", { name: /^Fill: / });
  await picker.getByRole("radio", { name: "Everywhere" }).click();
  await expect(picker.getByRole("region", { name: "Used by" })).toContainText(/Used by \d+/);
  await picker.getByRole("checkbox", { name: "Text on it stays readable" }).check();
  await picker.getByRole("textbox", { name: "Fill hex" }).fill("#ffe680");
  await expect(button).toHaveCSS("background-color", "rgb(255, 230, 128)");
  await expect(button).not.toHaveCSS("color", "rgb(255, 255, 255)");
  await shot(page, "everywhere");
});

test("fills: add, reorder with the keyboard, hide, fade, and gradients on bar and canvas", async ({
  page,
}) => {
  await start(page, "Fills");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const fill = await section(page, "Fill");
  const image = () => css(button, "background-image");
  await fill.getByRole("button", { name: "Add fill" }).click();
  const rows = fill.getByRole("list", { name: "Fills" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);

  await fill.getByRole("button", { name: /^Fill 1: / }).click();
  const editor = page.getByRole("dialog", { name: /^Fill 1: / });
  await editor.getByRole("radio", { name: "Linear" }).click();
  await expect.poll(image).toContain("linear-gradient");
  const bar = editor.getByRole("group", { name: "Colour stops" });
  await expect(bar.getByRole("slider")).toHaveCount(2);
  const box = await boxOf(bar);
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
  await expect(bar.getByRole("slider")).toHaveCount(3);
  await expect(editor.getByRole("textbox", { name: "Stop 2 position" })).toHaveValue("40");
  await bar.getByRole("slider", { name: "Stop 2" }).press("Shift+ArrowRight");
  await expect(editor.getByRole("textbox", { name: "Stop 2 position" })).toHaveValue("50");
  await shot(page, "gradient");
  await page.keyboard.press("Delete");
  await expect(bar.getByRole("slider")).toHaveCount(2);

  // The end of the line on the canvas turns the gradient; the popover stays.
  const angle = editor.getByRole("textbox", { name: "Gradient angle" });
  await expect(angle).toHaveValue("180");
  const end = await boxOf(page.locator(".gh-end").last());
  const other = await boxOf(page.locator(".gh-end").first());
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 150, (end.y + other.y + end.height) / 2, { steps: 5 });
  await page.mouse.up();
  await expect(angle).toHaveValue(/^(89|90|91)$/);
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();

  const grip = rows.first().getByRole("button", { name: /^Move / });
  await grip.press("ArrowDown");
  await expect(rows.nth(1)).toContainText("Linear");
  await rows
    .nth(1)
    .getByRole("button", { name: /^Hide / })
    .click();
  await expect.poll(image).not.toContain("linear-gradient(8");
  await shot(page, "fills");
  await rows
    .nth(1)
    .getByRole("button", { name: /^Remove / })
    .click();
  await expect(rows).toHaveCount(1);
});

test("stroke: sides, styles, position and one corner", async ({ page }) => {
  await start(page, "Stroke");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const stroke = await section(page, "Stroke");
  const add = stroke.getByRole("button", { name: "Add stroke" });
  if (await add.isVisible()) await add.click();
  await stroke.getByRole("textbox", { name: "Stroke width" }).fill("3");
  await stroke.getByRole("radio", { name: "Dashed" }).click();
  await expect(button).toHaveCSS("border-top-width", "3px");
  await expect(button).toHaveCSS("border-top-style", "dashed");
  const sides = stroke.getByRole("radiogroup", { name: "Sides" });
  await sides.getByRole("radio", { name: "Bottom" }).click();
  await stroke.getByRole("textbox", { name: "Bottom stroke width" }).fill("8");
  await expect(button).toHaveCSS("border-bottom-width", "8px");
  await expect(button).toHaveCSS("border-top-width", "3px");
  await stroke
    .getByRole("radiogroup", { name: "Corners" })
    .getByRole("radio", { name: "Top left" })
    .click();
  await stroke.getByRole("textbox", { name: "Top left radius" }).fill("20");
  await expect(button).toHaveCSS("border-top-left-radius", "20px");
  await expect(button).not.toHaveCSS("border-top-right-radius", "20px");
  await shot(page, "stroke");
  await stroke.getByRole("radio", { name: "Outside" }).click();
  await expect(button).toHaveCSS("outline-style", "dashed");
  await expect(button).toHaveCSS("border-top-width", "0px");
  await stroke.getByRole("button", { name: "Remove stroke" }).click();
  await expect(button).not.toHaveCSS("outline-style", "dashed");
});

test("effects: depth, more effects, hide, copy to another element", async ({ page }) => {
  await start(page, "Effects");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const effects = await section(page, "Effects");
  const add = async (name: string) => {
    await effects.getByRole("button", { name: "Add effect" }).click();
    await shot(page, "effects-add");
    await page
      .getByRole("dialog", { name: "Add effect" })
      .getByRole("button", { name, exact: true })
      .click();
  };
  await add("Raised");
  await effects.getByRole("button", { name: /^Depth: / }).click();
  const depth = page.getByRole("dialog", { name: "Depth" });
  await depth.getByRole("textbox", { name: "Height value" }).fill("40");
  await expect(button).toHaveCSS("box-shadow", /0px 40px 72px/);
  await depth.getByRole("textbox", { name: "Light angle" }).fill("270");
  await expect(button).toHaveCSS("box-shadow", /40px 0px 72px/);
  await shot(page, "depth");
  await page.keyboard.press("Escape");
  await add("Blur");
  await expect(button).toHaveCSS("filter", "blur(6px)");
  await effects.getByRole("button", { name: "Hide Blur" }).click();
  await expect(button).toHaveCSS("filter", "none");
  await effects.getByRole("button", { name: "Show Blur" }).click();
  await expect(button).toHaveCSS("filter", "blur(6px)");
  await add("Adjust");
  await effects.getByRole("button", { name: /^Adjust/ }).click();
  await shot(page, "adjust");
  await page.getByRole("dialog").getByRole("button", { name: "Mono" }).click();
  await expect(button).toHaveCSS("filter", /grayscale\(1\)/);
  await page.keyboard.press("Escape");
  await effects.getByRole("button", { name: "Effect actions" }).click();
  await page.getByRole("menuitem", { name: "Copy effects" }).click();
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  await effects.getByRole("button", { name: "Effect actions" }).click();
  await page.getByRole("menuitem", { name: "Paste effects" }).click();
  await expect(heading).toHaveCSS("box-shadow", /40px 0px 72px/);
  await shot(page, "effects");
});

test("a smaller screen and several elements: own values, none, and Mixed", async ({ page }) => {
  await start(page, "Sizes");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const ground = await css(button, "background-color");
  await switchViewport(page, "Mobile 390");
  const fill = await section(page, "Fill");
  await fill.getByRole("button", { name: /^Remove / }).click();
  await expect(button).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await switchViewport(page, "Desktop 1440");
  await expect(button).toHaveCSS("background-color", ground);

  const heading = canvas(page).locator("h1").first();
  await heading.click({ modifiers: ["Shift"] });
  await page.waitForTimeout(500);
  await shot(page, "mixed");
  await expect(fill.getByRole("button", { name: "Fill: Mixed" })).toContainText("Mixed");
  await fill.getByRole("button", { name: "Fill: Mixed" }).click();
  await page.getByRole("textbox", { name: "Fill hex" }).fill("#123456");
  await expect(button).toHaveCSS("background-color", "rgb(18, 52, 86)");
  await expect(heading).toHaveCSS("background-color", "rgb(18, 52, 86)");
});

test("guided: colours and moods on the element, words on the sliders", async ({ page }) => {
  await start(page, "Guided look");
  await page.getByRole("radio", { name: "Guided" }).click();
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const ask = page.getByRole("tabpanel", { name: /Colour|Shape/ });
  await page.getByRole("tab", { name: "Shape" }).click();
  await ask.getByRole("slider", { name: "Corners" }).focus();
  await page.keyboard.press("Home");
  await expect(button).toHaveCSS("border-top-left-radius", "0px");
  await ask.getByRole("textbox", { name: "Depth value" }).fill("30");
  await expect(button).toHaveCSS("box-shadow", /0px 30px/);
  await page.getByRole("tab", { name: "Colour" }).click();
  const before = await css(button, "background-color");
  await ask
    .getByRole("radiogroup", { name: "Colours" })
    .locator('[role="radio"][aria-checked="false"]')
    .first()
    .click();
  await expect(button).not.toHaveCSS("background-color", before);
  await ask.scrollIntoViewIfNeeded();
  await shot(page, "guided-button");
  const hero = canvas(page).locator("section").first();
  await hero.click({ position: { x: 10, y: 10 } });
  await ask
    .getByRole("radiogroup", { name: "Background mood" })
    .getByRole("radio", { name: "Aurora" })
    .click();
  await expect(hero).toHaveCSS("background-image", /radial-gradient.*radial-gradient/);
  await expect(ask.getByRole("radio", { name: "Aurora" })).toBeChecked();
  await ask.scrollIntoViewIfNeeded();
  await shot(page, "guided-section");
});

test("fills: a picture and a pattern, and another colour under the pointer", async ({ page }) => {
  await start(page, "Pictures");
  const button = canvas(page).getByRole("link", { name: "Get started" });
  await button.click();
  const fill = await section(page, "Fill");
  await fill.getByRole("button", { name: /^Fill: / }).click();
  // Scrolling the inspector leaves the panel open.
  await fill.evaluate((el) => {
    let at: Element | null = el;
    while (at && at.scrollHeight <= at.clientHeight + 40) at = at.parentElement;
    at?.scrollBy(0, 30);
  });
  await page.waitForTimeout(300);
  await page.getByRole("radio", { name: "Pattern" }).click();
  await page.getByRole("radio", { name: "Checks" }).click();
  await expect(button).toHaveCSS("background-image", /conic-gradient/);
  await shot(page, "pattern");
  await page.getByRole("radio", { name: "Picture", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await chooser).setFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(button).toHaveCSS("background-image", /^url\(/);
  await page.getByRole("radio", { name: "Fit", exact: true }).click();
  await expect(button).toHaveCSS("background-size", "contain");
  await page.getByRole("radio", { name: "Solid" }).click();
  await page.getByRole("textbox", { name: "Fill hex" }).fill("#224466");
  await page.keyboard.press("Escape");
  await expect(button).toHaveCSS("background-color", "rgb(34, 68, 102)");

  const states = await section(page, "States");
  await states
    .getByRole("radio", { name: /^Hover/ })
    .first()
    .click();
  await fill.getByRole("button", { name: /^Fill: / }).click();
  await page.getByRole("textbox", { name: "Fill hex" }).fill("#aa3300");
  await page.keyboard.press("Escape");
  await states.getByRole("radio", { name: /^Normal/ }).click();
  await page.mouse.move(5, 5);
  await expect(button).toHaveCSS("background-color", "rgb(34, 68, 102)");
  await button.hover();
  await expect(button).toHaveCSS("background-color", "rgb(170, 51, 0)");
  await fill.scrollIntoViewIfNeeded();
  if (process.env.RUNE_SHOTS) {
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await fill.getByRole("button", { name: /^Fill: / }).click();
      await shot(page, `wide-${width}`);
      await page.keyboard.press("Escape");
    }
  }
});

test("harmony: colours that go with the chosen one, from one click", async ({ page }) => {
  await start(page, "Harmony");
  const heading = canvas(page).locator("h1").first();
  await heading.click();
  await page.getByRole("button", { name: /^Colour: / }).click();
  const picker = page.getByRole("dialog", { name: "Colour", exact: true });
  const hex = picker.getByRole("textbox", { name: "Colour hex" });
  await hex.fill("#1d6fd1");
  await hex.press("Tab");
  await expect(heading).toHaveCSS("color", "rgb(29, 111, 209)");
  await picker.getByRole("radio", { name: "Harmony" }).click();
  const rows = picker.locator(".cp-harmony");
  expect(await rows.count()).toBeGreaterThan(3);
  // Each row holds the colour itself, and marks it.
  for (const row of await rows.all()) {
    await expect(row.getByRole("button", { name: "#1d6fd1", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  const other = rows.first().getByRole("button").last();
  const name = (await other.getAttribute("aria-label"))!;
  expect(name).toMatch(/^#[\da-f]{6}$/);
  expect(name).not.toBe("#1d6fd1");
  // Changes of one property within 0.8 seconds are one step for Undo.
  await page.waitForTimeout(1000);
  await other.click();
  const channels = [1, 3, 5].map((i) => Number.parseInt(name.slice(i, i + 2), 16));
  await expect(heading).toHaveCSS("color", `rgb(${channels.join(", ")})`);
  await shot(page, "harmony");
  await page.keyboard.press("Escape");
  await undo(page);
  await expect(heading).toHaveCSS("color", "rgb(29, 111, 209)");
});

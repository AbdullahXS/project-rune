/** Arrange, layout, states, screen sizes, Guided and the panel around them, used as a person would. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import {
  advancedMode,
  canvas,
  createProject,
  insertSection,
  PATTERNS,
  redo,
  switchViewport,
  undo,
} from "./helpers.ts";
import { look } from "./look.ts";

test.describe.configure({ timeout: 120_000 });

/** Newer Chrome reports `flex-end` as `flow-end`, for any page. */
const END = /^(flex|flow)-end$/;
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const enter = async (page: Page, name: string, text: string) => {
  await field(page, name).fill(text);
  await field(page, name).press("Enter");
};
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const start = async (page: Page, name: string) => {
  await createProject(page, name);
  await insertSection(page, PATTERNS.hero);
  await advancedMode(page);
};
const button = (page: Page) => canvas(page).getByRole("link", { name: "Get started" });

test("arrange: real numbers, proportions, rotation, flip, order and pins", async ({ page }) => {
  await start(page, "Arrange");
  await button(page).click();
  const layout = region(page, "Layout");
  // In the layout the place is shown but belongs to the layout.
  const across = page.getByRole("group", { name: "X position" });
  await expect(across).toContainText(/\d/);
  await expect(field(page, "X position")).toHaveCount(0);
  const before = (await button(page).boundingBox())!;
  await layout.getByRole("radio", { name: "Free" }).click();
  await expect(field(page, "X position")).toBeEditable();
  await expect
    .poll(async () => Math.abs((await button(page).boundingBox())!.x - before.x))
    .toBeLessThan(2);

  await expect(field(page, "Padding top")).toHaveValue("md");
  await expect(field(page, "Padding left")).toHaveValue("xl");

  await enter(page, "X position", "40");
  await enter(page, "Y position", "20+5");
  await expect(button(page)).toHaveCSS("left", "40px");
  await expect(button(page)).toHaveCSS("top", "25px");

  await enter(page, "Width", "200");
  await page.getByRole("button", { name: "Set height" }).click();
  await enter(page, "Height", "50");
  await page.getByRole("button", { name: "Lock proportions" }).click();
  await enter(page, "Width", "400");
  await expect(button(page)).toHaveCSS("height", "100px");

  await enter(page, "Rotation", "30");
  await page.getByRole("button", { name: "Flip horizontally" }).click();
  await expect(button(page)).toHaveCSS("transform", /^matrix\(-0\.86/);
  await enter(page, "Rotation", "0");
  await page.getByRole("button", { name: "Flip horizontally" }).click();

  // Held on the right: the parent grows, the gap to its right edge stays.
  await page.getByRole("button", { name: "Hold left" }).click();
  const right = () => button(page).evaluate((el) => Number.parseFloat(getComputedStyle(el).right));
  await page.getByRole("button", { name: "Hold right" }).click();
  await expect(page.getByRole("button", { name: "Hold right" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Hold left" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const gap = await right();
  await button(page).evaluate((el) => {
    const parent = (el as HTMLElement).offsetParent as HTMLElement;
    parent.style.width = `${parent.clientWidth + 120}px`;
    parent.style.maxWidth = "none";
    parent.style.flex = "none";
  });
  await expect.poll(async () => Math.abs((await right()) - gap)).toBeLessThan(1);
});

test("auto layout: remove keeps everything in place, add finds the direction", async ({ page }) => {
  await start(page, "Auto");
  await button(page).click();
  await page.keyboard.press("Shift+Enter");
  const parent = button(page).locator("xpath=..");
  const id = await parent.getAttribute("data-rune-id");
  await expect(page.getByRole("complementary", { name: "Inspector" })).toContainText("Group");
  const places = () =>
    canvas(page)
      .locator(`[data-rune-id="${id}"] > *`)
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x)));
  const before = await places();
  const mode = page.getByRole("radiogroup", { name: "Auto layout" });
  await expect(mode.getByRole("radio", { name: "Horizontal" })).toBeChecked();
  await mode.getByRole("radio", { name: "Free placement" }).click();
  await expect(button(page)).toHaveCSS("position", "absolute");
  const after = await places();
  for (const [i, x] of before.entries()) expect(Math.abs(after[i]! - x)).toBeLessThanOrEqual(1);
  await undo(page);
  await expect(button(page)).not.toHaveCSS("position", "absolute");

  await mode.getByRole("radio", { name: "Vertical" }).click();
  await expect(parent).toHaveCSS("flex-direction", "column");
  await enter(page, "Gap", "33");
  await expect(parent).toHaveCSS("row-gap", "33px");
  await page
    .getByRole("group", { name: "Alignment" })
    .getByRole("button", { name: "Bottom right" })
    .click();
  await expect(parent).toHaveCSS("justify-content", END);
  await expect(parent).toHaveCSS("align-items", END);
  await page.getByRole("button", { name: "Space between" }).click();
  await expect(parent).toHaveCSS("justify-content", "space-between");
  await enter(page, "Padding top", "12");
  await expect(parent).toHaveCSS("padding-top", "12px");

  // A grid, its columns drawn and dragged.
  await mode.getByRole("radio", { name: "Grid" }).click();
  const columns = page.getByRole("group", { name: "Columns" });
  await expect(columns.getByRole("button", { name: /^Column \d/ })).toHaveCount(2);
  await columns.getByRole("button", { name: "Add column" }).click();
  await expect
    .poll(() => parent.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length))
    .toBe(3);
  const handle = (await columns
    .getByRole("button", { name: /^Resize/ })
    .first()
    .boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 14);
  await page.mouse.down();
  await page.mouse.move(handle.x + 25, handle.y + 14, { steps: 4 });
  await page.mouse.up();
  await expect(columns.getByRole("button", { name: /^Column 1: 1\.\dfr/ })).toBeVisible();
});

test("states: ready-made, edited on the canvas, compared, reset and copied", async ({ page }) => {
  await start(page, "States");
  await button(page).click();
  const states = region(page, "States");
  await states
    .getByRole("radiogroup", { name: "Ready-made states" })
    .getByRole("radio", { name: "Press" })
    .click();
  const strip = states.getByRole("radiogroup", { name: "State", exact: true });
  await strip.getByRole("radio", { name: "Pressed" }).click();
  await expect(page.getByTestId("style-target")).toHaveText("Pressed");
  // The canvas shows the state being edited.
  await expect(button(page)).toHaveCSS("transform", /^matrix\(0\.96/);
  const list = states.getByRole("list", { name: "Changed in Pressed" });
  await expect(list).toContainText("Transform");
  await list.getByRole("button", { name: "Reset transform" }).click();
  await expect(button(page)).toHaveCSS("transform", "none");
  await undo(page);
  await expect(button(page)).toHaveCSS("transform", /^matrix\(0\.96/);

  await states.getByRole("button", { name: "State actions" }).click();
  await page.getByRole("menuitem", { name: "Copy to Hover" }).click();
  await strip.getByRole("radio", { name: "Hover" }).click();
  await expect(button(page)).toHaveCSS("transform", /^matrix\(0\.96/);

  await strip.getByRole("radio", { name: "Normal" }).click();
  await expect(button(page)).toHaveCSS("transform", "none");
  await enter(page, "Transition duration", "300");
  await states.getByRole("button", { name: /^Curve/ }).click();
  const curve = page.getByRole("slider", { name: "Start of the curve" });
  await curve.focus();
  await curve.press("ArrowRight");
  await expect
    .poll(() => button(page).evaluate((el) => getComputedStyle(el).transitionTimingFunction))
    .toContain("cubic-bezier(0.22, 0, 0, 1)");
  await page.keyboard.press("Escape");
});

test("screen sizes: what differs is marked, listed and can go back", async ({ page }) => {
  await start(page, "Sizes");
  await button(page).click();
  await switchViewport(page, "Mobile 390");
  await expect(page.getByTestId("style-target")).toHaveText("Mobile");
  await enter(page, "Padding top", "3");
  await expect(page.getByRole("button", { name: "Edit mobile, has changes" })).toBeVisible();
  await page.getByRole("button", { name: /^\d+ changed on mobile/ }).click();
  const list = page.getByRole("list", { name: "Changed in Mobile" });
  await expect(list).toContainText("Padding top");
  await list.getByRole("button", { name: "Reset padding top" }).click();
  await expect(button(page)).not.toHaveCSS("padding-top", "3px");
});

test("guided asks, advanced measures, and nothing is lost between them", async ({ page }) => {
  await start(page, "Guided");
  await page.getByRole("radio", { name: "Guided" }).click();
  await button(page).click();
  const purpose = page.getByRole("radiogroup", { name: "Purpose" });
  await expect(purpose.getByRole("radio", { name: "Main action" })).toBeChecked();
  await purpose.getByRole("radio", { name: "Second choice" }).click();
  await expect(button(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(button(page)).toHaveCSS("border-top-width", "1px");
  await page.getByRole("tab", { name: "Movement" }).click();
  await page.getByRole("radio", { name: "Pointed at" }).click();
  await page
    .getByRole("radiogroup", { name: "Reaction" })
    .getByRole("radio", { name: "Lift" })
    .click();
  await page.getByRole("tab", { name: "Space" }).click();
  await page.getByRole("slider", { name: "Space inside" }).press("ArrowRight");
  await expect(field(page, "Padding top")).toHaveCount(0);
  await advancedMode(page);
  await expect(field(page, "Padding top")).toBeVisible();
  await expect(button(page)).toHaveCSS("border-top-width", "1px");
  await expect(
    region(page, "States")
      .getByRole("radiogroup", { name: "Ready-made states" })
      .getByRole("radio", { name: "Lift" }),
  ).toBeChecked();
});

test("two looks side by side, and pasting only some properties", async ({ page }) => {
  await start(page, "Looks");
  await button(page).click();
  const height = () => button(page).evaluate((el) => getComputedStyle(el).paddingTop);
  const was = await height();
  await page.getByRole("button", { name: "Element actions" }).click();
  await page.getByRole("menuitem", { name: "Compare two looks" }).click();
  await enter(page, "Padding top", "40");
  await expect.poll(height).toBe("40px");
  const looks = page.getByRole("radiogroup", { name: "Look", exact: true });
  await looks.getByRole("radio", { name: "A" }).click();
  await expect.poll(height).toBe(was);
  await looks.getByRole("radio", { name: "B" }).click();
  await expect.poll(height).toBe("40px");
  await undo(page);
  await expect(looks.getByRole("radio", { name: "A" })).toBeChecked();
  await redo(page);
  await page.getByRole("button", { name: "Keep B" }).click();
  await expect(looks).toHaveCount(0);

  await page.keyboard.press("Control+Alt+c");
  const other = canvas(page).getByRole("link", { name: "Learn more" });
  const fill = await other.evaluate((el) => getComputedStyle(el).backgroundColor);
  await other.click();
  await page.getByRole("button", { name: "Element actions" }).click();
  await page.getByRole("menuitem", { name: "Paste properties…" }).click();
  const dialog = page.getByRole("dialog", { name: "Paste properties" });
  for (const box of await dialog.getByRole("checkbox").all()) await box.uncheck();
  await dialog.getByRole("checkbox", { name: "Spacing" }).check();
  await dialog.getByRole("button", { name: "Paste", exact: true }).click();
  await expect(other).toHaveCSS("padding-top", "40px");
  await expect(other).toHaveCSS("background-color", fill);
});

test("several elements at once show Mixed and change together", async ({ page }) => {
  await start(page, "Several");
  await button(page).click();
  await enter(page, "Padding left", "50");
  await canvas(page)
    .getByRole("link", { name: "Learn more" })
    .click({ modifiers: ["Shift"] });
  await expect(page.getByText("2 elements selected")).toBeVisible();
  await expect(field(page, "Padding left")).toHaveAttribute("placeholder", "Mixed");
  await enter(page, "Padding left", "22");
  await expect(button(page)).toHaveCSS("padding-left", "22px");
  await expect(canvas(page).getByRole("link", { name: "Learn more" })).toHaveCSS(
    "padding-left",
    "22px",
  );
});

test("the panels can be resized, remember it, and layer names have room", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await start(page, "Panels");
  await button(page).click();
  const clipped = await page
    .locator(".tree-label")
    .evaluateAll(
      (els) => els.filter((e) => e.clientWidth < 84 && e.scrollWidth > e.clientWidth).length,
    );
  expect(clipped).toBe(0);
  const edge = page.getByRole("separator", { name: "Width of the inspector" });
  const width = () =>
    page
      .getByRole("complementary", { name: "Inspector" })
      .evaluate((e) => Math.round(e.getBoundingClientRect().width));
  const usual = await width();
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 3, 400);
  await page.mouse.down();
  await page.mouse.move(box.x - 77, 400, { steps: 5 });
  await page.mouse.up();
  const wide = await width();
  expect(Math.abs(wide - usual - 80)).toBeLessThan(5);
  await page.waitForTimeout(1200);
  await page.reload();
  await expect.poll(width).toBe(wide);
  await edge.dblclick();
  await expect.poll(width).toBe(usual);
});

test("a field reached with the keyboard is never behind the panel header", async ({ page }) => {
  await start(page, "Focus");
  await button(page).click();
  await advancedMode(page);
  const size = field(page, "Size");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await size.focus();
  const seen = await size.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  expect(seen).toBe(true);
});

test("the panel follows the interface language", async ({ page }) => {
  await start(page, "Language");
  await button(page).click();
  const problems = await look(page, "arrange", { widths: [1280, 1920] });
  await page.getByRole("radio", { name: "Guided" }).click();
  problems.push(...(await look(page, "guided", { widths: [1280, 1920] })));
  // The font menu shows each font's name in that font.
  expect(problems.filter((p) => !p.includes("tx-font")).join("\n")).toBe("");
});

test("a pinned shape follows its frame when the frame is really resized", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await field(page, "Name").fill("Pins");
  await page.getByRole("dialog").getByText("App and UI", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const shape = canvas(page).locator(".rv");
  const frame = (await page.locator(".canvas-frame-box iframe").first().boundingBox())!;
  await page.keyboard.press("r");
  await page.mouse.move(frame.x + frame.width * 0.5, frame.y + frame.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.8, frame.y + frame.height * 0.4, { steps: 8 });
  await page.mouse.up();
  await expect(shape).toHaveCount(1);
  await advancedMode(page);
  const css = (name: string) =>
    shape.evaluate((el, n) => Number.parseFloat(getComputedStyle(el).getPropertyValue(n)), name);
  const resize = async (by: number) => {
    await page
      .locator(".canvas-frame-box")
      .first()
      .getByRole("button", { name: /^Frame / })
      .click();
    const width = field(page, "Width");
    await width.fill(String(Number(await width.inputValue()) + by));
    await shape.click();
  };

  await page.getByRole("button", { name: /^Horizontal resizing/ }).click();
  await page.getByRole("menuitem", { name: "Right", exact: true }).click();
  const [right, wide] = [await css("right"), await css("width")];
  await resize(100);
  await expect.poll(async () => Math.abs((await css("right")) - right)).toBeLessThan(1);
  expect(Math.abs((await css("width")) - wide)).toBeLessThan(1);

  // Moved after the frame changed: the number typed is the number it gets.
  await enter(page, "X position", "30");
  await expect.poll(() => css("left")).toBeCloseTo(30, 0);

  await page.getByRole("button", { name: /^Horizontal resizing/ }).click();
  await page.getByRole("menuitem", { name: "Left and right" }).click();
  await resize(50);
  await expect.poll(async () => (await css("width")) - wide).toBeCloseTo(50, 0);
  expect(await css("left")).toBeCloseTo(30, 0);
});

/** Lines of varying width and the shape builder, by hand and by keyboard. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, redo, undo, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });
const SHOTS = "../../.tmp/vector";

const exact = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

/** A 160 × 100 rectangle, open in the shape editor. */
async function open(page: Page) {
  await createProject(page, "Lines");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("button", { name: "Rectangle shape", exact: true }).click();
  await canvas(page).locator(".rv").first().dblclick();
  const made = await editorOf(page);
  // Room beside the shape for what the tests draw there.
  const smaller = made.editor.getByRole("button", { name: "Zoom out artwork" });
  for (let i = 0; i < 4; i++) await smaller.click();
  return made;
}
async function editorOf(page: Page) {
  const editor = page.getByTestId("vector-editor");
  const surface = editor.getByRole("application");
  await expect(surface).toBeVisible();
  const layers = editor.getByRole("region", { name: "Shape layers" }).getByRole("listitem");
  const screen = (x: number, y: number) =>
    surface.evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
        return [p.x, p.y] as [number, number];
      },
      [x, y],
    );
  const drag = async (points: [number, number][], steps = 4) => {
    const [first, ...rest] = await Promise.all(points.map(([x, y]) => screen(x, y)));
    await page.mouse.move(...first!);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(...p, { steps });
    await page.mouse.up();
  };
  return { editor, surface, layers, screen, drag };
}
/** Whether each point is painted, by the browser's own hit test, in the drawing's units. */
const ink = (surface: Locator, ...points: [number, number][]) =>
  surface.evaluate((svg: SVGSVGElement, points) => {
    const shapes = [
      ...svg.querySelectorAll<SVGGeometryElement>("[data-vid] :is(path,rect,ellipse,line)"),
    ].filter((el) => el.getAttribute("stroke") !== "transparent");
    return points.map(([x, y]) => {
      const at = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
      return shapes.some((el) => {
        const p = at.matrixTransform(el.getScreenCTM()!.inverse());
        const s = getComputedStyle(el);
        return (
          (s.fill !== "none" && el.isPointInFill(p)) ||
          (s.stroke !== "none" && el.isPointInStroke(p))
        );
      });
    });
  }, points);

/** The screens this work changed, in both themes and at two widths. */
async function shots(page: Page, name: string) {
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${SHOTS}/${name}-${colorScheme}-${width}.png` });
    }
  }
  await page.setViewportSize({ width: 1600, height: 900 });
}

test("width: dragged beside the line, typed, by keyboard; kept by undo, copy and reload", async ({
  page,
}) => {
  const { editor, surface, layers, drag } = await open(page);
  await surface.press("l");
  await drag([
    [0, 150],
    [160, 150],
  ]);
  await expect(layers).toHaveCount(2);
  await exact(page, "Width value").fill("10");
  await exact(page, "Width value").press("Enter");
  await surface.press("e");
  const points = editor.getByRole("slider", { name: /^Width point \d of \d$/ });
  await expect(points).toHaveCount(2);

  // Pulled 15 away from the line in its middle: 5 becomes about 20 on each side, and swells
  // evenly from the ends, to 11.6 at an eighth of the line.
  await drag([
    [80, 147],
    [80, 132],
  ]);
  await expect(points).toHaveCount(3);
  expect(await ink(surface, [80, 133], [80, 167], [20, 139], [20, 137], [80, 125])).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  await expect(editor.getByRole("region", { name: "Width point 2 of 3" })).toBeVisible();

  await exact(page, "Left of the line").fill("5");
  await exact(page, "Left of the line").press("Enter");
  expect(await ink(surface, [80, 140], [80, 167])).toEqual([false, true]);
  await exact(page, "Place along the line").fill("25");
  await exact(page, "Place along the line").press("Enter");
  // Widest there now, and down to 13.7 on the right at 130.
  expect(await ink(surface, [40, 167], [130, 167])).toEqual([true, false]);
  await undo(page);
  expect(await ink(surface, [80, 167])).toEqual([true]);
  await redo(page);

  // Alt moves one side only; Escape drops a drag.
  const right = editor.getByRole("slider", { name: "Width point 2 of 3, right" });
  const grab = (await right.boundingBox())!;
  await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
  await page.mouse.down();
  await page.mouse.move(grab.x, grab.y + 60, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await ink(surface, [40, 172])).toEqual([false]);

  await right.focus();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  expect(await ink(surface, [40, 171], [40, 142])).toEqual([true, false]);
  await shots(page, "width");

  // Dashes combine with widths.
  await editor.getByRole("radio", { name: "Dashed" }).click();
  await editor.getByRole("radio", { name: "Flat" }).click();
  const dashes = await ink(
    surface,
    ...Array.from({ length: 60 }, (_, i) => [20 + i, 151] as [number, number]),
  );
  expect(new Set(dashes).size).toBe(2);
  await editor.getByRole("radio", { name: "Solid" }).click();

  // The point goes with Delete; the shape stays.
  await editor.getByRole("slider", { name: "Width point 2 of 3", exact: true }).focus();
  await page.keyboard.press("Delete");
  await expect(points).toHaveCount(2);
  await expect(layers).toHaveCount(2);
  await undo(page);
  await expect(points).toHaveCount(3);

  await editor.getByRole("button", { name: "Done" }).click();
  const filled = canvas(page).locator('.rv svg path[stroke="none"]');
  await expect(filled).toHaveCount(1);
  const d = await filled.getAttribute("d");
  // A copy on the page has the same line.
  await canvas(page).locator(".rv").first().click();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(filled).toHaveCount(2);
  expect(await filled.last().getAttribute("d")).toBe(d);
  await waitSaved(page);
  await page.reload();
  await expect(filled).toHaveCount(2);
  expect(await filled.first().getAttribute("d")).toBe(d);
});

test("shape builder: drag across areas unites them, Alt removes, the keyboard does both", async ({
  page,
}) => {
  const { editor, surface, layers, drag, screen } = await open(page);
  await surface.press("o");
  await drag([
    [100, 40],
    [220, 160],
  ]);
  await expect(layers).toHaveCount(2);
  await page.keyboard.press("Control+a");
  await surface.press("m");
  const areas = editor.getByRole("checkbox", { name: /^Area \d of \d/ });
  await expect(areas).toHaveCount(3);
  await page.mouse.move(...(await screen(150, 85)));
  await page.mouse.down();
  await page.mouse.move(...(await screen(190, 110)), { steps: 2 });
  await shots(page, "builder");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(layers).toHaveCount(2);

  // Rectangle and overlap become one; the rest of the circle stays.
  await drag([
    [40, 50],
    [150, 85],
  ]);
  await expect(areas).toHaveCount(2);
  await expect(layers).toHaveCount(2);
  expect(await ink(surface, [40, 50], [150, 85], [200, 120])).toEqual([true, true, true]);
  await undo(page);
  await expect(areas).toHaveCount(3);

  await page.keyboard.down("Alt");
  await page.mouse.click(...(await screen(150, 85)));
  await page.keyboard.up("Alt");
  // What is taken away leaves a gap between the two, which can be filled again.
  const gap = editor.getByRole("checkbox", { name: /^Area \d of 3, gap$/ });
  await expect(gap).toHaveCount(1);
  await expect(areas).toHaveCount(3);
  expect(await ink(surface, [40, 50], [150, 85], [200, 120])).toEqual([true, false, true]);
  await undo(page);
  await expect(gap).toHaveCount(0);
  await expect(areas).toHaveCount(3);

  // By keyboard: one area chosen with the space bar, one with the focus, then Enter.
  await areas.first().focus();
  await page.keyboard.press("Space");
  await expect(areas.first()).toBeChecked();
  await editor.getByRole("button", { name: "Choose all" }).click();
  await areas.last().focus();
  await page.keyboard.press("Enter");
  await expect(areas).toHaveCount(1);
  await expect(layers).toHaveCount(1);
  await areas.first().focus();
  await page.keyboard.press("Delete");
  await expect(layers).toHaveCount(0);
  await undo(page);
  await expect(layers).toHaveCount(1);
});

test("brushes: chosen, adjusted, coloured, expanded; kept by undo and reload", async ({ page }) => {
  const { editor, surface, layers, drag } = await open(page);
  await surface.press("l");
  await drag([
    [0, 160],
    [160, 160],
  ]);
  await expect(layers).toHaveCount(2);
  const brush = editor.getByRole("region", { name: "Brush" });
  if ((await brush.getByRole("radio", { name: "Pen" }).count()) === 0) {
    await editor.getByRole("button", { name: /^Brush/ }).click();
  }
  await brush.getByRole("radio", { name: "Pen" }).click();
  await expect(brush.getByRole("slider", { name: "Pen angle" })).toBeVisible();
  await shots(page, "brush-pen");
  await brush.getByRole("radio", { name: "Repeat" }).click();
  const painted = surface.locator('[data-vid] path[stroke="none"]');
  const first = await painted.first().getAttribute("d");

  // A motif from this drawing: the rectangle, in its own colour.
  await brush.getByRole("button", { name: "Motif" }).click();
  await shots(page, "brush-motif");
  await page.getByRole("region", { name: "In this drawing" }).getByRole("button").first().click();
  await page.keyboard.press("Escape");
  await expect(painted.first()).not.toHaveAttribute("d", first!);
  await expect(brush.getByRole("radio", { name: "Its colours" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  const repeat = await painted.first().getAttribute("d");
  await brush.getByRole("radio", { name: "Scatter" }).click();
  await shots(page, "brush-scatter");
  const scattered = await painted.first().getAttribute("d");
  await brush.getByRole("button", { name: "Shuffle" }).click();
  await expect(painted.first()).not.toHaveAttribute("d", scattered!);
  await undo(page);
  await expect(painted.first()).toHaveAttribute("d", scattered!);
  await undo(page);
  await expect(painted.first()).toHaveAttribute("d", repeat!);

  await brush.getByRole("button", { name: "Expand to shapes" }).click();
  await expect(layers).toHaveCount(3);
  await undo(page);
  await expect(layers).toHaveCount(2);
  await editor.getByRole("button", { name: "Done" }).click();
  const shown = canvas(page).locator('.rv svg path[stroke="none"]').first();
  const d = await shown.getAttribute("d");
  await waitSaved(page);
  await page.reload();
  await expect(shown).toHaveAttribute("d", d!);
});

test("blends: steps, along a line, expanded; kept by undo and reload", async ({ page }) => {
  const { editor, surface, layers, drag } = await open(page);
  await surface.press("o");
  await drag([
    [300, 20],
    [340, 60],
  ]);
  await expect(layers).toHaveCount(2);
  await surface.press("v");
  await page.keyboard.press("Control+a");
  const blend = editor.getByRole("region", { name: "Blend" });
  const make = editor.getByRole("button", { name: /^Blend (shapes|along the line)$/ });
  if ((await make.count()) === 0) await editor.getByRole("button", { name: /^Blend/ }).click();
  await make.click();
  const steps = exact(page, "Steps value");
  await steps.fill("3");
  await steps.press("Enter");
  // Two shapes and three steps; the steps can be clicked but are not layers.
  const drawn = surface.locator("[data-vid] > g > path, [data-vid] > path");
  const between = surface.locator("[data-vid] > :is(path):not([stroke=transparent])");
  await expect(between).toHaveCount(3);
  expect(await drawn.count()).toBeGreaterThan(3);
  await shots(page, "blend");
  await undo(page);
  await expect(between).not.toHaveCount(3);
  await redo(page);

  // A curve to follow is used up by the blend.
  await surface.press("l");
  await drag([
    [40, 200],
    [300, 260],
  ]);
  await surface.press("v");
  await page.keyboard.press("Control+a");
  await blend.getByRole("button", { name: "Follow the line" }).click();
  await expect(blend.getByRole("button", { name: "Straighten" })).toBeVisible();
  expect(await ink(surface, [40, 200], [300, 260], [170, 230])).toEqual([true, true, true]);
  await shots(page, "blend-line");

  await blend.getByRole("button", { name: "Expand to shapes" }).click();
  await expect(blend).toHaveCount(0);
  await undo(page);
  await expect(blend.getByRole("button", { name: "Straighten" })).toBeVisible();
  await editor.getByRole("button", { name: "Done" }).click();
  const shown = canvas(page).locator(".rv svg g > path");
  await expect(shown).toHaveCount(3);
  const d = await shown.nth(1).getAttribute("d");
  await waitSaved(page);
  await page.reload();
  await expect(shown).toHaveCount(3);
  await expect(shown.nth(1)).toHaveAttribute("d", d!);
});

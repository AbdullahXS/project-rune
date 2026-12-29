/** Every tool of the shape editor, used by hand and judged by what is painted. */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, undo } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });
const SHOTS = "../../.tmp/vector";

const amount = (page: Page, name: string) =>
  page.getByRole("textbox", { name: `${name} value`, exact: true });

/** A 160 × 100 rectangle, open in the shape editor, in the dark theme from the first paint. */
async function open(page: Page) {
  await page.emulateMedia({ colorScheme: "dark" });
  await createProject(page, "Tools");
  await page.getByRole("tab", { name: "Assets" }).click();
  await page.getByRole("button", { name: "Shape library" }).click();
  await page.getByRole("button", { name: "Rectangle shape", exact: true }).click();
  await canvas(page).locator(".rv").first().dblclick();
  const editor = page.getByTestId("vector-editor");
  const surface = editor.getByRole("application");
  const layers = editor.getByRole("region", { name: "Shape layers" }).getByRole("listitem");
  await expect(layers).toHaveCount(1);
  return { editor, surface, layers, art: artOf(page, surface) };
}

/** Works in the drawing's own units. */
function artOf(page: Page, surface: Locator) {
  const screen = (x: number, y: number) =>
    surface.evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!);
        return [p.x, p.y] as [number, number];
      },
      [x, y],
    );
  /** Whether each point is painted, by the browser's own hit test of fills and lines. */
  const ink = (...points: [number, number][]) =>
    surface.evaluate((svg: SVGSVGElement, points) => {
      const shapes = [
        ...svg.querySelectorAll<SVGGeometryElement>(
          "[data-vid] :is(path,rect,ellipse,circle,line)",
        ),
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
  const box = async () => {
    const { x, y, width, height } = await surface.evaluate((svg: SVGSVGElement) => {
      const all = [
        ...svg.querySelectorAll<SVGGeometryElement>("[data-vid] :is(path,rect,ellipse,line)"),
      ].filter((el) => el.getAttribute("stroke") !== "transparent");
      const back = svg.getScreenCTM()!.inverse();
      const xs: number[] = [];
      const ys: number[] = [];
      for (const el of all) {
        const b = el.getBBox();
        const m = back.multiply(el.getScreenCTM()!);
        for (const [px, py] of [
          [b.x, b.y],
          [b.x + b.width, b.y],
          [b.x, b.y + b.height],
          [b.x + b.width, b.y + b.height],
        ] as const) {
          const p = new DOMPoint(px, py).matrixTransform(m);
          xs.push(p.x);
          ys.push(p.y);
        }
      }
      const [x, y] = [Math.min(...xs), Math.min(...ys)];
      return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    });
    return [x, y, width, height].map((n) => Math.round(n * 10) / 10);
  };
  const drag = async (points: [number, number][]) => {
    const [first, ...rest] = await Promise.all(points.map(([x, y]) => screen(x, y)));
    await page.mouse.move(...first!);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(...p, { steps: 2 });
    await page.mouse.up();
  };
  const click = async (x: number, y: number) => page.mouse.click(...(await screen(x, y)));
  return { screen, ink, box, drag, click };
}
const paths = (surface: Locator) =>
  surface.locator('[data-vid] :is(path,rect,ellipse,line):not([stroke="transparent"])');
const near = (got: number[], want: number[], by = 1) => {
  for (const [i, n] of want.entries()) expect(Math.abs(got[i]! - n), `${got}`).toBeLessThan(by);
};

test("cut: a shape is opened, then falls into two that move apart", async ({ page }) => {
  const { editor, surface, layers, art } = await open(page);
  await surface.press("c");
  await art.click(80, 0);
  await expect(layers).toHaveCount(1);
  await expect(paths(surface).first()).not.toHaveAttribute("d", /z\s*$/i);
  await surface.press("c");
  await art.click(80, 100);
  await expect(layers).toHaveCount(2);
  await surface.press("v");
  await art.drag([
    [40, 50],
    [40, 110],
  ]);
  expect(await art.ink([40, 20], [40, 120], [120, 20], [120, 120])).toEqual([
    false,
    true,
    true,
    false,
  ]);
  await page.screenshot({ path: `${SHOTS}/tool-cut.png` });
  await undo(page);
  expect(await art.ink([40, 20], [40, 120])).toEqual([true, false]);
  await editor.getByRole("button", { name: "Done" }).click();
});

test("pencil: a hand-drawn line becomes a smooth one with few points; simplify goes back and forth", async ({
  page,
}) => {
  const { editor, surface, layers, art } = await open(page);
  const wave = (x: number) => 120 + 14 * Math.sin(x / 14);
  // A hand is never quite steady.
  const drawn = Array.from({ length: 70 }, (_, i): [number, number] => [
    10 + i * 2,
    wave(10 + i * 2) + (i % 2 ? 0.35 : -0.35),
  ]);
  await surface.press("b");
  await art.drag(drawn);
  await expect(layers).toHaveCount(2);
  const line = paths(surface).last();
  const d = (await line.getAttribute("d"))!;
  expect(d.match(/C/g)!.length).toBeLessThan(16);
  // The line stays where the hand was.
  expect(await art.ink(...drawn.slice(2, -2).filter((_, i) => i % 6 === 0))).not.toContain(false);
  await page.screenshot({ path: `${SHOTS}/tool-pencil.png` });

  await editor.locator(".ct-head").getByRole("button", { name: "Path", exact: true }).click();
  // All the way: the pointer comes in whole pixels in Firefox and Safari, and the pencil's line then
  // already has as few points as 90 % would leave.
  await amount(page, "Simplify").fill("100");
  await expect.poll(async () => (await line.getAttribute("d"))!.length).toBeLessThan(d.length);
  const [x, , width] = await art.box();
  near([x!, width!], [0, 160], 3);
  await amount(page, "Simplify").fill("0");
  await expect(line).toHaveAttribute("d", d);
});

test("slant and offset start from the shape as it was, in one step", async ({ page }) => {
  const { editor, surface, art } = await open(page);
  const start = await art.box();
  await art.click(80, 50);
  const slant = editor.getByRole("textbox", { name: "Slant across" });
  await slant.fill("45");
  await expect.poll(async () => (await art.box())[2]).toBeCloseTo(260, 0);
  await slant.fill("20");
  await expect.poll(async () => (await art.box())[2]).toBeCloseTo(160 + 36.4, 0);
  expect(await art.ink([-10, 95], [170, 5], [-10, 5])).toEqual([true, true, false]);
  await page.screenshot({ path: `${SHOTS}/tool-slant.png` });
  await undo(page);
  near(await art.box(), start);

  await art.click(80, 50);
  await editor.locator(".ct-head").getByRole("button", { name: "Path", exact: true }).click();
  await amount(page, "Offset").fill("20");
  await expect.poll(() => art.box()).toEqual([-20, -20, 200, 140]);
  await amount(page, "Offset").fill("-10");
  await expect.poll(() => art.box()).toEqual([10, 10, 140, 80]);
  await undo(page);
  near(await art.box(), start);
  // More than there is: the shape stays and the reason is given.
  await art.click(80, 50);
  await amount(page, "Offset").fill("-60");
  await expect(editor.getByRole("alert")).toBeVisible();
  near(await art.box(), start);
  await expect(paths(surface)).toHaveCount(1);
});

test("line: arrowheads, taper and outline paint the same thing", async ({ page }) => {
  const { editor, surface, layers, art } = await open(page);
  await surface.press("l");
  await art.drag([
    [20, 130],
    [140, 130],
  ]);
  await expect(layers).toHaveCount(2);
  await amount(page, "Width").fill("8");
  await editor.getByRole("button", { name: /^Line end:/ }).click();
  await page.getByRole("menuitem", { name: "Triangle" }).click();
  await expect(editor.getByRole("button", { name: "Line end: Triangle" })).toBeVisible();
  const wide = () => art.ink([30, 130], [30, 137], [120, 140], [146, 130], [153, 130]);
  // The head is wider than the line and its tip reaches just past the end.
  await expect.poll(wide).toEqual([true, false, true, true, false]);
  await page.screenshot({ path: `${SHOTS}/tool-arrow.png` });
  await editor.getByRole("button", { name: "Swap ends" }).click();
  expect(await art.ink([40, 140], [120, 140])).toEqual([true, false]);
  await undo(page);

  await editor.getByRole("button", { name: /^Line end:/ }).click();
  await page.getByRole("menuitem", { name: "No end" }).click();
  await editor
    .getByRole("radiogroup", { name: "Widths" })
    .getByRole("radio", { name: "Thin start" })
    .click();
  // Pointed at the start, full at the end.
  await expect.poll(() => art.ink([24, 133], [80, 130], [136, 133])).toEqual([false, true, true]);
  await page.screenshot({ path: `${SHOTS}/tool-taper.png` });

  const before = await art.box();
  await editor.locator(".ct-head").getByRole("button", { name: "Path", exact: true }).click();
  await editor.getByRole("button", { name: "Outline line" }).click();
  await expect(editor.getByRole("button", { name: /^Line colour, None/ })).toBeVisible();
  near(await art.box(), before, 1);
  expect(await art.ink([24, 133], [80, 130], [136, 133])).toEqual([false, true, true]);
  await editor.getByRole("radio", { name: "Edit points (A)" }).click();
  expect(await editor.getByRole("button", { name: /^Point \d+ of / }).count()).toBeGreaterThan(3);
});

test("divide: overlapping shapes fall into pieces of their own", async ({ page }) => {
  const { editor, surface, layers, art } = await open(page);
  await surface.press("o");
  await art.drag([
    [110, 40],
    [210, 140],
  ]);
  await expect(layers).toHaveCount(2);
  await surface.press("ControlOrMeta+a");
  await editor.getByRole("button", { name: "Divide" }).click();
  await expect(layers).toHaveCount(3);
  await surface.press("Escape");
  // The shared piece can be taken away and leaves a hole.
  await art.click(140, 80);
  await surface.press("Delete");
  await expect(layers).toHaveCount(2);
  expect(await art.ink([140, 80], [40, 50], [190, 100])).toEqual([false, true, true]);
  await page.screenshot({ path: `${SHOTS}/tool-divide.png` });
});

test("grid repeat follows its original and can be taken apart", async ({ page }) => {
  const { editor, surface, layers, art } = await open(page);
  await art.click(80, 50);
  await editor.getByRole("button", { name: "Repeat", exact: true }).click();
  await editor.getByRole("radio", { name: "In a grid" }).click();
  await amount(page, "Columns").fill("3");
  await amount(page, "Rows").fill("2");
  await editor.getByRole("textbox", { name: "Gap across" }).fill("20");
  await editor.getByRole("textbox", { name: "Gap down" }).fill("10");
  await expect(paths(surface)).toHaveCount(6);
  near(await art.box(), [0, 0, 520, 210]);
  expect(await art.ink([170, 50], [190, 50], [440, 160], [80, 105])).toEqual([
    false,
    true,
    true,
    false,
  ]);
  await amount(page, "Size of the last").fill("50");
  await expect.poll(async () => (await art.box())[2]).toBeLessThan(510);
  await editor.getByRole("button", { name: "Fit artwork" }).click();
  await page.screenshot({ path: `${SHOTS}/tool-grid.png` });
  await editor.locator(".ct-head").getByRole("button", { name: "Path", exact: true }).click();
  await editor.getByRole("button", { name: "Separate copies" }).click();
  await expect(paths(surface)).toHaveCount(6);
  expect(await layers.count()).toBeGreaterThanOrEqual(6);
});

test("several elements become one seamless pattern", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await createProject(page, "Pattern");
  await page.getByRole("tab", { name: "Assets" }).click();
  for (const name of ["Star shape", "Heart shape"]) {
    await page.getByRole("button", { name: "Shape library" }).click();
    await expect(page.getByRole("button", { name })).toBeVisible();
    await page.waitForTimeout(300);
    if (name === "Star shape") await page.screenshot({ path: `${SHOTS}/library-dark.png` });
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const art = canvas(page).locator(".rv");
  await expect(art).toHaveCount(2);
  // Both land in the same place: the heart, on top and selected, is drawn aside.
  const box = (await art.last().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box.width * 2, y + box.height, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  // The bar over the heart covers the upper part of the other shape.
  const boxes = await Promise.all((await art.all()).map((el) => el.boundingBox()));
  const upper = boxes.sort((a, b) => a!.y - b!.y)[0]!;
  await page.keyboard.down("Shift");
  await page.mouse.click(upper.x + upper.width * 0.32, upper.y + upper.height * 0.82);
  await page.keyboard.up("Shift");
  await expect(page.getByText("2 elements selected")).toBeVisible();
  await page.getByRole("button", { name: "Make pattern" }).click();
  const preview = page.getByTestId("pattern-preview");
  await expect(preview).toBeVisible();
  await amount(page, "Size").fill("120");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/pattern-several.png` });
  await page.getByRole("button", { name: /^Fill / }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const url = await canvas(page)
    .locator("section")
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundImage.slice(5, -2));
  // The tile holds both, carries nothing of the page behind them, and joins without a seam.
  const found = await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [w, h] = [image.naturalWidth, image.naturalHeight];
    const c = document.createElement("canvas");
    [c.width, c.height] = [w, h];
    const g = c.getContext("2d")!;
    g.drawImage(image, 0, 0);
    const p = g.getImageData(0, 0, w, h).data;
    let clear = 0;
    let solid = 0;
    for (let i = 3; i < p.length; i += 4) p[i] === 0 ? clear++ : p[i] === 255 ? solid++ : 0;
    const jump = (a: number, b: number) => Math.abs(p[a * 4 + 3]! - p[b * 4 + 3]!) > 160;
    let inside = 0;
    let seam = 0;
    for (let y = 0; y < h; y++) {
      if (jump(y * w + w - 1, y * w)) seam++;
      if (jump(y * w + (w >> 1), y * w + (w >> 1) + 1)) inside++;
    }
    return { w, h, clear: clear / (w * h), solid: solid / (w * h), seam: seam / h, inside };
  }, url);
  expect(found.clear).toBeGreaterThan(0.3);
  expect(found.solid).toBeGreaterThan(0.05);
  expect(found.seam).toBeLessThan(0.06);
});

test("dark: points editor", async ({ page }) => {
  const { editor, surface } = await open(page);
  await surface.press("a");
  await expect(editor.getByRole("button", { name: /^Point \d of / })).toHaveCount(4);
  // Every slider shows its whole track.
  const tracks = editor.locator(".amount-track:not(.amount-scale)");
  for (const track of await tracks.all()) {
    const line = await track.evaluate((el) => {
      const s = getComputedStyle(el, "::before");
      return [s.display, s.height, s.backgroundColor] as const;
    });
    expect(line[0]).toBe("block");
    expect(line[1]).toBe("4px");
    expect(line[2]).not.toMatch(/, 0\)$/);
  }
  expect(await tracks.count()).toBeGreaterThan(1);
  await page.screenshot({ path: `${SHOTS}/points-dark.png` });
});

import { expect, test } from "./fixtures.ts";
import { canvas, redo, undo } from "./helpers.ts";

test("artboard: draw, move with snapping, nudge, cancel, duplicate and undo", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Size" })).toHaveValue("social");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  const frame = canvas(page);
  const board = frame.locator("section");
  await expect(board).toHaveCSS("width", "1080px");
  const shapes = frame.locator(".rv");
  // A new project opens with its frame centred inside the visible canvas, also after resizes.
  const fitted = async () => {
    const view = (await page.locator(".canvas-scroll").boundingBox())!;
    const box = (await page.locator('iframe[title="Page preview"]').boundingBox())!;
    return (
      box.x >= view.x - 1 &&
      box.y >= view.y - 1 &&
      box.x + box.width <= view.x + view.width + 1 &&
      box.y + box.height <= view.y + view.height + 1 &&
      Math.abs(box.x + box.width / 2 - view.x - view.width / 2) < 4
    );
  };
  await expect.poll(fitted).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(fitted).toBe(true);
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect.poll(fitted).toBe(true);
  await page.reload();
  await expect.poll(fitted).toBe(true);
  const b = (await board.boundingBox())!;
  const s = b.width / 1080;
  const at = (x: number, y: number) => [b.x + x * s, b.y + y * s] as const;
  const drag = async (from: readonly [number, number], to: readonly [number, number]) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
  };
  const px = (property: "left" | "top" | "width") => () =>
    shapes.first().evaluate((el, p) => Number.parseFloat(getComputedStyle(el)[p]), property);

  await page.keyboard.press("r");
  await drag(at(100, 100), at(400, 300));
  await expect(shapes).toHaveCount(1);
  await expect.poll(px("width")).toBeGreaterThan(290);
  await expect.poll(px("width")).toBeLessThan(310);
  const startLeft = await px("left")();

  // Release near the middle of the artboard: the centre snaps onto it.
  const width = await px("width")();
  await drag(at(250, 200), at(250 + (540 - width / 2 - startLeft) + 3, 500));
  await expect.poll(px("left")).toBeCloseTo(540 - width / 2, 0);
  await undo(page);
  await expect.poll(px("left")).toBe(startLeft);
  await redo(page);
  await expect.poll(px("left")).toBeCloseTo(540 - width / 2, 0);

  await shapes.first().click();
  await page.keyboard.press("Shift+ArrowDown");
  const top = await px("top")();
  await page.keyboard.press("ArrowDown");
  await expect.poll(px("top")).toBe(top + 1);

  // Escape abandons a drag without an undo entry.
  const before = await px("left")();
  const box = (await shapes.first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 10, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(px("left")).toBe(before);

  await page.keyboard.press("ControlOrMeta+d");
  await expect(shapes).toHaveCount(2);
  await page.keyboard.press("o");
  await page.keyboard.press("Enter");
  await expect(shapes).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath("artboard.png") });
  await undo(page);
  await undo(page);
  await expect(shapes).toHaveCount(1);
});

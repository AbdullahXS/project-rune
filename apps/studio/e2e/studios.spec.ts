import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, redo, undo, waitSaved } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  // Without the system's save dialog, files arrive as downloads.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

/** On a website these panels are behind "More panels". */
const openPanel = async (page: Page, name: string) => {
  await page.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  const panel = page.getByRole("dialog", { name });
  await expect(panel).toBeVisible();
  return panel;
};
const pasteText = (page: Page, text: string) =>
  page.evaluate((plain) => {
    const data = new DataTransfer();
    data.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(event);
  }, text);

test("chart: paste a table, place, change the data; undo, reload, copy and SVG", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await createProject(page, "Charts");
  const panel = await openPanel(page, "Chart");
  await panel.getByRole("textbox", { name: "Name of the rows" }).focus();
  await pasteText(
    page,
    "Year\tTea\tCoffee\n2020\t4\t9\n2021\t7\t8\n2022\t9\t6\n2023\t12\t5\n2024\t15\t3",
  );
  await expect(panel.getByRole("textbox", { name: "Coffee, 2021" })).toHaveValue("8");
  await panel.getByRole("button", { name: /^Fit to the data: Line/ }).click();
  await expect(panel.getByRole("button", { name: "Lines", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await panel.getByRole("button", { name: "Place", exact: true }).click();
  await expect(panel).toBeHidden();

  const art = canvas(page).locator(".rv svg");
  await expect(art).toHaveCount(1);
  const image = canvas(page).getByRole("img", { name: /Tea/ });
  await expect(image).toHaveCount(1);
  await undo(page);
  await expect(art).toHaveCount(0);
  await redo(page);
  await expect(art).toHaveCount(1);
  await waitSaved(page);
  await page.reload();
  await expect(art).toHaveCount(1);
  const before = await art.innerHTML();

  // Opened again, it has its table; a new number moves the shapes.
  await art.click({ force: true });
  await page.getByRole("button", { name: "Edit data" }).click();
  const again = page.getByRole("dialog", { name: "Chart" });
  await again.getByRole("textbox", { name: "Tea, 2024" }).fill("40");
  await again.getByRole("button", { name: "Update", exact: true }).click();
  await expect(again).toBeHidden();
  await expect.poll(() => art.innerHTML()).not.toBe(before);
  await undo(page);
  await expect.poll(() => art.innerHTML()).toBe(before);

  await art.click({ force: true });
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(art).toHaveCount(2);
});

test("packaging: a page at true size, artwork on a face, new sizes, folded in 3D", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await createProject(page, "Boxes");
  const panel = await openPanel(page, "Packaging");
  await expect(panel.locator(".pk-space canvas[data-drawn]")).toBeVisible({ timeout: 40_000 });

  // A press sheet with several copies can be saved for the cutter.
  await panel.getByRole("radio", { name: "On a sheet" }).click();
  await expect(panel.getByRole("status")).toHaveText(/^\d+ on a sheet/);
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Save sheet as SVG" }).click();
  const sheet = (await readFile((await (await download).path())!)).toString();
  expect(sheet).toContain('width="1000mm"');
  expect(sheet).toContain('data-spot="CutContour"');

  await panel.getByRole("button", { name: "New page", exact: true }).click();
  await expect(panel).toBeHidden();
  const lines = canvas(page).locator(".rv svg");
  await expect(lines).toHaveCount(1);
  for (const spot of ["CutContour", "Crease", "Glue", "Bleed"]) {
    await expect(lines.locator(`[data-spot="${spot}"]`)).toHaveCount(1);
  }
  const width = await lines.evaluate((el) => el.getBoundingClientRect().width);

  await waitSaved(page);
  await page.reload();
  // A project opens on its first page.
  await page.getByRole("button", { name: /^Tuck end/ }).click();
  await expect(lines).toHaveCount(1);

  await page.getByRole("radio", { name: "Advanced" }).click();
  await page.getByRole("tab", { name: "Layers" }).click();
  await page.getByRole("row", { name: "Dieline", exact: true }).click();
  await page.getByRole("button", { name: "Edit box" }).click();
  const again = page.getByRole("dialog", { name: "Packaging" });
  const length = again.getByRole("textbox", { name: "Length" });
  await length.fill(String(Number(await length.inputValue()) + 40));
  await again.getByRole("button", { name: "Update", exact: true }).click();
  await expect(again).toBeHidden();
  const now = () => lines.evaluate((el) => el.getBoundingClientRect().width);
  await expect.poll(now).toBeGreaterThan(width + 200);
  await undo(page);
  await expect.poll(now).toBeCloseTo(width, 0);

  await page.getByRole("button", { name: "Edit box" }).click();
  await again.getByRole("button", { name: "Make a 3D composition" }).click();
  await expect(again).toBeHidden({ timeout: 40_000 });
  // The film workspace is loaded the first time it is needed.
  await expect(page.getByRole("button", { name: /Play/ }).first()).toBeVisible({ timeout: 30_000 });
});

/** A strip of four 16 px cells, each with a differently placed square. */
const strip = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 16;
    const x = c.getContext("2d")!;
    for (let i = 0; i < 4; i++) {
      x.fillStyle = ["#d33", "#3a3", "#33d", "#da3"][i]!;
      x.fillRect(i * 16 + 2 + i, 3 + i, 8, 8);
    }
    return c.toDataURL("image/png").split(",")[1]!;
  });

test("sprites: cut a sheet, save it with JSON, read both back, animate", async ({ page }) => {
  test.setTimeout(150_000);
  await createProject(page, "Game");
  const png = Buffer.from(await strip(page), "base64");
  const panel = await openPanel(page, "Sprites");
  const input = panel.locator('input[type="file"]');
  await input.setInputFiles({ name: "walk.png", mimeType: "image/png", buffer: png });
  await expect(panel.getByRole("textbox", { name: "Width" })).toHaveValue("16");
  await expect(panel.getByRole("status")).toHaveText("4 frames");
  await panel.getByRole("button", { name: "Cut", exact: true }).click();
  const items = panel.getByRole("list", { name: "Frames" }).getByRole("listitem");
  await expect(items).toHaveCount(4);
  await panel.getByRole("textbox", { name: "Time" }).fill("250");
  await expect(items.first()).toContainText("250 ms");

  const save = async (name: string) => {
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name }).click();
    return readFile((await (await download).path())!);
  };
  const [sheet, json] = [await save("Save PNG"), await save("Save JSON")];
  const read = JSON.parse(json.toString());
  expect(Object.keys(read.frames)).toHaveLength(4);
  expect(read.meta.size).toEqual({ w: sheet.readUInt32BE(16), h: sheet.readUInt32BE(20) });
  expect(read.meta.frameTags).toEqual([{ name: "walk", from: 0, to: 3, direction: "forward" }]);

  await panel.getByRole("button", { name: "Keep in Assets" }).click();
  await expect(panel).toBeHidden();
  await openPanel(page, "Sprites");
  await input.setInputFiles([
    { name: "walk.png", mimeType: "image/png", buffer: sheet },
    { name: "walk.json", mimeType: "application/json", buffer: json },
  ]);
  await expect(items).toHaveCount(4);
  await expect(items.first()).toContainText("250 ms");
  await panel.getByRole("button", { name: "Place", exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(canvas(page).getByRole("img", { name: "Sprite sheet with 4 frames" })).toBeVisible();
  await waitSaved(page);
  await page.reload();
  await canvas(page).getByRole("img", { name: "Sprite sheet with 4 frames" }).click();
  await page.getByRole("button", { name: "Edit sprites" }).click();
  await expect(items).toHaveCount(4);
  await panel.getByRole("button", { name: "Make an animation" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByText("walk 4").first()).toBeVisible();
});

test("sprites: frames are drawn pixel by pixel, by hand and by key", async ({ page }) => {
  await createProject(page, "Pixels");
  const panel = await openPanel(page, "Sprites");
  await panel.getByRole("textbox", { name: "Width" }).fill("16");
  await panel.getByRole("textbox", { name: "Height" }).fill("16");
  await panel.getByRole("button", { name: "New frame" }).click();
  const sheet = panel.getByRole("application", { name: /^Frame/ });
  const at = async (x: number, y: number) => {
    const box = (await sheet.boundingBox())!;
    return [box.x + ((x + 0.5) * box.width) / 16, box.y + ((y + 0.5) * box.height) / 16] as const;
  };
  const pixel = (x: number, y: number) =>
    sheet
      .locator("canvas")
      .evaluate(
        (el: HTMLCanvasElement, [x, y]) => [
          ...el.getContext("2d")!.getImageData(x!, y!, 1, 1).data,
        ],
        [x, y],
      );
  // The radio button itself is hidden: the swatch is what a person presses.
  const colour = async (hex: string) => {
    await panel.getByTitle(hex, { exact: true }).click();
    await expect(panel.getByRole("radio", { name: hex })).toBeChecked();
  };
  await colour("#b0383f");
  // Three sides of a box, and the fourth with the keys.
  for (const [from, to] of [
    [
      [3, 3],
      [12, 3],
    ],
    [
      [12, 3],
      [12, 12],
    ],
    [
      [12, 12],
      [3, 12],
    ],
  ] as const) {
    await page.mouse.move(...(await at(from[0], from[1])));
    await page.mouse.down();
    await page.mouse.move(...(await at(to[0], to[1])), { steps: 3 });
    await page.mouse.up();
  }
  expect(await pixel(7, 3)).toEqual([176, 56, 63, 255]);
  await page.mouse.click(...(await at(3, 4)));
  await sheet.focus();
  for (let y = 5; y < 12; y++) {
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
  }
  expect(await pixel(3, 11)).toEqual([176, 56, 63, 255]);
  await page.keyboard.press("g");
  await colour("#f4b844");
  await page.mouse.click(...(await at(8, 8)));
  expect(await pixel(8, 8)).toEqual([244, 184, 68, 255]);
  expect(await pixel(1, 1)).toEqual([0, 0, 0, 0]);
  await panel.getByRole("button", { name: "Undo drawing" }).click();
  expect(await pixel(8, 8)).toEqual([0, 0, 0, 0]);
  await page.keyboard.press("Control+y");
  expect(await pixel(8, 8)).toEqual([244, 184, 68, 255]);

  await panel.getByRole("button", { name: "Duplicate frame" }).click();
  const items = panel.getByRole("list", { name: "Frames" }).getByRole("listitem");
  await expect(items).toHaveCount(2);
  await panel.getByRole("radio", { name: "Eraser" }).click();
  await page.mouse.click(...(await at(8, 8)));
  expect(await pixel(8, 8)).toEqual([0, 0, 0, 0]);
  await page.screenshot({ path: "test-results/import/pixels.png" });
  await items.first().getByRole("button").click();
  await expect.poll(() => pixel(8, 8)).toEqual([244, 184, 68, 255]);
  await panel.getByRole("button", { name: "Keep in Assets" }).click();
  await expect(panel).toBeHidden();
});

test("sprites: a file that is not a picture is refused in words", async ({ page }) => {
  await createProject(page, "Refuse");
  const panel = await openPanel(page, "Sprites");
  const input = panel.locator('input[type="file"]');
  const file = { name: "x.png", mimeType: "image/png", buffer: Buffer.from("no picture at all") };
  await input.setInputFiles(file);
  await expect(panel.getByText("Choose PNG, WebP or GIF pictures.")).toBeVisible();
});

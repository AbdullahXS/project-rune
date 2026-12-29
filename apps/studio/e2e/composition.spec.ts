import type { Page } from "@playwright/test";
import { expect, needs, test } from "./fixtures.ts";
import { createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

const panel = (page: Page) => page.getByRole("region", { name: "Compositions" });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });

async function addLayer(page: Page, item: string) {
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function setTime(page: Page, timecode: string) {
  const field = page.getByRole("textbox", { name: "Current time" });
  await field.fill(timecode);
  await field.press("Enter");
}

async function setNumber(page: Page, label: string, value: string) {
  const field = inspector(page).getByRole("textbox", { name: label, exact: true });
  await field.focus();
  await field.fill(value);
  await field.blur();
}

/** Share of the picture that is clearly not black, from what is really on screen. */
async function lit(page: Page) {
  const png = await page.locator(".comp-paper canvas").screenshot();
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" }),
    );
    const copy = new OffscreenCanvas(160, 90);
    const g = copy.getContext("2d");
    if (!g) return 0;
    g.drawImage(bitmap, 0, 0, 160, 90);
    const { data } = g.getImageData(0, 0, 160, 90);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i] as number) > 150) n++;
    return n / (160 * 90);
  }, png.toString("base64"));
}

// A software-rendered browser encodes slowly.
test.describe.configure({ timeout: 180_000 });

test("create, animate, undo, play, export and reopen a composition", async ({ page }) => {
  // The save picker cannot be driven; without it the file is downloaded.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await createProject(page, "Motion");
  await panel(page).getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("2");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("stage")).toBeVisible();

  await addLayer(page, "Rectangle");
  await expect(
    page.locator('[data-testid="bar-Shape"], [data-testid="bar-Rectangle"]'),
  ).toBeVisible();
  await expect.poll(() => lit(page), { timeout: 30_000 }).toBeGreaterThan(0.02);
  await expect(page.getByTestId("handle-anchor")).toBeVisible();

  // Two position keys: the stopwatch at the start, a typed value one second later.
  await inspector(page).getByRole("button", { name: "Animate Position" }).click();
  await setTime(page, "00:01:00");
  await setNumber(page, "Position X", "1500");
  await page.keyboard.press("u");
  const keys = timeline(page).getByRole("button", { name: /Rectangle Position keyframe/ });
  await expect(keys).toHaveCount(2);

  await keys.first().click();
  await page.keyboard.press("F9");
  await expect(keys.first()).toHaveAttribute("data-shape", "ease");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(keys.first()).toHaveAttribute("data-shape", "linear");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(keys).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(keys).toHaveCount(2);

  // A drag on the stage is one step, and Escape gives a drag up.
  const stage = (await page.getByTestId("stage").boundingBox()) as { x: number; y: number };
  const anchor = (await page.getByTestId("handle-anchor").boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  expect(anchor.x).toBeGreaterThan(stage.x);
  const centre = [anchor.x + anchor.width / 2, anchor.y + anchor.height / 2] as const;
  const x = inspector(page).getByRole("textbox", { name: "Position X", exact: true });
  await page.mouse.move(centre[0] - 40, centre[1] - 30);
  await page.mouse.down();
  await page.mouse.move(centre[0] - 100, centre[1] - 30, { steps: 5 });
  await expect(x).not.toHaveValue("1500");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(x).toHaveValue("1500");
  await page.mouse.move(centre[0] - 40, centre[1] - 30);
  await page.mouse.down();
  await page.mouse.move(centre[0] - 100, centre[1] - 30, { steps: 5 });
  await page.waitForTimeout(1000);
  await page.mouse.move(centre[0] - 140, centre[1] - 30, { steps: 5 });
  await page.mouse.up();
  await expect(x).not.toHaveValue("1500");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(x).toHaveValue("1500");

  // Playing moves the clock and stops again.
  await setTime(page, "0");
  const time = page.getByRole("textbox", { name: "Current time" });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => time.inputValue()).not.toBe("00:00:00");
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  await page.getByRole("button", { name: "Curve editor" }).click();
  await expect(page.getByTestId("curve-editor")).toBeVisible();
  await expect(page.getByTestId("curve-key-0-0")).toBeVisible();

  await needs(page, "video writing");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await expect(dialog.getByRole("combobox", { name: "Format" })).toBeEnabled({ timeout: 30_000 });
  await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.5");
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await dialog.getByRole("button", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  const stream = await file.createReadStream();
  let bytes = 0;
  for await (const chunk of stream) bytes += (chunk as Buffer).length;
  expect(bytes).toBeGreaterThan(2000);
  await expect(dialog).toHaveCount(0);

  await waitSaved(page);
  await page.reload();
  await panel(page).getByRole("button", { name: "Composition", exact: true }).click();
  await expect(page.getByTestId("bar-Rectangle")).toBeVisible();
  await page.getByRole("button", { name: "Rectangle properties" }).click();
  await expect(
    timeline(page).getByRole("button", { name: /Rectangle Position keyframe/ }),
  ).toHaveCount(2);
});

test("page as layers, bar drag and trim, still and sequence export", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await createProject(page, "Motion");
  await insertSection(page, PATTERNS.hero);
  await panel(page).getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("1");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();

  await addLayer(page, "Page as layers…");
  await page.getByRole("dialog").getByRole("button", { name: "Home" }).click();
  await expect(page.locator(".tl-name").first()).toBeVisible();

  // Drag a bar a third to the right, undo, then trim its end.
  await addLayer(page, "Ellipse");
  const bar = page.getByTestId("bar-Ellipse");
  const box = (await bar.boundingBox()) as { x: number; y: number; width: number; height: number };
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + box.width / 3, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await bar.boundingBox())?.x ?? 0).toBeGreaterThan(box.x + 100);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await bar.boundingBox())?.x ?? 0).toBeLessThan(box.x + 2);
  await page.mouse.move(box.x + box.width - 3, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await bar.boundingBox())?.width ?? 0)
    .toBeLessThan(box.width - 100);

  for (const [kind, name] of [
    ["Still frame", /\.png$/],
    ["Picture sequence", /\.zip$/],
  ] as const) {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Export" });
    await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: kind });
    await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.5");
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toMatch(name);
  }
});

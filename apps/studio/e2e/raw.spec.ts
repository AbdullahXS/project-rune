import type { Page } from "@playwright/test";
import { makeDng, text } from "../../../packages/raw/tests/make.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 120_000 });
test.beforeEach(async ({ page }) => {
  // Without the system's save dialog, files arrive as downloads.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

const SHOTS = process.env.RUNE_SHOTS;
/** A coloured scene of 600 × 400 as a sensor would see it. */
function dng(): Buffer {
  const [width, height] = [600, 400];
  const samples = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sky = y < height * 0.55;
      const sun = Math.hypot(x - 430, y - 90) < 45;
      const colour = sun ? [1.5, 1.2, 0.6] : sky ? [0.12, 0.25, 0.55] : [0.1, 0.2, 0.05];
      const shade = 1 + 0.4 * Math.sin(x / 40) * Math.sin(y / 30);
      const c = (x & 1) + (y & 1);
      const v = (colour[c] as number) * (sun ? 1 : shade) * [0.5, 1, 0.6][c]!;
      samples[y * width + x] = Math.min(65535, Math.round(v * 60000));
    }
  }
  return Buffer.from(
    makeDng({ width, height, samples, more: [{ tag: 306, type: 2, values: text("2026") }] }),
  );
}
const amount = (page: Page, name: string) => page.getByRole("textbox", { name: `${name} value` });
const room = (page: Page) => page.getByRole("dialog").filter({ hasText: "White balance" });

/** The photo in the list of assets; the toolbar has an Insert of its own. */
const insert = (page: Page) => page.getByRole("button", { name: "Insert scene", exact: true });
async function upload(page: Page, name: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({ name, mimeType: "", buffer: dng() });
  await expect(insert(page)).toBeVisible({ timeout: 60_000 });
}
async function develop(page: Page, nth = 0) {
  await page
    .getByRole("button", { name: /^Asset actions for/ })
    .nth(nth)
    .click();
  await page.getByRole("menuitem", { name: "Develop" }).click();
  await expect(room(page).locator(".rw-whole")).toBeVisible({ timeout: 60_000 });
}
const src = (page: Page) => canvas(page).locator("img").first().getAttribute("src");

test("a RAW photo is imported, developed, undone and still there after a reload", async ({
  page,
}) => {
  await createProject(page, "Raw");
  await page.getByRole("tab", { name: "Assets" }).click();
  await upload(page, "scene.dng");
  await insert(page).click();
  await expect(canvas(page).locator("img").first()).toBeVisible();
  const first = await src(page);

  await develop(page);
  await amount(page, "Exposure").fill("1.5");
  await amount(page, "Exposure").press("Enter");
  if (SHOTS) {
    for (const width of [1440, 1024]) {
      for (const scheme of ["dark", "light"]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((s) => document.documentElement.setAttribute("data-theme", s), scheme);
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${SHOTS}/room-${scheme}-${width}.png` });
      }
    }
  }
  await room(page).getByRole("button", { name: "Undo" }).click();
  await expect(amount(page, "Exposure")).toHaveValue("0");
  await room(page).getByRole("button", { name: "Redo" }).click();
  await expect(amount(page, "Exposure")).toHaveValue("1.5");
  await room(page).getByRole("button", { name: "Proof for print" }).click();
  await expect(room(page).getByText("Uncoated")).toBeVisible();
  await room(page).getByRole("button", { name: "Full size" }).click();
  await expect(room(page).locator(".rw-stage canvas")).toHaveCount(2, { timeout: 30_000 });
  await room(page).getByRole("button", { name: "Done" }).click();
  await expect(room(page)).toBeHidden({ timeout: 60_000 });
  await expect.poll(() => src(page)).not.toBe(first);
  await page.keyboard.press("Control+z");
  await expect.poll(() => src(page)).toBe(first);
  await page.keyboard.press("Control+y");
  await expect.poll(() => src(page)).not.toBe(first);

  await waitSaved(page);
  await page.reload();
  await page.getByRole("tab", { name: "Assets" }).click();
  await develop(page);
  await expect(amount(page, "Exposure")).toHaveValue("1.5");
});

test("saves files, keeps Display P3 and writes 16 bits", async ({ page }) => {
  await createProject(page, "Raw files");
  await page.getByRole("tab", { name: "Assets" }).click();
  await upload(page, "scene.dng");
  await develop(page);
  const save = async (format: string, space: string) => {
    await room(page).getByRole("button", { name: "Save as a file" }).click();
    const dialog = page.getByRole("dialog", { name: "Save photo as a file" });
    await dialog.getByText(format, { exact: true }).click();
    await dialog.getByText(space, { exact: true }).click();
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    const stream = await (await download).createReadStream();
    const parts: Buffer[] = [];
    for await (const part of stream) parts.push(part as Buffer);
    await expect(dialog).toBeHidden();
    return Buffer.concat(parts);
  };
  const jpeg = await save("JPEG", "Display P3");
  expect(jpeg.includes("ICC_PROFILE")).toBe(true);
  expect(jpeg.includes(Buffer.from("Display P3", "utf16le").swap16())).toBe(true);
  const tiff = await save("TIFF", "Display P3");
  expect(tiff.subarray(0, 4).toString("latin1")).toBe("II*\0");
  expect(tiff.length).toBeGreaterThan(600 * 400 * 6);
});

test("a damaged RAW file says so", async ({ page }) => {
  await createProject(page, "Damaged");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({ name: "bad.dng", mimeType: "", buffer: dng().subarray(0, 900) });
  await expect(page.getByText(/^bad\.dng: /)).toBeVisible({ timeout: 30_000 });
});

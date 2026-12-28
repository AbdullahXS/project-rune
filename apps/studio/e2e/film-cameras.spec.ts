import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, test } from "./fixtures.ts";

/** Stabilising shaking footage, and two cameras lined up by their sound and cut together. */

test.use({
  launchOptions: {
    args: [
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-audio-output",
    ],
  },
});

/**
 * Recordings made once with a page's own recorder, 640 × 360: a textured picture that shakes by up
 * to 8 pixels, with bursts of sound from the same event. "Close" enters it 1.5 seconds later.
 * Kept as files, because a busy computer records nothing now and then.
 */
const recording = (name: "Shaky" | "Wide" | "Close") => ({
  name: `${name}.webm`,
  mimeType: "video/webm",
  buffer: readFileSync(fileURLToPath(new URL(`files/${name.toLowerCase()}.webm`, import.meta.url))),
});

async function addFootage(page: Page, file: ReturnType<typeof recording>) {
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Footage…" }).click();
  await page.getByLabel("Footage file").setInputFiles(file);
}

const again = (page: Page) =>
  page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();

test("shaking footage is stabilised, stays so and can be undone", async ({ page }, info) => {
  test.setTimeout(240_000);
  await openFilm(page, (comp, ids) => threeClips(comp, ids).slice(0, 1));
  await addFootage(page, recording("Shaky"));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Stabilise", exact: true }).last().click();
  const zoom = inspector.getByRole("status", { name: "Zoom used" });
  await expect(zoom).toBeVisible({ timeout: 90_000 });
  // Something has to be enlarged to hide the edges, and no more than allowed.
  const used = Number((await zoom.textContent())?.replace("%", ""));
  expect(used).toBeGreaterThan(101);
  expect(used).toBeLessThanOrEqual(116);
  await page.screenshot({ path: info.outputPath("stabilised.png") });
  await page.reload();
  await again(page);
  await page.getByTestId("bar-Shaky").click();
  await expect(zoom).toBeVisible();
  const strength = inspector.getByRole("textbox", { name: "Strength" });
  await strength.fill("0");
  await strength.press("Enter");
  await expect(zoom).toHaveText("100%");
  await page.keyboard.press("Control+z");
  await inspector.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(zoom).toHaveCount(0);
});

/** The composition as the stage shows it, without anything drawn over it. */
const preview = (page: Page) =>
  page.getByRole("img", { name: "Film preview" }).screenshot({
    style: ".comp-overlay, .comp-paper > :not(canvas) { display: none !important }",
  });

async function exported(page: Page): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption("picture");
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export" }).click();
  const bytes = await readFile(await (await download).path());
  await dialog.getByRole("button", { name: "Close" }).last().click();
  await expect(dialog).toHaveCount(0);
  return bytes;
}

/**
 * Mean difference of two pictures, 0 to 255, where the footage is: 640 × 360 in the middle of
 * 1920 × 1080. The flat rest would hide what differs.
 */
const difference = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async (files) => {
      const [one, two] = await Promise.all(
        files.map(async (file) => {
          const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const context = new OffscreenCanvas(160, 90).getContext("2d")!;
          context.imageSmoothingQuality = "high";
          const [w, h] = [image.width / 3, image.height / 3];
          context.drawImage(image, w, h, w, h, 0, 0, 160, 90);
          return context.getImageData(0, 0, 160, 90).data;
        }),
      );
      let sum = 0;
      for (let i = 0; i < one!.length; i++) if (i % 4 < 3) sum += Math.abs(one![i]! - two![i]!);
      return sum / (160 * 90 * 3);
    },
    [a.toString("base64"), b.toString("base64")],
  );

test("stabilised footage is exported as the preview shows it", async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await openFilm(page, (comp, ids) => threeClips(comp, ids).slice(0, 1));
  await addFootage(page, recording("Shaky"));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("button", { name: "Stabilise", exact: true }).last().click();
  const zoom = inspector.getByRole("status", { name: "Zoom used" });
  await expect(zoom).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Home");
  const steady: { shown: Buffer; file: Buffer }[] = [];
  for (let i = 0; i < 2; i++) {
    for (let k = 0; k < 2; k++) await page.keyboard.press("Shift+PageDown");
    const file = await exported(page);
    // The decoder may still be on its way to this moment.
    await expect.poll(async () => difference(page, await preview(page), file)).toBeLessThan(8);
    steady.push({ shown: await preview(page), file });
  }
  // The same moment as it was filmed is plainly another picture.
  const strength = inspector.getByRole("textbox", { name: "Strength" });
  await strength.fill("0");
  await strength.press("Enter");
  await expect(zoom).toHaveText("100%");
  const { shown, file } = steady[1]!;
  const same = await difference(page, shown, file);
  const filmed = await difference(page, shown, await exported(page));
  expect(filmed).toBeGreaterThan(same * 2);
});

test("two cameras are aligned by sound and cut by key", async ({ page }, info) => {
  test.setTimeout(240_000);
  await openFilm(page, (comp, ids) => threeClips(comp, ids).slice(0, 1));
  await addFootage(page, recording("Wide"));
  await addFootage(page, recording("Close"));
  await page.getByTestId("bar-Wide").click();
  await page.getByTestId("bar-Close").click({ modifiers: ["Control"] });
  await page.getByRole("button", { name: "Cut", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sync cameras by sound" }).click();
  const cameras = page.getByRole("region", { name: "Cameras" });
  await expect(cameras).toBeVisible({ timeout: 90_000 });
  const offset = cameras.getByRole("textbox", { name: "Offset of camera 2" });
  const seconds = Number((await offset.inputValue()).replace(/[^0-9.-]/g, ""));
  expect(Math.abs(seconds - 1.5)).toBeLessThan(0.25);
  await expect(page.getByTestId("bar-Cut 1")).toHaveCount(1);
  // Three seconds in, both were running.
  await page.keyboard.press("Home");
  for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+PageDown");
  await page.keyboard.press("2");
  await expect(page.getByTestId("bar-Cut 2")).toHaveCount(1);
  await expect(cameras.getByRole("button", { name: "Camera 2", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: info.outputPath("cameras.png") });
  // Changed again afterwards: the whole clip.
  await page.keyboard.press("Shift+Digit1");
  await expect(page.getByTestId("bar-Cut 2")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("bar-Cut 2")).toHaveCount(1);
});

import { readFile } from "node:fs/promises";
import type { Page, TestInfo } from "@playwright/test";
import { createLayer, type Layer } from "@rune/document";
import { openFilm, threeClips } from "./film-helpers.ts";
import { expect, needs, test } from "./fixtures.ts";

/** A clip that slows down, stands still and runs backwards, played from the exported file. */

async function looks(page: Page, info: TestInfo, name: string) {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, theme);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      await page.screenshot({ path: info.outputPath(`${name}-${theme}-${width}.png`) });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function exported(page: Page, size: "0.25" | "1"): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export", exact: true });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: "Video" });
  await dialog.getByRole("combobox", { name: "Size" }).selectOption(size);
  const button = dialog.getByRole("button", { name: "Export" });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  const download = page.waitForEvent("download", { timeout: 120_000 });
  await button.click();
  return readFile(await (await download).path());
}

const RED = [0xc0, 0x39, 0x2b];
const BLUE = [0x29, 0x80, 0xb9];
const GREEN = [0x27, 0xae, 0x60];

/** The upper left of the picture at some seconds, as the browser's own player shows it. */
async function played(page: Page, file: Buffer, seconds: number[]) {
  return page.evaluate(
    async ({ data, seconds }) => {
      const video = document.createElement("video");
      video.muted = true;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      video.src = URL.createObjectURL(new Blob([bytes]));
      await new Promise((done, fail) => {
        video.onloadeddata = done;
        video.onerror = () => fail(new Error(video.error?.message));
      });
      const context = new OffscreenCanvas(16, 9).getContext("2d");
      const out: number[][] = [];
      for (const second of seconds) {
        video.currentTime = second;
        await new Promise((done) => {
          video.onseeked = done;
        });
        context?.drawImage(video, 0, 0, 16, 9);
        out.push([...(context?.getImageData(3, 2, 1, 1).data ?? [])].slice(0, 3));
      }
      return out;
    },
    { data: file.toString("base64"), seconds },
  );
}
/** The same place on the stage, once the picture of that second is there. */
async function onStage(page: Page) {
  const picture = await page.locator(".comp-paper canvas").screenshot();
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${data}`)).blob(),
    );
    const context = new OffscreenCanvas(16, 9).getContext("2d");
    context?.drawImage(image, 0, 0, 16, 9);
    return [...(context?.getImageData(3, 2, 1, 1).data ?? [])].slice(0, 3);
  }, picture.toString("base64"));
}
const like = (seen: number[] | undefined, want: number[], where: string) =>
  want.forEach((n, i) => {
    expect(Math.abs((seen?.[i] ?? -99) - n), `${where}: ${seen} is not ${want}`).toBeLessThan(14);
  });

test("a clip with two speeds, a standstill and backwards is the same in the film", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  await needs(page, "video writing", "video reading");
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  // Footage of twelve seconds: red, blue and green.
  await openFilm(page, threeClips);
  const take = await exported(page, "0.25");

  await openFilm(
    page,
    (comp, ids) => [
      createLayer(comp, "captions", {
        ids,
        end: comp.duration,
        transform: { position: { v: [comp.width / 2, comp.height * 0.91] } },
        props: {
          cues: [
            { start: 0.5, end: 1.8, text: "Red to begin with" },
            { start: 5, end: 7, text: "Then blue" },
            { start: 9, end: 11, text: "And green" },
          ],
          size: Math.round(comp.height * 0.05),
          width: Math.round(comp.width * 0.84),
        },
      } as never) as Layer,
    ],
    // As large as the footage, which keeps its own size: it fills the picture.
    { duration: 12, width: 480, height: 270 },
  );
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Footage…" }).click();
  await page.getByLabel("Footage file").setInputFiles({
    name: "Take.mp4",
    mimeType: "video/mp4",
    buffer: take,
  });
  await expect(page.getByTestId("bar-Take")).toBeVisible();
  // The words belong above the footage.
  await page.keyboard.press("Control+[");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const speed = inspector
    .getByRole("group", { name: "Speed" })
    .or(inspector.getByRole("region", { name: "Speed" }));
  const time = page.getByRole("textbox", { name: "Current time" });
  const go = async (at: string) => {
    await time.fill(at);
    await time.press("Enter");
  };
  const put = async (name: string | RegExp, value: string) => {
    const field = inspector.getByRole("textbox", { name });
    await field.fill(value);
    await field.press("Enter");
  };
  await go("2s");
  await inspector.getByRole("button", { name: "Split", exact: true }).click();
  await put("Speed from 0:02.0", "200");
  await go("4s");
  await inspector.getByRole("button", { name: "Freeze", exact: true }).click();
  await put("Freeze from 0:04.0, seconds", "2");
  await expect(speed.first()).toBeVisible();
  const cut = inspector
    .locator(".speed-buttons .btn")
    .evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth).length);
  expect(await cut, "buttons too narrow for their words").toBe(0);
  await looks(page, info, "ramped");

  // 0 to 2 as it is, twice as fast to 4, still to 6, twice as fast to 9.
  const film = await exported(page, "1");
  const at = [1, 2.8, 3.4, 4.2, 5.8, 6.6, 7.4, 8.8];
  const want = [RED, RED, BLUE, BLUE, BLUE, BLUE, GREEN, GREEN];
  const seen = await played(page, film, at);
  for (const [i, t] of at.entries()) like(seen[i], want[i] as number[], `second ${t}`);
  // And the stage shows what the film has.
  for (const [i, t] of at.entries()) {
    await go(`${t}s`);
    await expect
      .poll(async () => {
        const stage = await onStage(page);
        return Math.max(...stage.map((n, c) => Math.abs(n - (seen[i]?.[c] ?? -99))));
      })
      .toBeLessThan(14);
  }

  // Looked for inside each label, so it must not begin at the inspector.
  const smooth = page.getByRole("switch", { name: "Smooth changes of speed" });
  // What a person sees and presses is the label around the hidden input.
  await inspector.locator("label").filter({ has: smooth }).click();
  await expect(smooth).toBeChecked();
  await inspector.getByRole("button", { name: "Reverse", exact: true }).click();
  await expect(inspector.getByRole("textbox", { name: "Speed from 0:00.0" })).toHaveValue("-200");
  await page.screenshot({ path: info.outputPath("reversed.png") });
  const back = await played(page, await exported(page, "1"), [0.3, 3.5, 8.5]);
  like(back[0], GREEN, "backwards, begins");
  like(back[1], BLUE, "backwards, still");
  like(back[2], RED, "backwards, ends");

  await inspector.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(inspector.getByRole("textbox", { name: "Speed", exact: true })).toHaveValue("100");
  await expect(inspector.getByRole("button", { name: "Reset", exact: true })).toHaveCount(0);
  await expect(page.locator(".comp-notice")).toHaveCount(0);
});

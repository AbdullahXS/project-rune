import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, needs, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

/** Sound and footage as a person uses them: imported, seen, cut, heard and exported. */

const RATE = 48000;

/** Three seconds of a tone that swells once a second. */
function wav(): Buffer {
  const frames = RATE * 3;
  const out = Buffer.alloc(44 + frames * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + frames * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    const swell = Math.sin((Math.PI * i) / RATE) ** 2;
    out.writeInt16LE(
      Math.round(24000 * swell * Math.sin((2 * Math.PI * 220 * i) / RATE)),
      44 + i * 2,
    );
  }
  return out;
}

/** Share of the waveform's columns with more than a middle line in them. */
const loud = (page: Page) =>
  page
    .locator(".tl-wave")
    .first()
    .evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const { data } = (c.getContext("2d") as CanvasRenderingContext2D).getImageData(
        0,
        0,
        c.width,
        c.height,
      );
      let columns = 0;
      for (let x = 0; x < c.width; x++) {
        let filled = 0;
        for (let y = 0; y < c.height; y++)
          if ((data[(y * c.width + x) * 4 + 3] as number) > 0) filled++;
        if (filled > 3) columns++;
      }
      return columns / c.width;
    });

const seconds = async (page: Page) => {
  const [m = 0, s = 0, f = 0] = (
    await page.getByRole("textbox", { name: "Current time" }).inputValue()
  )
    .split(":")
    .map(Number);
  return m * 60 + s + f / 30;
};

async function exportAs(page: Page, kind: string) {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: kind });
  if (kind === "Video") await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.5");
  const wanted = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export" }).click();
  const download = await wanted;
  await expect(
    page.getByRole("status").filter({ hasText: `Saved: ${download.suggestedFilename()}` }),
  ).toHaveCount(1);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

test("sound and footage from import to export", async ({ page }, info) => {
  test.setTimeout(180_000);
  // Downloads can be read here; a file picker cannot.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await createProject(page, "Film");
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "New composition" })
    .click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("3");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const add = async (item: string) => {
    await page.getByRole("button", { name: "Add layer" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await add("Star");

  await add("Sound…");
  await page
    .getByLabel("Sound file")
    .setInputFiles({ name: "Swell.wav", mimeType: "audio/wav", buffer: wav() });
  await expect(page.getByTestId("bar-Swell")).toBeVisible();
  await expect.poll(() => loud(page)).toBeGreaterThan(0.5);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByRole("textbox", { name: "Volume" })).toHaveValue("100");
  await expect(inspector.getByRole("region", { name: "Transform" })).toHaveCount(0);

  // The clock of the sound moves the playhead.
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => seconds(page)).toBeGreaterThan(0.6);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const stopped = await seconds(page);
  await page.waitForTimeout(300);
  expect(await seconds(page)).toBe(stopped);

  // Cut in two where it is loud; the second half goes on where the first stops.
  const time = page.getByRole("textbox", { name: "Current time" });
  await time.fill("0.5s");
  await time.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+D");
  await expect(page.locator(".tl-wave")).toHaveCount(2);
  await expect(inspector.getByRole("textbox", { name: "Start in the file" })).toHaveValue("0.5");
  await page.screenshot({ path: info.outputPath("sound.png") });

  const sound = await exportAs(page, "Sound");
  expect(sound.name).toMatch(/\.wav$/);
  expect(sound.bytes.length).toBe(44 + RATE * 3 * 4);
  // The cut cannot be heard: around it the export has the samples of the file.
  const file = wav();
  for (let i = RATE / 2 - 50; i < RATE / 2 + 50; i++) {
    const wanted = file.readInt16LE(44 + i * 2);
    expect(Math.abs(sound.bytes.readInt16LE(44 + i * 4) - wanted)).toBeLessThan(3);
  }
  await needs(page, "video writing", "video reading");
  const film = await exportAs(page, "Video");

  // The film made here comes back as footage, with its sound.
  await add("Footage…");
  await page.getByLabel("Footage file").setInputFiles({
    name: `Take.${film.name.split(".").pop()}`,
    mimeType: "",
    buffer: film.bytes,
  });
  await expect(page.getByTestId("bar-Take")).toBeVisible();
  await expect(inspector.getByRole("combobox", { name: "Footage" })).toBeVisible();
  await expect(inspector.getByRole("textbox", { name: "Volume" })).toBeVisible();
  await expect(page.locator(".tl-wave")).toHaveCount(3);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath("footage.png") });
  await expect(page.locator(".comp-notice")).toHaveCount(0);
});

test("a sound placed on the right is silent on the left, in the file too", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  await createProject(page, "Balance");
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "New composition" })
    .click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("3");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Sound…" }).click();
  await page
    .getByLabel("Sound file")
    .setInputFiles({ name: "Swell.wav", mimeType: "audio/wav", buffer: wav() });
  await expect(page.getByTestId("bar-Swell")).toBeVisible();

  const balance = page
    .getByRole("complementary", { name: "Inspector" })
    .getByRole("textbox", { name: "Balance" });
  await expect(balance).toHaveValue("0");
  await balance.fill("100");
  await balance.press("Enter");
  await expect(balance).toHaveValue("100");
  await page.screenshot({ path: info.outputPath("balance.png") });

  const { bytes } = await exportAs(page, "Sound");
  const most = [0, 0];
  for (let at = 44; at + 3 < bytes.length; at += 4) {
    for (const side of [0, 1]) {
      most[side] = Math.max(most[side] as number, Math.abs(bytes.readInt16LE(at + side * 2)));
    }
  }
  expect(most[0]).toBeLessThan(3);
  expect(most[1]).toBeGreaterThan(20000);
});

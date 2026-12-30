/**
 * What Rune does where a browser lacks something: it says so and offers what works. In Chromium
 * the part is taken away first; the engine runs (RUNE_E2E_ENGINE) also meet the real gaps.
 */
import { readFile } from "node:fs/promises";
import { expect, needs, type Page, test } from "./fixtures.ts";
import { createProject, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 180_000 });

const dialog = (page: Page) => page.getByRole("dialog", { name: "Export" });
const choice = (page: Page, name: string) =>
  dialog(page).getByRole("combobox", { name, exact: true });

/** Takes parts of the browser away before Rune starts, and the save dialog, which cannot be driven. */
async function without(page: Page, ...names: string[]) {
  await page.addInitScript((names) => {
    const scope = window as unknown as Record<string, unknown>;
    for (const name of ["showSaveFilePicker", ...names]) scope[name] = undefined;
  }, names);
}

async function save(page: Page) {
  const event = page.waitForEvent("download", { timeout: 120_000 });
  await dialog(page).getByRole("button", { name: "Export", exact: true }).click();
  const file = await event;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

async function film(page: Page, seconds = "1") {
  await createProject(page, "Gaps");
  await page
    .getByRole("region", { name: "Compositions" })
    .getByRole("button", { name: "New composition" })
    .click();
  await page.getByRole("textbox", { name: "Seconds" }).fill(seconds);
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByTestId("stage")).toBeVisible();
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Rectangle", exact: true }).click();
}

const RATE = 48000;
/** A tone that rises, so that a gap, a jump or a shift anywhere in it can be measured. */
function tone(seconds = 1): Buffer {
  const length = RATE * seconds;
  const wav = Buffer.alloc(44 + length * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + length * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * t * (300 + 40 * t)) * 12000), 44 + i * 2);
  }
  return wav;
}

async function addTone(page: Page, seconds = 1) {
  await page.getByRole("button", { name: "Add layer" }).click();
  await page.getByRole("menuitem", { name: "Sound…" }).click();
  await page
    .getByLabel("Sound file")
    .setInputFiles({ name: "Tone.wav", mimeType: "audio/wav", buffer: tone(seconds) });
  await expect(page.getByTestId("bar-Tone")).toBeVisible();
}

test("no video writing: said in the dialog, and an animated picture instead", async ({ page }) => {
  await without(page, "VideoEncoder");
  await film(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("This browser cannot write video.");
  await expect(dialog(page).getByRole("button", { name: "Export", exact: true })).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Animated picture" }).click();
  await expect(choice(page, "Export as")).toHaveValue("animation");
  await choice(page, "Size").selectOption("0.25");
  const gif = await save(page);
  expect(gif.name).toMatch(/\.gif$/);
  expect(gif.bytes.subarray(0, 6).toString("latin1")).toBe("GIF89a");
  expect([gif.bytes.readUInt16LE(6), gif.bytes.readUInt16LE(8)]).toEqual([480, 270]);
});

test("no sound encoder: the film is a MOV with sound that was not compressed", async ({ page }) => {
  await needs(page, "video writing");
  await without(page, "AudioEncoder");
  await film(page);
  await addTone(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(choice(page, "Format")).toBeEnabled({ timeout: 30_000 });
  // A WebM cannot hold such sound, so it is not offered.
  const names = await choice(page, "Format").locator("option").allTextContents();
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => !n.startsWith("MOV"))).toEqual([]);
  await choice(page, "Size").selectOption("0.25");
  const mov = await save(page);
  expect(mov.name).toMatch(/\.mov$/);

  const text = mov.bytes.toString("latin1");
  expect(text.slice(4, 12)).toBe("ftypqt  ");
  // QuickTime's name for plain 16-bit samples; a second of them in stereo is 192 kB.
  expect(text).toContain("sowt");
  expect(mov.bytes.length).toBeGreaterThan(192_000);
});

test("a browser that cannot write WebP does not offer it", async ({ page }) => {
  await page.addInitScript(() => {
    const { toDataURL } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
      return toDataURL.call(this, type === "image/webp" ? "image/png" : type, quality);
    };
  });
  // A design, not a website: only designs have "Small for the web" as a starting point.
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Formats");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await waitSaved(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("radio", { name: "JPEG", exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: "WebP", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Small for the web" })).toHaveAttribute(
    "title",
    "JPEG",
  );
});

test("no sound output: the picture still plays, and Rune says why it is silent", async ({
  page,
}) => {
  await without(page, "AudioContext", "OfflineAudioContext", "AudioWorkletNode");
  await film(page, "3");
  await addTone(page, 3);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const time = page.getByRole("textbox", { name: "Current time" });
  await expect.poll(() => time.inputValue()).toMatch(/^00:0[12]:/);
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText(
    "The sound could not be played",
  );
});

/** The left channel of an exported WAV. */
const samples = (wav: Buffer) =>
  Float64Array.from({ length: (wav.length - 44) / 4 }, (_, i) => wav.readInt16LE(44 + i * 4));

test("no decoder for packets: compressed sound comes out the same, without a seam", async ({
  page,
  context,
}) => {
  await needs(page, "video writing", "video reading", "sound playing");
  await without(page);
  await film(page, "6");
  await addTone(page, 6);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(choice(page, "Format")).toBeEnabled({ timeout: 30_000 });
  await choice(page, "Size").selectOption("0.25");
  const made = await save(page);

  const heard = async (page: Page) => {
    await film(page, "6");
    await page.getByRole("button", { name: "Add layer" }).click();
    await page.getByRole("menuitem", { name: "Footage…" }).click();
    await page.getByLabel("Footage file").setInputFiles({
      name: `Take.${made.name.split(".").pop()}`,
      mimeType: "",
      buffer: made.bytes,
    });
    await expect(page.getByTestId("bar-Take")).toBeVisible();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await choice(page, "Export as").selectOption({ label: "Sound" });
    return samples((await save(page)).bytes);
  };
  const usual = await heard(page);
  const other = await context.newPage();
  await without(other, "AudioDecoder");
  const own = await heard(other);
  expect(own.length).toBe(usual.length);
  // Loud over the whole length, and never far from the same sound decoded packet by packet.
  let [far, loud, at, over] = [0, 0, 0, 0];
  for (let i = 0; i < own.length; i++) {
    const apart = Math.abs((own[i] as number) - (usual[i] as number));
    if (apart > far) [far, at] = [apart, i];
    if (apart >= 400) over++;
    loud = Math.max(loud, Math.abs(own[i] as number));
  }
  expect(loud).toBeGreaterThan(8000);
  // Where it is tells a seam (one place) from a decoder that rounds differently (everywhere).
  expect(far, `sample ${at} of ${own.length}; ${over} are this far off`).toBeLessThan(400);
  await other.close();
});

/**
 * The tools that use a model on this computer. The first tests need no model: everything about
 * them that must work without one. The others run when RUNE_MODELS names a folder filled by
 * scripts/models/fetch.mjs, and are left out otherwise.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { MODELS as MODEL_LIST, type ModelId, modelById } from "@rune/local-ai";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, undo, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 120_000 });

const MODELS = process.env.RUNE_MODELS;
const SHOTS = "../../.tmp/local-ai";
mkdirSync(SHOTS, { recursive: true });

/** A red disc on a blue ground. */
const disc = (page: Page, width: number, height: number) =>
  page
    .evaluate(
      ([w, h]) => {
        const c = document.createElement("canvas");
        c.width = w!;
        c.height = h!;
        const g = c.getContext("2d")!;
        g.fillStyle = "#2f5f9e";
        g.fillRect(0, 0, w!, h!);
        g.fillStyle = "#d8402f";
        g.beginPath();
        g.arc(w! / 2, h! / 2, h! * 0.3, 0, 7);
        g.fill();
        return c.toDataURL("image/png").split(",")[1]!;
      },
      [width, height],
    )
    .then((data) => Buffer.from(data, "base64"));

async function placed(page: Page, file?: Buffer, name = "disc.png") {
  await createProject(page, "Local");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name,
    mimeType: name.endsWith("png") ? "image/png" : "image/jpeg",
    buffer: file ?? (await disc(page, 600, 400)),
  });
  await page
    .getByRole("button", { name: /^Insert / })
    .first()
    .click();
  const img = canvas(page).locator("img");
  await expect(img).toHaveAttribute("src", /^blob:/);
  await img.click();
  const panel = page.getByRole("region", { name: "AI on this PC" });
  await expect(panel).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  return { img, panel };
}
const alpha = (page: Page, x: number, y: number, nth = 0) =>
  canvas(page)
    .locator("img")
    .nth(nth)
    .evaluate(
      async (img: HTMLImageElement, [x, y]) => {
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const g = c.getContext("2d")!;
        g.drawImage(img, x! * img.naturalWidth, y! * img.naturalHeight, 1, 1, 0, 0, 1, 1);
        return g.getImageData(0, 0, 1, 1).data[3]!;
      },
      [x, y],
    );
const width = (page: Page) =>
  canvas(page)
    .locator("img")
    .first()
    .evaluate((img: HTMLImageElement) => img.naturalWidth);

test("without a model: says what is missing, and refuses a file that is not it", async ({
  page,
}) => {
  const { panel } = await placed(page);
  await panel.getByRole("button", { name: "Remove background" }).click();
  const dialog = page.getByRole("dialog", { name: "This needs a model" });
  await expect(dialog).toContainText("MB");
  // Before the files are in Rune's release, from their makers; then from there. Never a dead link.
  // The picture may show anything, so that model is asked for and not the one for people.
  const { name, origin } = modelById("anything").files[0]!;
  await expect(dialog.getByRole("link", { name })).toHaveAttribute("href", origin);
  expect(origin).toMatch(/^https:\/\/huggingface\.co\//);
  // The right size is not enough, and neither is the right name. The smaller model is quicker to send.
  await dialog.getByLabel("Model files").setInputFiles({
    name: "modnet.onnx",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(modelById("people").files[0]!.bytes),
  });
  await expect(dialog.getByRole("alert")).toContainText("not a model Rune knows");
  await page.screenshot({ path: `${SHOTS}/needs.png` });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  // The way without a model is next to it.
  await expect(page.getByRole("region", { name: "Edit picture" })).toBeVisible();
});

test("once the files are published, each is a link to Rune's release", async ({ page }) => {
  await page.route("**/models.json", (route) => route.fulfill({ json: { published: true } }));
  const { panel } = await placed(page);
  await panel.getByRole("button", { name: "Models…" }).click();
  const dialog = page.getByRole("dialog", { name: "Models on this PC" });
  for (const model of MODEL_LIST) {
    for (const { name } of model.files) {
      await expect(dialog.getByRole("link", { name: new RegExp(`^${name} `) })).toHaveAttribute(
        "href",
        `https://github.com/AbdullahXS/project-rune/releases/download/models-1/${name}`,
      );
    }
  }
  for (const theme of ["light", "dark"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, theme);
    await page.screenshot({ path: `${SHOTS}/links-${theme}.png` });
  }
});

test("without a model: a cut-out by hand survives undo, copy, saving and a reload", async ({
  page,
}) => {
  const { img, panel } = await placed(page);
  await panel.getByRole("button", { name: "Cut out…" }).click();
  const dialog = page.getByRole("dialog", { name: "Cut out" });
  await dialog
    .getByRole("radio", { name: "Erase" })
    .or(dialog.getByRole("button", { name: "Erase" }))
    .first()
    .click();
  const surface = dialog.getByRole("application");
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + 12, { steps: 12 });
  await page.mouse.up();
  await page.screenshot({ path: `${SHOTS}/erase.png` });
  await dialog.getByRole("button", { name: "Cut out", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => alpha(page, 0.5, 0.02)).toBe(0);
  expect(await alpha(page, 0.5, 0.5)).toBe(255);

  await undo(page);
  await expect.poll(() => alpha(page, 0.5, 0.02)).toBe(255);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => alpha(page, 0.5, 0.02)).toBe(0);

  await img.click();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(canvas(page).locator("img")).toHaveCount(2);
  await expect.poll(() => alpha(page, 0.5, 0.02, 1)).toBe(0);

  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("img")).toHaveCount(2);
  await expect.poll(() => alpha(page, 0.5, 0.02)).toBe(0);

  // The mask is still a mask: swapped, what was gone comes back and the rest goes.
  await canvas(page).locator("img").first().click();
  await panel.getByRole("button", { name: "Edit cut-out…" }).click();
  await dialog.getByRole("button", { name: "Swap" }).click();
  await dialog.getByRole("button", { name: "Cut out", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => alpha(page, 0.5, 0.5)).toBe(0);
  expect(await alpha(page, 0.5, 0.02)).toBe(255);
  // The copy keeps its own.
  expect(await alpha(page, 0.5, 0.5, 1)).toBe(255);
  await panel.getByRole("button", { name: "Keep whole picture" }).click();
  await expect.poll(() => alpha(page, 0.5, 0.5)).toBe(255);
});

const file = (name: string) => join(MODELS ?? "", name);
/** Real models take their time on a processor. */
const SLOW = 240_000;
async function give(page: Page, id: ModelId) {
  const dialog = page.getByRole("dialog", { name: "This needs a model" });
  await dialog
    .getByLabel("Model files")
    .setInputFiles(modelById(id).files.map((f) => file(f.name)));
  await expect(dialog).toBeHidden({ timeout: 60_000 });
}

test.describe("with models", () => {
  test.skip(!MODELS || !existsSync(MODELS), "RUNE_MODELS names no folder");
  test.describe.configure({ timeout: 600_000 });

  test("selects the thing clicked on, and undoes it", async ({ page }) => {
    const { panel } = await placed(page);
    await panel.getByRole("button", { name: "Cut out…" }).click();
    const dialog = page.getByRole("dialog", { name: "Cut out" });
    const surface = dialog.getByRole("application");
    const box = (await surface.boundingBox())!;
    const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...middle);
    await give(page, "click");
    await page.mouse.click(...middle);
    await expect(dialog.getByRole("button", { name: "Larger part" })).toBeVisible({
      timeout: SLOW,
    });
    await page.screenshot({ path: `${SHOTS}/click.png` });
    await dialog.getByRole("button", { name: "Cut out", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => alpha(page, 0.5, 0.5)).toBe(255);
    expect(await alpha(page, 0.05, 0.05)).toBe(0);
    await undo(page);
    await expect.poll(() => alpha(page, 0.05, 0.05)).toBe(255);
  });

  test("enlarges a picture to twice its size, in place", async ({ page }) => {
    const { panel, img } = await placed(page, await disc(page, 150, 100));
    const before = (await img.boundingBox())!;
    await panel.getByRole("button", { name: "Enlarge…" }).click();
    const dialog = page.getByRole("dialog", { name: "Enlarge" });
    await page.screenshot({ path: `${SHOTS}/enlarge.png` });
    await dialog.getByRole("button", { name: "Enlarge", exact: true }).click();
    await give(page, "enlarge");
    await dialog.getByRole("button", { name: "Enlarge", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: SLOW });
    await expect.poll(() => width(page)).toBe(300);
    const after = (await img.boundingBox())!;
    expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    await undo(page);
    await expect.poll(() => width(page)).toBe(150);
  });

  test("removes the background of a portrait", async ({ page }) => {
    test.skip(!process.env.RUNE_PORTRAIT, "RUNE_PORTRAIT names no picture");
    const { panel } = await placed(page, readFileSync(process.env.RUNE_PORTRAIT!), "portrait.jpg");
    await panel.getByRole("button", { name: "Models…" }).click();
    const models = page.getByRole("dialog", { name: "Models on this PC" });
    await models.getByLabel("Model files").setInputFiles(file("modnet.onnx"));
    await expect(models.getByRole("button", { name: "Remove People" })).toBeVisible({
      timeout: 60_000,
    });
    await page.screenshot({ path: `${SHOTS}/models.png` });
    await models.getByRole("button", { name: "Done" }).click();
    await panel.getByRole("button", { name: "Remove background" }).click();
    await expect(panel.getByRole("button", { name: "Edit cut-out…" })).toBeVisible({
      timeout: SLOW,
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/portrait.png` });
  });

  test("writes down speech and saves it as SRT", async ({ page }) => {
    test.skip(!process.env.RUNE_VOICE, "RUNE_VOICE names no recording");
    await placed(page);
    await page.getByRole("button", { name: "Subtitles from speech" }).click();
    const dialog = page.getByRole("dialog", { name: "Subtitles from speech" });
    const chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Open a file…" }).click();
    await (await chooser).setFiles(process.env.RUNE_VOICE!);
    await dialog.getByRole("button", { name: "Write subtitles" }).click();
    await give(page, "speech");
    await dialog.getByRole("button", { name: "Write subtitles" }).click();
    await expect(dialog.getByRole("textbox", { name: "Subtitle 1" })).toBeVisible({
      timeout: SLOW,
    });
    await page.screenshot({ path: `${SHOTS}/speech.png` });
    const download = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Save SRT" }).click();
    expect(readFileSync(await (await download).path(), "utf8")).toMatch(
      /^1\n00:00:0\d,\d{3} --> 00:00:\d\d,\d{3}\n\S/,
    );
  });
});

/**
 * Works in the built Windows app the way a person does: a film with sound, a 3D picture, 3D bodies
 * joined, cut and dropped, a photo with layers, a RAW photo and a PDF for a printer. What is exported
 * goes through Windows' own dialog.
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:studios --exe <copy>/rune.exe --id dev.rune.check
 *
 * The dialog is filled in by its names, without mouse or keyboard, so it does not matter what else is
 * on the screen. Each part has its own result.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createApp, data, exe, expect, root } from "./app-window.mjs";
import { saveAs } from "./save-dialog.mjs";

if (existsSync(data)) throw new Error(`${data} is there already. Use a copy with data of its own.`);
const { getDocument } = await import(
  new URL(
    `file:///${createRequire(join(root, "apps/studio/package.json"))
      .resolve("pdfjs-dist/legacy/build/pdf.mjs")
      .replaceAll("\\", "/")}`,
  )
);
const { makeDng } = await import("../../../packages/raw/tests/make.ts");
const { tone } = await import("../../studio/e2e/tone.ts");

const work = join(root, ".tmp/studios-check");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

/** Windows' dialog was not as expected. Then no other is touched. */
let dialogs = false;
async function saved(name, press) {
  const to = join(work, name);
  await press();
  dialogs = true;
  await saveAs(exe, to);
  dialogs = false;
  let size = -1;
  await expect
    .poll(
      () => {
        const before = size;
        size = existsSync(to) ? statSync(to).size : -1;
        return size > 0 && size === before;
      },
      { timeout: 180_000, intervals: [1500], message: `${name} is written` },
    )
    .toBe(true);
  return readFileSync(to);
}

const app = createApp(exe, work);
const current = await app.open();
const { page } = current;
page.setDefaultTimeout(30_000);
const button = (name) => page.getByRole("button", { name, exact: true });
const design = page.frameLocator('iframe[title="Page preview"]');

async function project(kind, name) {
  await page.evaluate(() => {
    location.hash = "#/";
  });
  await page
    .getByRole("button", { name: /^New project/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByText(kind, { exact: true }).first().click();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
}
async function upload(name, buffer) {
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await button("Upload images").click();
  await (await chooser).setFiles({ name, mimeType: "", buffer });
}

const faults = [];
async function part(name, does) {
  if (dialogs) return console.log(`${name}: not tried`);
  const from = Date.now();
  try {
    const said = await does();
    console.log(`${name}: ${said}, ${((Date.now() - from) / 1000).toFixed(0)} s`);
  } catch (error) {
    faults.push(name);
    console.log(
      `::error title=${name}::${String(error.message).split("\n").slice(0, 6).join(" ")}`,
    );
    await page.screenshot({ path: join(work, `failed-${faults.length}.png`) }).catch(() => {});
    // The next part starts with nothing open.
    await page.reload().catch(() => {});
  }
}

try {
  await part("A film with sound", async () => {
    await project("Website", "Film check");
    await button("New composition").click();
    await page.getByRole("textbox", { name: "Seconds" }).fill("2");
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await button("Add layer").click();
    await page.getByRole("menuitem", { name: "Rectangle", exact: true }).click();
    await button("Add layer").click();
    await page.getByRole("menuitem", { name: "Sound…" }).click();
    await page
      .getByLabel("Sound file")
      .setInputFiles({ name: "Tone.wav", mimeType: "audio/wav", buffer: tone(2) });
    await expect(page.getByTestId("bar-Tone")).toBeVisible();
    await button("Export").click();
    const dialog = page.getByRole("dialog", { name: "Export" });
    await dialog.getByRole("combobox", { name: "Export as" }).selectOption({ label: "Video" });
    await dialog.getByRole("combobox", { name: "Size" }).selectOption("0.5");
    const file = await saved("film.mp4", () =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    if (file.toString("latin1", 4, 8) !== "ftyp") throw new Error("It is not an MP4");
    const seen = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const sound = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(bytes.buffer);
      return { sound: sound.duration };
    }, file.toString("base64"));
    if (Math.abs(seen.sound - 2) > 0.2) throw new Error(`The sound lasts ${seen.sound} s`);
    return `${Math.round(file.length / 1000)} KB, sound of ${seen.sound.toFixed(1)} s`;
  });

  await part("A 3D picture", async () => {
    await project("Website", "3D check");
    await button("New composition").click();
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await button("Add layer").click();
    await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
    await page.getByRole("menuitem", { name: "Box", exact: true }).click();
    await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
    await button("Export").click();
    const dialog = page.getByRole("dialog", { name: "Export" });
    await dialog
      .getByRole("combobox", { name: "Export as" })
      .selectOption({ label: "Still frame" });
    const file = await saved("scene.png", () =>
      dialog.getByRole("button", { name: "Export", exact: true }).click(),
    );
    if (file.toString("latin1", 1, 4) !== "PNG") throw new Error("It is not a PNG");
    return `${file.readUInt32BE(16)} × ${file.readUInt32BE(20)}, ${Math.round(file.length / 1000)} KB`;
  });

  // Both need WebAssembly, which the app's own content policy has to allow (ADR-0026).
  await part("3D bodies joined and cut", async () => {
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    const shape = async (name) => {
      await button("Add layer").click();
      await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    };
    const made = {};
    for (const how of ["Join", "Cut"]) {
      await project("Website", `${how} check`);
      await button("New composition").click();
      await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
      await shape("Box");
      await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
      await shape("Sphere");
      // A new body lands beside the others. This one has to reach into the box.
      const x = inspector.getByRole("textbox", { name: "Sphere Position X", exact: true });
      await x.fill("60");
      await page.keyboard.press("Enter");
      await inspector.getByRole("button", { name: "Add modifier" }).click();
      await page.getByRole("menuitem", { name: "Boolean", exact: true }).click();
      await inspector
        .getByRole("radiogroup", { name: "Boolean kind" })
        .getByRole("radio", { name: how, exact: true })
        .click();
      await expect(
        inspector.getByRole("combobox", { name: "Boolean object" }).locator("option:checked"),
      ).toHaveText("Box");
      await page.waitForTimeout(3000);
      await expect(inspector.locator("fieldset .field-error")).toHaveCount(0);
      await page.screenshot({ path: join(work, `3d-${how.toLowerCase()}.png`) });
      await inspector.getByRole("button", { name: "Apply modifiers" }).click();
      await inspector.getByRole("button", { name: "Edit mesh" }).click();
      await page.keyboard.press("3");
      const count = page.getByTestId("mesh-count");
      await expect(count).toHaveText(/\d+ faces$/, { timeout: 30_000 });
      made[how] = Number(
        /([\d.,\s]+) faces$/.exec(await count.textContent())[1].replace(/\D/g, ""),
      );
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
    if (!made.Join || !made.Cut || made.Join === made.Cut)
      throw new Error(`Joined ${made.Join} faces, cut ${made.Cut}`);
    return `joined ${made.Join} faces, cut ${made.Cut} faces`;
  });

  await part("A 3D body that falls", async () => {
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await project("Website", "Fall check");
    await button("New composition").click();
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await button("Add layer").click();
    await page.getByRole("menuitem", { name: "3D shape", exact: true }).click();
    await page.getByRole("menuitem", { name: "Box", exact: true }).click();
    await expect(page.getByTestId("object-box")).toBeVisible({ timeout: 60_000 });
    await inspector.getByRole("button", { name: "Physics", exact: true }).click();
    await inspector.getByRole("combobox", { name: "Body", exact: true }).selectOption("Falls");
    const y = inspector.getByRole("textbox", { name: "Box Position Y", exact: true });
    await y.fill("300");
    await page.keyboard.press("Enter");
    await inspector.getByRole("button", { name: "Simulate from playhead" }).click();
    await expect(
      inspector.getByRole("button", { name: "Animate Box Position", pressed: true }),
    ).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("End");
    await expect
      .poll(async () => Number(await y.inputValue()), { timeout: 30_000 })
      .toBeLessThan(290);
    return `from 300 to ${await y.inputValue()}`;
  });

  await part("A photo with layers", async () => {
    await project("Website", "Photo check");
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 800;
      const g = canvas.getContext("2d");
      g.fillStyle = "#c83c28";
      g.fillRect(0, 0, 1200, 800);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await upload("red.png", Buffer.from(png, "base64"));
    await page.getByRole("button", { name: /^Insert red/ }).click();
    const img = design.locator("img");
    await expect(img).toHaveAttribute("src", /^blob:/);
    const first = await img.getAttribute("src");
    await img.dblclick();
    const stage = page.getByTestId("photo-stage");
    await expect(stage).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
    await button("New layer").click();
    await page.getByRole("banner").getByRole("button", { name: "Layer", exact: true }).click();
    await page.getByRole("menuitem", { name: "Fill with colour" }).click();
    await expect(stage).toHaveAttribute("aria-busy", "false");
    await button("Done").click();
    await expect(stage).toBeHidden();
    await expect.poll(() => img.getAttribute("src")).not.toBe(first);
    return "painted over and back on the page";
  });

  await part("A RAW photo", async () => {
    await project("Website", "RAW check");
    const [width, height] = [600, 400];
    const samples = new Uint16Array(width * height).map((_, i) => 9000 + ((i * 37) % 30000));
    await upload("scene.dng", Buffer.from(makeDng({ width, height, samples })));
    const insert = button("Insert scene");
    await expect(insert).toBeVisible({ timeout: 60_000 });
    await insert.click();
    // Rune develops at half the size first; "Develop" has the whole.
    await expect.poll(() => design.locator("img").evaluate((i) => i.naturalWidth)).toBe(width / 2);
    return `${width} × ${height}, developed at half its size and on the page`;
  });

  await part("A PDF for a printer", async () => {
    await project("Social media", "Poster check");
    await page.getByRole("radio", { name: "Text" }).click();
    await design.locator("section").click({ position: { x: 80, y: 80 } });
    await page.getByRole("textbox", { name: "Text", exact: true }).fill("Summer market");
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await button("Export").click();
    await page.getByRole("radio", { name: "Print PDF" }).check();
    const file = await saved("poster.pdf", () => button("Export file").click());
    const pdf = await getDocument({ data: new Uint8Array(file) }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join("");
    if (!words.replace(/\s/g, "").includes("Summermarket")) throw new Error(`It says: ${words}`);
    if (!file.includes("/TrimBox")) throw new Error("It has no trim box");
    return `${pdf.numPages} page, with its words and its trim`;
  });

  if (app.errors.length) throw new Error(`Errors in the app:\n${app.errors.join("\n")}`);
  if (faults.length) throw new Error(faults.join(", "));
  console.log("PASSED");
} catch (error) {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await current.close();
  // Only what this run made: it did not exist when it started.
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
}

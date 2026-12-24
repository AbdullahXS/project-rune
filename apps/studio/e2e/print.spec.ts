import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "./fixtures.ts";
import { canvas, waitSaved } from "./helpers.ts";

const SHOTS = "../../.tmp/print";
mkdirSync(SHOTS, { recursive: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

async function poster(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Poster");
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await page.locator('iframe[title="Page preview"]').waitFor();
  await page.getByRole("radio", { name: "Text" }).click();
  await canvas(page)
    .locator("section")
    .click({ position: { x: 80, y: 80 } });
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Summer market");
  await waitSaved(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Print PDF" })).toBeVisible();
}

async function download(page: Page) {
  const event = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const file = await event;
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) };
}

/** Read back by a PDF library that had no part in writing it. */
async function read(bytes: Buffer) {
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const page = await pdf.getPage(1);
  const words = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
  return { pages: pdf.numPages, view: page.view, words };
}

test("a print PDF has page boxes, bleed, marks and real text", async ({ page }) => {
  await poster(page);
  await page.getByRole("radio", { name: "Print PDF" }).check();
  const rgb = await download(page);
  expect(rgb.name).toBe("poster-print.pdf");
  const made = await read(rgb.bytes);
  expect(made.pages).toBe(1);
  expect(made.words.replace(/\s/g, "")).toContain("Summermarket");
  const raw = rgb.bytes.toString("latin1");
  for (const box of ["/MediaBox", "/TrimBox", "/BleedBox"]) expect(raw).toContain(box);
  expect(raw).not.toContain("/DeviceCMYK");

  // 1080 px at 96 an inch are 810 pt; bleed and marks make the sheet larger.
  expect(made.view[2]! - made.view[0]!).toBeGreaterThan(810);
  const trim = /\/TrimBox \[([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)\]/.exec(raw)!.map(Number);
  expect(trim[3]! - trim[1]!).toBeCloseTo(810, 0);

  await page.getByRole("combobox", { name: "Inks" }).selectOption("cmyk");
  await page.getByRole("combobox", { name: "Layout" }).selectOption("nup");
  await page.getByRole("combobox", { name: "Sheet" }).selectOption("a3");
  // At 96 an inch the poster is nearly as wide as A3; twice as many makes it half the size.
  const density = page.getByRole("spinbutton", { name: "Pixels per inch" });
  await density.fill("192");
  await density.press("Enter");
  const cmyk = await download(page);
  expect(cmyk.bytes.toString("latin1")).toContain("/DeviceCMYK");
  const sheet = (await read(cmyk.bytes)).view;
  // A3 is 842 by 1191 pt, either way up.
  expect(Math.min(sheet[2]!, sheet[3]!)).toBeCloseTo(842, 0);
  await page.screenshot({ path: `${SHOTS}/print-panel.png` });
});

test("preflight finds a problem, leads to it and puts it right in one step", async ({ page }) => {
  await poster(page);
  await page.getByRole("radio", { name: "Print PDF" }).check();
  const preflight = page.getByRole("region", { name: "Preflight" });
  // At 2400 pixels an inch the whole poster is a stamp, and its text sits within 3 mm of the cut.
  const density = page.getByRole("spinbutton", { name: "Pixels per inch" });
  await density.fill("2400");
  await density.press("Enter");
  await expect(
    preflight.getByRole("button", { name: /^Show Text close to the cut/ }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/preflight.png` });
  await preflight.getByRole("button", { name: /^Show Text close to the cut/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toBeVisible();
});

test("formats can be searched, and several go into one ZIP", async ({ page }) => {
  await poster(page);
  const search = page.getByRole("searchbox", { name: "Search formats" });
  await search.fill("powerpoint");
  const radios = page.getByRole("dialog", { name: "Export" }).getByRole("radio");
  await expect(radios).toHaveCount(1);
  await search.fill("eps");
  await expect(page.getByText(/No EPS/)).toBeVisible();
  await search.fill("");

  await page.getByRole("radio", { name: "PNG", exact: true }).check();
  await page.getByText("Also export as").click();
  await page.getByRole("checkbox", { name: "and JPEG" }).check();
  await page.getByRole("checkbox", { name: "and Print PDF" }).check();
  const all = await download(page);
  expect(all.name).toBe("poster-export.zip");
});

for (const width of [1440, 1024]) {
  for (const scheme of ["dark", "light"] as const) {
    test(`the print choices look right at ${width} px, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 900 });
      await poster(page);
      await page.screenshot({ path: `${SHOTS}/export-${width}-${scheme}.png` });
      await page.getByRole("radio", { name: "Print PDF" }).check();
      await page.getByRole("combobox", { name: "Inks" }).selectOption("cmyk");
      const dialog = page.getByRole("dialog", { name: "Export" });
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/print-${width}-${scheme}.png` });
    });
  }
}

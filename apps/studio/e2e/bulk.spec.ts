/** Many designs from an Excel file: the sheet is chosen, every record checked, then printed. */
import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";

const OUT = "test-results/pdf";
mkdirSync(OUT, { recursive: true });
test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
  });
});

/** An Excel file with one sheet of notes and one of guests, as a spreadsheet program writes it. */
function workbook(rows: string[][]): Buffer {
  const sheet = (cells: string[][]) =>
    strToU8(
      `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${cells
        .map(
          (row, r) =>
            `<row r="${r + 1}">${row
              .map((v, c) => {
                const at = `${String.fromCharCode(65 + c)}${r + 1}`;
                return /^\d+$/.test(v)
                  ? `<c r="${at}"><v>${v}</v></c>`
                  : `<c r="${at}" t="inlineStr"><is><t>${v}</t></is></c>`;
              })
              .join("")}</row>`,
        )
        .join("")}</sheetData></worksheet>`,
    );
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "xl/workbook.xml": strToU8(
        `<workbook xmlns:r="${rel}"><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Guests" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      ),
      "xl/worksheets/sheet1.xml": sheet([["Call the printer"]]),
      "xl/worksheets/sheet2.xml": sheet(rows),
    }),
  );
}

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Badges");
  await page.getByText("Document", { exact: true }).last().click();
  await page.getByRole("combobox", { name: "Size" }).selectOption("a4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(canvas(page).locator("section")).toHaveCSS("width", "794px", { timeout: 60_000 });
  await page.getByRole("button", { name: "Tables and data" }).click();
  return page.getByRole("complementary", { name: "Tables and data" });
}

for (const scheme of ["dark", "light"] as const) {
  test(`an Excel file becomes fifty checked designs in one print PDF, ${scheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const panel = await start(page);
    const rows = Array.from({ length: 50 }, (_, i) => [
      i === 6 ? "" : `Guest ${i + 1}`,
      `${i + 1}`,
    ]);
    const chooser = page.waitForEvent("filechooser");
    await panel.getByRole("button", { name: "Import data" }).click();
    await (await chooser).setFiles({
      name: "guests.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: workbook([["Name", "Table"], ...rows]),
    });
    const sheets = page.getByRole("dialog", { name: "Choose a sheet" });
    await sheets.getByRole("combobox", { name: "Sheet" }).selectOption({ label: "Guests" });
    await expect(sheets.getByRole("cell", { name: "Guest 1", exact: true })).toBeVisible();
    await page.screenshot({ path: `${OUT}/sheets-${scheme}.png` });
    await sheets.getByRole("button", { name: "Use this sheet" }).click();
    await expect(panel.getByText("Record 1 of 50")).toBeVisible();
    await panel.getByRole("button", { name: /^Name/ }).click();
    await expect(canvas(page).locator("p")).toHaveText("Guest 1");

    await panel.getByRole("button", { name: "Export 50 designs" }).click();
    const dialog = page.getByRole("dialog", { name: "Export all designs" });
    await dialog.getByRole("combobox", { name: "Format" }).selectOption("print");
    // The one without a name is found before anything is made, and can be left out.
    const check = dialog.getByRole("region", { name: "Check of the records" });
    await expect(check.getByText(/record 7/)).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: `${OUT}/bulk-${scheme}.png` });
    await check.getByRole("button", { name: "Leave out records 7" }).click();
    await expect(check.getByText("1 left out: 7")).toBeVisible();
    const make = dialog.getByRole("button", { name: "Export 49" });
    await expect(make).toBeEnabled({ timeout: 120_000 });
    const download = page.waitForEvent("download", { timeout: 180_000 });
    await make.click();
    const bytes = await readFile((await (await download).path())!);
    await writeFile(`${OUT}/bulk.pdf`, bytes);
    const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
    let text = "";
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      text += ` ${items.map((i) => ("str" in i ? i.str : "")).join("")} `;
    }
    expect(text.match(/Guest \d+/g)).toHaveLength(49);
    expect(text).not.toMatch(/Guest 7\b/);
  });
}

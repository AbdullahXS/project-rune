/** Parent pages, linked text, tables, baseline grid, data, contents and footnotes in the editor. */
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "./fixtures.ts";
import { canvas, redo, undo, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 120_000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showSaveFilePicker: undefined, showOpenFilePicker: undefined });
  });
});

async function sheet(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill("Magazine");
  await page.getByText("Document", { exact: true }).last().click();
  await page.getByRole("combobox", { name: "Size" }).selectOption("a4");
  await page.getByRole("button", { name: "Create" }).click();
  // The first test of a run waits for the server to put the editor together.
  await expect(canvas(page).locator("section")).toHaveCSS("width", "794px", { timeout: 40_000 });
}
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const at = async (page: Page, x: number, y: number): Promise<[number, number]> => {
  const b = (await canvas(page).locator("section").first().boundingBox())!;
  return [b.x + (x * b.width) / 794, b.y + (y * b.width) / 794];
};
async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}
const paste = (page: Page, text: string) =>
  page.evaluate((words) => {
    const data = new DataTransfer();
    data.setData("text/plain", words);
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
const WORDS =
  "The committee considered the administration of international transportation particularly important because every manufacturer distributed considerable quantities of complicated instruments. ";
/** A text box with a long story in it. */
async function story(page: Page, times: number) {
  await page.keyboard.press("t");
  await drag(page, await at(page, 80, 80), await at(page, 380, 500));
  await expect(canvas(page).locator("[data-rune-editing]")).toBeVisible();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText(WORDS.repeat(times).trim());
  await page.keyboard.press("Escape");
}
async function exported(page: Page, format: string): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: new RegExp(`^${format}`) }).check();
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const bytes = await readFile((await (await download).path())!);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Export" })).toHaveCount(0);
  return bytes;
}
/** Words in drawing order, joined to lines where they share a height in one box. */
function joined(words: { x: number; y: number; text: string }[]): string[] {
  const out: { x: number; y: number; text: string }[] = [];
  for (const word of words) {
    const last = out.at(-1);
    if (last && Math.abs(last.y - word.y) < 2 && word.x > last.x) {
      last.text += ` ${word.text}`;
      last.x = word.x;
    } else out.push({ ...word });
  }
  return out.map((line) => line.text);
}
function svgLines(bytes: Buffer): string[] {
  // One page is a file, several are an archive with the first page first. By name the second one,
  // "artboard-2.svg", would come before "artboard.svg".
  const file = bytes[0] === 0x50 ? Object.values(unzipSync(bytes))[0]! : bytes;
  const words = [
    ...new TextDecoder()
      .decode(file)
      .matchAll(/<tspan[^>]*? x="([-\d.]+)" y="([-\d.]+)"[^>]*>([^<]*)</g),
  ].map((m) => ({ x: Number(m[1]), y: Number(m[2]), text: m[3]!.trim() }));
  // The drawn hyphen is a character here; on the canvas it belongs to the style.
  return joined(words).map((line) => line.replace(/ ?-$/, ""));
}
/** Lines of the first page as Mozilla's reader finds them. */
async function pdfLines(bytes: Buffer): Promise<string[]> {
  const file = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const { items } = await (await file.getPage(1)).getTextContent();
  const lines: { x: number; y: number; text: string }[] = [];
  for (const item of items) {
    if (!("str" in item) || !item.str) continue;
    const [x, y] = [item.transform[4] as number, item.transform[5] as number];
    const last = lines.at(-1);
    if (last && Math.abs(last.y - y) < 2 && x >= last.x) last.text += item.str;
    else if (item.str.trim()) lines.push({ x, y, text: item.str });
  }
  return lines.map((line) => line.text.replace(/\s+/g, " ").trim().replace(/-$/, ""));
}
async function openTools(page: Page) {
  await page.getByRole("button", { name: "Tables and data" }).click();
  const panel = page.getByRole("complementary", { name: "Tables and data" });
  await expect(panel).toBeVisible();
  return panel;
}

test("a parent page numbers its pages, and one page can differ", async ({ page }) => {
  await sheet(page);
  await inspector(page).getByRole("button", { name: "New parent page" }).click();
  // The parent itself shows a sign instead of a number.
  await expect(canvas(page).locator("p")).toHaveText("#");
  const pages = page.getByRole("region", { name: "Pages" });
  await pages
    .getByRole("button", { name: /^Artboard/ })
    .first()
    .click();
  await expect(canvas(page).locator("p")).toHaveText("1");
  const field = inspector(page).getByRole("textbox", { name: "Page number" });
  await field.fill("Page {{page}} of {{pages}}");
  await expect(canvas(page).locator("p")).toHaveText("Page 1 of 1");
  await inspector(page)
    .getByRole("button", { name: /follow the parent again/ })
    .click();
  await expect(canvas(page).locator("p")).toHaveText("1");
  await inspector(page)
    .getByRole("button", { name: /this page's own/ })
    .click();
  await expect(canvas(page).locator("p[data-rune-id]")).toHaveText("1");
  await undo(page);
  await expect(canvas(page).locator("p[data-rune-id]")).toHaveCount(0);
  await expect(canvas(page).locator("p")).toHaveText("1");
});

test("text runs from box to box and gets the pages it needs", async ({ page }) => {
  await sheet(page);
  await story(page, 60);
  const port = page.getByRole("button", { name: /^Text does not fit/ });
  await expect(port).toBeVisible();
  await port.click();
  await drag(page, await at(page, 420, 80), await at(page, 720, 500));
  const boxes = canvas(page).locator("p.rf");
  await expect(boxes).toHaveCount(2);
  const lines = boxes.first().locator(".rln");
  const first = await lines.allTextContents();
  expect(first.length).toBeGreaterThan(10);
  // No line is wider than its box, so nothing outside can break it differently.
  const wide = await boxes.first().evaluate((el) => {
    const range = el.ownerDocument.createRange();
    return Math.max(
      ...[...el.querySelectorAll(".rln")].map((line) => {
        range.selectNodeContents(line);
        return range.getBoundingClientRect().width - el.getBoundingClientRect().width;
      }),
    );
  });
  expect(wide).toBeLessThan(0.6);

  await inspector(page).getByRole("button", { name: "Add pages to fit" }).click();
  await expect(page.getByRole("button", { name: /^Text does not fit/ })).toHaveCount(0);
  const rows = page.getByRole("region", { name: "Pages" }).getByRole("listitem");
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  await undo(page);
  await expect(rows).toHaveCount(1);
  await redo(page);
  await expect(rows).toHaveCount(count);
  await waitSaved(page);
  await page.reload();
  // The test server sends the editor in hundreds of files.
  await expect(rows).toHaveCount(count, { timeout: 40_000 });
  await expect(boxes.first().locator(".rln")).toHaveText(first);

  // SVG and PDF have the same lines: words that stand at one height, in the same order.
  const canvasLines = first.map((line) => line.trim().split(/\s+/).join(" "));
  const files = { SVG: await exported(page, "SVG"), PDF: await exported(page, "PDF") };
  expect(svgLines(files.SVG).slice(0, first.length)).toEqual(canvasLines);
  expect((await pdfLines(files.PDF)).slice(0, first.length)).toEqual(canvasLines);
});

test("a table is typed, pasted, merged and kept", async ({ page }) => {
  await sheet(page);
  await (await openTools(page)).getByRole("button", { name: "Table", exact: true }).click();
  const cell = page.getByRole("textbox", { name: "Cell A1" });
  await expect(cell).toBeFocused();
  await page.keyboard.type("Item");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Price");
  await page.keyboard.press("Enter");
  await expect(canvas(page).locator("th")).toHaveText(["Item", "Price", ""]);
  await expect(page.getByRole("textbox", { name: "Cell B2" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await paste(page, "Tea\t2.50\nCake\t4.00\nWater\t1.00\nBread\t3.20");
  await expect(canvas(page).locator("tr")).toHaveCount(5);
  await expect(canvas(page).locator("tr").nth(4).locator("td").first()).toHaveText("Bread");
  await undo(page);
  await expect(canvas(page).locator("tr")).toHaveCount(4);
  await redo(page);

  await canvas(page).locator("td").first().dblclick();
  await expect(page.getByRole("textbox", { name: "Cell A2" })).toBeFocused();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await inspector(page).getByRole("button", { name: "Merge cells" }).click();
  await expect(canvas(page).locator("td").first()).toHaveAttribute("colspan", "3");
  await inspector(page).getByRole("button", { name: "Bold" }).last().click();
  await expect(canvas(page).locator("td").first()).toHaveCSS("font-weight", "700");
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("td").first()).toHaveAttribute("colspan", "3");
  await expect(canvas(page).locator("th").first()).toHaveAttribute("scope", "col");
});

test("many designs from a table of data", async ({ page }) => {
  await sheet(page);
  const panel = await openTools(page);
  const chooser = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "Import data" }).click();
  await (await chooser).setFiles({
    name: "guests.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,Table\nAda,4\nGrace,7\nLin,2"),
  });
  await expect(panel.getByText("Record 1 of 3")).toBeVisible();
  await panel.getByRole("button", { name: /^Name/ }).click();
  await expect(canvas(page).locator("p")).toHaveText("Ada");
  await panel.getByRole("button", { name: "Next record" }).click();
  await expect(canvas(page).locator("p")).toHaveText("Grace");
  await panel.getByRole("button", { name: "Export 3 designs" }).click();
  const dialog = page.getByRole("dialog", { name: "Export all designs" });
  await dialog.getByRole("combobox", { name: "Format" }).selectOption("svg");
  await expect(dialog.getByText("Every record has its values, and all words fit.")).toBeVisible();
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export 3" }).click();
  const files = unzipSync(await readFile((await (await download).path())!));
  const texts = Object.values(files).map((f) => new TextDecoder().decode(f));
  expect(texts).toHaveLength(3);
  for (const name of ["Ada", "Grace", "Lin"]) {
    expect(texts.filter((t) => t.includes(`>${name}<`))).toHaveLength(1);
  }
});

test("baseline grid, footnotes and contents", async ({ page }) => {
  await sheet(page);
  await inspector(page).getByRole("button", { name: "Baseline grid" }).click();
  await inspector(page).getByRole("checkbox", { name: "Baseline grid" }).check();
  await expect(page.getByTestId("baseline-grid")).toBeVisible();
  await story(page, 2);
  await inspector(page).getByRole("checkbox", { name: "Baseline grid" }).check();
  await expect(canvas(page).locator("p.rg")).toBeVisible();
  await inspector(page).getByRole("button", { name: "Insert field" }).click();
  await page.getByRole("menuitem", { name: "Footnote" }).click();
  await expect(canvas(page).locator("aside[role='doc-footnote']")).toContainText("Footnote");
  await expect(canvas(page).locator("p a[href='#note-1']")).toHaveText("1");
});

/** A real web font, shaped and written into a PDF that pdf.js reads back. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { FontBook, type Item, writePrintPdf } from "../src/index.ts";

const files = join(
  dirname(
    createRequire(new URL("../../../apps/studio/package.json", import.meta.url)).resolve(
      "@fontsource-variable/geist/package.json",
    ),
  ),
  "files",
);

it("embeds only the used glyphs of a WOFF2 and keeps the text readable", async () => {
  const book = new FontBook();
  const bytes = new Uint8Array(readFileSync(join(files, "geist-latin-wght-normal.woff2")));
  book.add({ family: "Geist", bytes, weight: [100, 900] });
  const style = { families: ["Geist", "sans-serif"], italic: false, size: 40 };
  const light = book.shape("Waffle office", 20, 60, { ...style, weight: 300 })!;
  const heavy = book.shape("Waffle office", 20, 120, { ...style, weight: 800 })!;
  expect(heavy.width).toBeGreaterThan(light.width);
  expect(book.programs().size).toBe(2);
  expect(book.shape("漢", 0, 0, { ...style, weight: 400 })).toBeNull();
  expect(book.shape("a", 0, 0, { ...style, families: ["Nothing"], weight: 400 })).toBeNull();

  const items: Item[] = [...light.runs, ...heavy.runs].map((run) => ({
    type: "text",
    size: 40,
    colour: { r: 0, g: 0, b: 0, a: 1 },
    ...run,
  }));
  const pdf = writePrintPdf([{ width: 400, height: 160, items }], book.programs(), {});
  const document = await getDocument({ data: pdf.slice(), verbosity: 0, stopAtErrors: true })
    .promise;
  const page = await document.getPage(1);
  const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
  expect(text.replace(/\s+/g, " ")).toBe("Waffle office Waffle office");
  await page.getOperatorList();
  // A whole Geist file is over 28 KB; the dozen shapes used take far less.
  expect(pdf.length).toBeLessThan(9000);
});

/** A real web font, shaped and written into a PDF that pdf.js reads back. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { axesOfFile, FontBook, type Item, writePrintPdf } from "../src/index.ts";
import { withPermission } from "./permission.ts";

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

it("puts no letters into a file whose maker forbids it, and says so", () => {
  const free = new Uint8Array(readFileSync(join(files, "geist-latin-wght-normal.woff2")));
  const style = { families: ["Own"], italic: false, size: 40, weight: 400 };
  const asked = (bytes: Uint8Array) => {
    const book = new FontBook();
    book.add({ family: "Own", bytes });
    return { drawn: Boolean(book.shape("Office", 0, 0, style)), why: book.refuses(["Own"]) };
  };
  const drawn = { drawn: true, why: null };
  const forbidden = { drawn: false, why: "forbidden" };
  expect(asked(free)).toEqual(drawn);
  expect(asked(withPermission(free, 0))).toEqual(drawn);
  // Print and preview, and editable: both let a document carry the letters.
  expect(asked(withPermission(free, 4))).toEqual(drawn);
  expect(asked(withPermission(free, 8))).toEqual(drawn);
  // The widest of several permissions counts.
  expect(asked(withPermission(free, 2 | 8))).toEqual(drawn);
  expect(asked(withPermission(free, 2))).toEqual(forbidden);
  expect(asked(withPermission(free, 8 | 0x100))).toEqual(forbidden);
  expect(asked(withPermission(free, 8 | 0x200))).toEqual(forbidden);
  expect(asked(new Uint8Array(200).fill(7))).toEqual({ drawn: false, why: "unreadable" });
  expect(new FontBook().refuses(["Own"])).toBeNull();
});

it("reads the axes of a file and draws with them", () => {
  const bytes = new Uint8Array(readFileSync(join(files, "geist-latin-wght-normal.woff2")));
  expect(axesOfFile(bytes)).toEqual([{ tag: "wght", min: 100, max: 900, usual: 400 }]);
  expect(axesOfFile(new Uint8Array([1, 2, 3]))).toEqual([]);
  const book = new FontBook();
  book.add({ family: "Geist", bytes, weight: [100, 900] });
  const style = { families: ["Geist"], italic: false, size: 40 };
  const width = (weight: number) => book.shape("Waffle", 0, 0, { ...style, weight })!.width;
  expect(width(640)).toBeGreaterThan(width(600));
  expect(width(640)).toBeLessThan(width(700));
  // An axis the font does not have changes nothing.
  const same = book.shape("Waffle", 0, 0, { ...style, weight: 640, axes: { wdth: 60 } })!;
  expect(same.width).toBe(width(640));
});

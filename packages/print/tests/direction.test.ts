/** Hebrew and Arabic shaped from real fonts (OFL), written to a PDF and read back by pdf.js. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import {
  FontBook,
  type Item,
  type TextStyle,
  writeEmail,
  writePptx,
  writePrintPdf,
} from "../src/index.ts";

const require = createRequire(import.meta.url);
const file = (script: "hebrew" | "arabic", subset: string = script) =>
  new Uint8Array(
    readFileSync(
      join(
        dirname(require.resolve(`@fontsource/noto-sans-${script}/package.json`)),
        "files",
        `noto-sans-${script}-${subset}-400-normal.woff2`,
      ),
    ),
  );

function book() {
  const out = new FontBook();
  out.add({ family: "Hebrew", bytes: file("hebrew") });
  out.add({ family: "Hebrew", bytes: file("hebrew", "latin"), unicodeRange: "U+0020-007E" });
  out.add({ family: "Arabic", bytes: file("arabic") });
  return out;
}
const style = (family: string, rtl = true): TextStyle => ({
  families: [family],
  weight: 400,
  italic: false,
  size: 40,
  rtl,
});

/** Writes pieces at their places and returns what a reader extracts. */
async function read(pieces: { text: string; x: number; family: string; rtl?: boolean }[]) {
  const fonts = book();
  const items: Item[] = pieces.flatMap((p) =>
    fonts.shape(p.text, p.x, 60, style(p.family, p.rtl ?? true))!.runs.map((run) => ({
      type: "text" as const,
      size: 40,
      colour: { r: 0, g: 0, b: 0, a: 1 },
      ...run,
    })),
  );
  const pdf = writePrintPdf([{ width: 600, height: 100, items }], fonts.programs(), {});
  const document = await getDocument({ data: pdf, verbosity: 0 }).promise;
  const content = await (await document.getPage(1)).getTextContent();
  return content.items
    .map((i) => ("str" in i ? i.str : ""))
    .join("")
    .normalize("NFKC")
    .trim();
}

describe("right-to-left text in a print PDF", () => {
  it("lies with its first letter furthest right", () => {
    const [run] = book().shape("אבג", 0, 0, style("Hebrew"))!.runs;
    // Glyphs are listed as they are seen: the last letter of the word comes first.
    const [gimel] = book().shape("ג", 0, 0, style("Hebrew"))!.runs;
    expect(run!.glyphs[0]!.id).toBe(gimel!.glyphs[0]!.id);
    expect(run!.glyphs[0]!.x).toBeLessThan(run!.glyphs[2]!.x);
  });

  it("is found and copied in reading order", async () => {
    expect(await read([{ text: "שלום עולם", x: 10, family: "Hebrew" }])).toBe("שלום עולם");
    expect(await read([{ text: "مرحبا بالعالم", x: 10, family: "Arabic" }])).toBe("مرحبا بالعالم");
  });

  it("keeps a lam-alef ligature in order", async () => {
    expect(await read([{ text: "سلام", x: 10, family: "Arabic" }])).toBe("سلام");
  });

  it("tells letters apart that share a shape in the middle of a word", async () => {
    // Whichever comes first in the file must not speak for the others.
    for (const text of ["الكتاب الجديد", "الجديد الكتاب", "بيت نبيل"]) {
      expect(await read([{ text, x: 10, family: "Arabic" }])).toBe(text);
    }
    const fonts = book();
    const line = fonts.shape("تتت ييي", 0, 0, style("Arabic"))!;
    const program = fonts.programs().get(line.runs[0]!.font)!;
    const middle = (letter: string) =>
      line.runs[0]!.glyphs.map((g) => program.glyphs.get(g.id)!).filter(
        (g) => g.unicode === letter,
      )[1]!;
    expect(middle("ت").path).toEqual(middle("ي").path);
  });

  it("reads a bracket from another font file where it stands", async () => {
    // The pieces of one line, as the browser divides it: the bracket and its space are in the file
    // for Latin, the word after them in the one for Hebrew.
    const said = await read([
      { text: "(", x: 270, family: "Hebrew", rtl: true },
      { text: "Rune", x: 180, family: "Hebrew", rtl: false },
      { text: "), היום", x: 60, family: "Hebrew", rtl: true },
    ]);
    // pdf.js sees no space where the next word lies further left, so only the order is checked.
    expect(said.replace(/\s+/g, "")).toBe("(Rune),היום");
  });

  it("mirrors brackets in right-to-left pieces and copies them as typed", async () => {
    const fonts = book();
    const glyph = (text: string, rtl: boolean) => {
      const { id } = fonts.shape(text, 0, 0, style("Hebrew", rtl))!.runs[0]!.glyphs[0]!;
      return [...fonts.programs().values()].find((p) => p.glyphs.has(id))!.glyphs.get(id)!;
    };
    expect(glyph("(", true).path).toEqual(glyph(")", false).path);
    expect(glyph("(", true).unicode).toBe("(");
    // Read from the right, every glyph says the character that was typed.
    const line = fonts.shape("שלום (עולם)", 10, 60, style("Hebrew", true))!;
    const said = line.runs.flatMap((run) =>
      run.glyphs.map((g) => ({
        x: g.x,
        say: fonts.programs().get(run.font)!.glyphs.get(g.id)!.unicode,
      })),
    );
    expect(
      said
        .sort((a, b) => b.x - a.x)
        .map((g) => g.say)
        .join(""),
    ).toBe("שלום (עולם)");
  });
});

describe("right-to-left text in other files", () => {
  it("is marked in PowerPoint", () => {
    const bytes = writePptx(
      [
        {
          width: 400,
          height: 300,
          items: [
            {
              kind: "text",
              name: "t",
              x: 0,
              y: 0,
              width: 300,
              height: 50,
              paragraphs: [
                {
                  align: "right",
                  rtl: true,
                  runs: [
                    {
                      text: "שלום",
                      font: "Arial",
                      size: 20,
                      colour: { hex: "000000", alpha: 1 },
                      lang: "he-IL",
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      "t",
    );
    const slide = new TextDecoder().decode(unzipSync(bytes)["ppt/slides/slide1.xml"]);
    expect(slide).toContain('<a:pPr algn="r" rtl="1">');
    expect(slide).toContain('<a:rPr lang="he-IL"');
    expect(slide).toContain("<a:t>שלום</a:t>");
  });

  it("is marked in email", () => {
    const html = writeEmail({
      title: "t",
      width: 600,
      background: "#ffffff",
      body: "#ffffff",
      lang: "he",
      blocks: [
        {
          kind: "text",
          tag: "p",
          width: 600,
          type: {
            family: "Arial",
            size: 16,
            weight: 400,
            lineHeight: 20,
            colour: "#000000",
            align: "right",
            rtl: true,
          },
          runs: [{ text: "שלום" }],
        },
      ],
    });
    expect(html).toContain('<p dir="rtl" style="');
    expect(html).toContain("text-align:right");
    expect(html).toContain('lang="he"');
  });
});

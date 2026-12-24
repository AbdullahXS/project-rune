/** PDF read back with Mozilla's pdf.js; PowerPoint and mail with a strict XML parser. */
import { unzipSync } from "fflate";
import { JSDOM } from "jsdom";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import {
  bookletOrder,
  deviceCmyk,
  type FontProgram,
  type Item,
  impose,
  limitInk,
  parseIcc,
  rect,
  type ScenePage,
  withInkLimit,
  writeEmail,
  writePng,
  writePptx,
  writePrintPdf,
} from "../src/index.ts";

const open = async (bytes: Uint8Array) =>
  getDocument({ data: bytes.slice(), verbosity: 0, stopAtErrors: true }).promise;

/** A font of two square letters, as outlines. */
const square = {
  advance: 600,
  path: [
    ["M", 50, 0],
    ["L", 550, 0],
    ["C", 550, 200, 550, 500, 550, 700],
    ["L", 50, 700],
    ["Z"],
  ] as FontProgram["glyphs"] extends Map<number, infer G>
    ? G extends { path: infer P }
      ? P
      : never
    : never,
};
const font: FontProgram = {
  name: "Squares",
  unitsPerEm: 1000,
  ascent: 800,
  descent: -200,
  glyphs: new Map([
    [7, { ...square, unicode: "H" }],
    [9, { ...square, unicode: "i" }],
  ]),
};

const black = { r: 0, g: 0, b: 0, a: 1 };
const red = { r: 1, g: 0, b: 0, a: 1 };
const items: Item[] = [
  { type: "path", path: rect(0, 0, 400, 300), fill: { type: "solid", colour: red } },
  {
    type: "path",
    path: rect(40, 40, 100, 60),
    fill: {
      type: "linear",
      from: [40, 40],
      to: [140, 40],
      stops: [
        { at: 0, colour: black },
        { at: 1, colour: { r: 0, g: 0, b: 1, a: 0.2 } },
      ],
    },
    stroke: { colour: black, width: 2, dash: [4, 2] },
  },
  {
    type: "group",
    opacity: 0.5,
    blend: "multiply",
    clip: { path: rect(0, 0, 200, 200) },
    items: [{ type: "path", path: rect(10, 10, 20, 20), fill: { type: "solid", colour: black } }],
  },
  {
    type: "text",
    font: "f",
    size: 50,
    colour: black,
    glyphs: [
      { id: 7, x: 100, y: 200 },
      { id: 9, x: 130, y: 200 },
    ],
  },
  {
    type: "image",
    image: {
      raster: {
        width: 2,
        height: 2,
        data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 9, 9, 9, 255]),
      },
    },
    x: 300,
    y: 200,
    width: 100,
    height: 100,
  },
];
const page = (name = 0): ScenePage => ({
  width: 400,
  height: 300,
  items,
  links: name === 0 ? [{ x: 10, y: 10, width: 50, height: 20, to: "https://example.com/" }] : [],
});
const fonts = new Map([["f", font]]);

const textOf = async (bytes: Uint8Array, number = 1) => {
  const pdf = await open(bytes);
  const content = await (await pdf.getPage(number)).getTextContent();
  return content.items.map((i) => ("str" in i ? i.str : "")).join("");
};
const operators = async (bytes: Uint8Array) =>
  (await (await open(bytes)).getPage(1)).getOperatorList();

describe("print PDF", () => {
  it("is read by pdf.js: pages, text, links and boxes", async () => {
    const bytes = writePrintPdf([page(), page(1)], fonts, { ppi: 96, title: "Cards" });
    const pdf = await open(bytes);
    expect(pdf.numPages).toBe(2);
    const first = await pdf.getPage(1);
    expect(first.view).toEqual([0, 0, 300, 225]);
    expect(await textOf(bytes)).toBe("Hi");
    expect((await first.getAnnotations())[0]?.url).toBe("https://example.com/");
    expect((await pdf.getMetadata()).info).toMatchObject({ Title: "Cards" });
    // Reading the operators parses the font, the shadings and the picture.
    await first.getOperatorList();
    expect(Buffer.from(bytes).toString("latin1")).toContain("/CIDFontType0C");
  });

  it("adds bleed, marks and the boxes a printer reads", async () => {
    const bytes = writePrintPdf([page()], fonts, {
      ppi: 96,
      bleed: 9,
      slug: 30,
      marks: { crop: true, registration: true, colourBars: true },
    });
    const raw = Buffer.from(bytes).toString("latin1");
    const box = (name: string) =>
      new RegExp(`/${name} \\[([^\\]]+)\\]`).exec(raw)![1]!.split(" ").map(Number);
    const trim = box("TrimBox");
    expect([trim[2]! - trim[0]!, trim[3]! - trim[1]!]).toEqual([300, 225]);
    const bleed = box("BleedBox");
    expect(trim[0]! - bleed[0]!).toBe(9);
    expect(bleed[3]! - trim[3]!).toBe(9);
    expect(box("MediaBox")[2]).toBeGreaterThan(bleed[2]! + 20);
    await operators(bytes);
  });

  it("converts to inks, with overprinted black text and no claim of PDF/X", async () => {
    const bytes = writePrintPdf([page()], fonts, {
      ink: { convert: withInkLimit(deviceCmyk, 280), overprintBlack: true },
      marks: { crop: true },
    });
    expect((await operators(bytes)).fnArray.length).toBeGreaterThan(10);
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).toContain("/DeviceCMYK");
    expect(raw).toContain("/OP true");
    expect(raw).not.toContain("PDF/X");
    expect(raw).not.toContain("GTS_PDFX");
    expect(await textOf(bytes)).toBe("Hi");
  });

  it("puts copies on a sheet and folds booklets", async () => {
    const card = { ...page(), width: 336, height: 192 };
    const nup = writePrintPdf([card], fonts, {
      bleed: 6,
      marks: { crop: true },
      layout: { type: "nup", sheet: { width: 595, height: 842 }, gap: 12, repeat: true },
    });
    expect((await open(nup)).numPages).toBe(1);
    // Every card shows the text again.
    expect((await textOf(nup)).length).toBeGreaterThanOrEqual(10);
    const three = [page(), page(1), page(2)];
    const booklet = await open(writePrintPdf(three, fonts, { layout: { type: "booklet" } }));
    expect(booklet.numPages).toBe(2);
    expect((await booklet.getPage(1)).view[2]).toBe(600);
    const spreads = await open(writePrintPdf(three, fonts, { layout: { type: "spreads" } }));
    expect(spreads.numPages).toBe(2);
  });

  it("orders booklet pages and says when a page does not fit the paper", () => {
    expect(bookletOrder(8)).toEqual([
      [7, 0],
      [1, 6],
      [5, 2],
      [3, 4],
    ]);
    expect(
      bookletOrder(6)
        .flat()
        .filter((p) => p < 0),
    ).toHaveLength(2);
    expect(() =>
      impose(1, { width: 900, height: 900 }, 0, 0, {
        type: "nup",
        sheet: { width: 595, height: 842 },
        gap: 0,
        repeat: true,
      }),
    ).toThrow("larger than this paper");
  });
});

/** A small version 2 output profile whose black follows darkness. */
function profile() {
  const grid = 2;
  const tag = 52 + 3 * 2 * 2 + grid ** 3 * 4 * 2 + 4 * 2 * 2;
  const bytes = new Uint8Array(144 + tag);
  const view = new DataView(bytes.buffer);
  const sign = (at: number, s: string) => bytes.set(Buffer.from(s, "latin1"), at);
  view.setUint32(0, bytes.length);
  sign(16, "CMYK");
  sign(20, "Lab ");
  sign(36, "acsp");
  view.setUint32(128, 1);
  sign(132, "B2A1");
  view.setUint32(136, 144);
  view.setUint32(140, tag);
  sign(144, "mft2");
  bytes.set([3, 4, grid], 152);
  view.setUint16(192, 2);
  view.setUint16(194, 2);
  let at = 196;
  const put = (v: number) => {
    view.setUint16(at, v);
    at += 2;
  };
  for (let c = 0; c < 3; c++) for (const v of [0, 65535]) put(v);
  for (let l = 0; l < 2; l++) {
    for (let cell = 0; cell < 4; cell++) for (const v of [0, 0, 0, l ? 0 : 65535]) put(v);
  }
  for (let c = 0; c < 4; c++) for (const v of [0, 65535]) put(v);
  return bytes;
}

describe("inks", () => {
  const inks = (r: number, g: number, b: number) => {
    const out = new Float64Array(4);
    deviceCmyk(r, g, b, out);
    return [...out];
  };
  it("keeps black pure and holds the ink limit", () => {
    expect(inks(0, 0, 0)).toEqual([0, 0, 0, 1]);
    expect(inks(255, 255, 255)).toEqual([0, 0, 0, 0]);
    expect(inks(255, 0, 0)).toEqual([0, 1, 1, 0]);
    const rich = new Float64Array([0.9, 0.8, 0.7, 0.9]);
    limitInk(rich, 2.6);
    expect(rich.reduce((a, b) => a + b)).toBeCloseTo(2.6);
    expect(rich[3]).toBe(0.9);
  });

  it("reads an output profile and uses its tables", () => {
    const icc = parseIcc(profile());
    const out = new Float64Array(4);
    icc.convert(0, 0, 0, out);
    expect(out[3]).toBeCloseTo(1, 2);
    icc.convert(255, 255, 255, out);
    expect(out[3]).toBeLessThan(0.01);
    expect(out[0]).toBe(0);
  });

  it("refuses what is not one", () => {
    expect(() => parseIcc(new Uint8Array(200))).toThrow("not an ICC profile");
    const broken = profile();
    new DataView(broken.buffer).setUint32(140, 999999);
    expect(() => parseIcc(broken)).toThrow("outside the file");
    expect(() => parseIcc(profile().slice(0, 250))).toThrow("cannot be used");
  });

  it("writes a PDF that carries the profile", async () => {
    const icc = parseIcc(profile());
    const bytes = writePrintPdf([page()], fonts, {
      ink: { convert: icc.convert, profile: icc.bytes, overprintBlack: true },
    });
    expect(Buffer.from(bytes).toString("latin1")).toContain("/ICCBased");
    await operators(bytes);
  });
});

const xml = (text: string) => {
  const { window } = new JSDOM("");
  const parsed = new window.DOMParser().parseFromString(text, "application/xml");
  expect(parsed.getElementsByTagName("parsererror")).toHaveLength(0);
  return parsed;
};

it("PPTX is a whole package with real text", () => {
  const png = writePng({ width: 2, height: 2, data: new Uint8Array(16).fill(200) });
  const colour = { hex: "112233", alpha: 0.5 };
  const run = {
    text: 'Tom & "Jo" <3\u0001',
    font: "Geist",
    size: 48,
    colour,
    bold: true,
    href: "https://example.com/?a=1&b=2",
  };
  const bytes = writePptx(
    [
      {
        width: 1920,
        height: 1080,
        background: { hex: "FFFFFF", alpha: 1 },
        items: [
          {
            kind: "shape",
            name: "Card",
            shape: "roundRect",
            radius: 20,
            x: 10,
            y: 10,
            width: 300,
            height: 200,
            fill: {
              type: "linear",
              angle: 180,
              stops: [
                { at: 0, colour },
                { at: 1, colour },
              ],
            },
            line: { colour, width: 2 },
          },
          {
            kind: "text",
            name: "Title <&>",
            x: 0,
            y: 0,
            width: 600,
            height: 100,
            paragraphs: [{ align: "center", lineHeight: 60, runs: [run] }],
          },
          {
            kind: "picture",
            name: "Photo",
            png,
            description: "A dot",
            x: 1,
            y: 1,
            width: 40,
            height: 40,
          },
        ],
      },
      { width: 1080, height: 1080, items: [] },
    ],
    "Deck",
  );
  const files = unzipSync(bytes);
  const text = (path: string) => new TextDecoder().decode(files[path]);
  for (const path of Object.keys(files)) {
    if (/\.(xml|rels)$/.test(path)) xml(text(path));
  }
  const slide = xml(text("ppt/slides/slide1.xml"));
  expect(slide.getElementsByTagName("a:t")[0]!.textContent).toBe('Tom & "Jo" <3');
  // Every relationship leads to a part that is there.
  for (const path of Object.keys(files).filter((p) => p.endsWith(".rels"))) {
    const base = path.replace("_rels/", "").replace(".rels", "");
    for (const rel of xml(text(path)).getElementsByTagName("Relationship")) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      const target = new URL(rel.getAttribute("Target")!, `file:///${base}`).pathname.slice(1);
      expect(files[target], `${path} -> ${target}`).toBeDefined();
    }
  }
  for (const part of xml(text("[Content_Types].xml")).getElementsByTagName("Override")) {
    expect(files[part.getAttribute("PartName")!.slice(1)]).toBeDefined();
  }
  expect(files["ppt/media/image1.png"]).toEqual(png);
  expect(text("ppt/presentation.xml")).toContain('<p:sldSz cx="18288000" cy="10287000"/>');
});

it("mail is strict XHTML with tables and inline styles only", () => {
  const type = {
    family: "Arial, sans-serif",
    size: 16,
    weight: 400,
    lineHeight: 24,
    colour: "#111111",
    align: "left" as const,
  };
  const html = writeEmail({
    title: "News & more",
    preview: "Read <this>",
    width: 600,
    background: "#eeeeee",
    body: "#ffffff",
    lang: "en",
    blocks: [
      {
        kind: "box",
        width: 600,
        direction: "row",
        gap: 16,
        box: { padding: [8, 8, 8, 8], background: "#fafafa" },
        children: [
          {
            kind: "text",
            tag: "p",
            width: 292,
            type,
            runs: [
              { text: "Hello\nthere", bold: true },
              { text: "link", href: "javascript:alert(1)" },
            ],
          },
          {
            kind: "image",
            width: 292,
            height: 100,
            src: "images/a.png",
            alt: 'A "cat"',
            href: "https://example.com",
          },
        ],
      },
      {
        kind: "button",
        width: 200,
        label: "Buy",
        href: "https://example.com/buy",
        type: { ...type, align: "center" },
        box: { background: "#000000", padding: [12, 24, 12, 24], radius: 6 },
      },
      { kind: "rule", width: 600, colour: "#cccccc", thickness: 1 },
    ],
  });
  const parsed = xml(html.replace(/<!DOCTYPE[^>]*>/, ""));
  expect(parsed.getElementsByTagName("table").length).toBeGreaterThan(3);
  expect(parsed.getElementsByTagName("style")).toHaveLength(0);
  expect(parsed.getElementsByTagName("script")).toHaveLength(0);
  expect(html).not.toContain("javascript:");
  expect(html).toContain('href="https://example.com/buy"');
});

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { CannotOpen, every, type GroupPart, type ImportedFile, type Part } from "../src/parts.ts";
import { NeedsPassword, openPdf, type PdfLibrary, type PdfOptions } from "../src/pdf/index.ts";
import { onePage, pdfOf } from "./make-pdf.ts";

const lib = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfLibrary;
const folder = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const asked: string[] = [];
const options: PdfOptions = {
  lib,
  data: async (kind, name) => {
    asked.push(`${kind}/${name}`);
    const from = kind === "cmaps" ? "cmaps" : "standard_fonts";
    return new Uint8Array(await readFile(join(folder, from, name)));
  },
  name: "Leaflet",
};
const objects = async (file: Uint8Array): Promise<ImportedFile> => {
  const pdf = await openPdf(file, options);
  try {
    return await pdf.read({ pages: pdf.pages.map((p) => p.number), as: "objects" });
  } finally {
    await pdf.close();
  }
};
const all = (f: ImportedFile) => f.pages.flatMap((p) => every(p.parts));
const of = <K extends Part["kind"]>(f: ImportedFile, kind: K) =>
  all(f).filter((p) => p.kind === kind) as Extract<Part, { kind: K }>[];
const shapes = (f: ImportedFile) => of(f, "vector").flatMap((p) => Object.values(p.asset.nodes));
const K = 96 / 72;

describe("a PDF as objects", () => {
  it("has pages of their real size and words that are words", async () => {
    const f = await objects(
      onePage("BT /F1 18 Tf 1 0 0 rg 30 150 Td (Hello world) Tj 0 -22 Td (second line) Tj ET"),
    );
    expect(f.pages[0]).toMatchObject({ width: 400, height: 267 });
    const [text, ...rest] = of(f, "text");
    expect(rest).toHaveLength(0);
    expect(text).toMatchObject({
      text: "Hello world\nsecond line",
      family: "Helvetica",
      weight: 700,
      color: "#FF0000",
    });
    expect(text?.size).toBeCloseTo(18 * K);
    expect(text?.box.x).toBeCloseTo(30 * K);
    expect(text?.baseline).toBeCloseTo((200 - 150) * K);
    // Widths of Helvetica Bold: 722 556 278 278 611 278 778 611 389 278 611.
    expect(text?.widths?.[0]).toBeCloseTo(5.39 * 18 * K, 0);
  });

  it("joins the pieces a line is written in, and keeps columns apart", async () => {
    const f = await objects(
      onePage(
        "BT /F1 10 Tf 20 100 Td [(W) 80 (or) -20 (ds) -300 (apart)] TJ 150 0 Td (Other) Tj ET",
      ),
    );
    expect(of(f, "text").map((t) => t.text)).toEqual(["Words apart", "Other"]);
  });

  it("keeps a list a list, and lets a paragraph flow", async () => {
    const list = await objects(
      onePage(
        "BT /F1 10 Tf 20 150 Td (1.) Tj 18 0 Td (Write it down) Tj -18 -14 Td (2.) Tj 18 0 Td (Try it with five people) Tj -18 -14 Td (3.) Tj 18 0 Td (Tell everybody) Tj ET",
      ),
    );
    const [text, ...rest] = of(list, "text");
    expect(rest).toEqual([]);
    expect(text?.text).toBe("1. Write it down\n2. Try it with five people\n3. Tell everybody");
    expect(text?.flows).toBeUndefined();
    const story = await objects(
      onePage(
        "BT /F1 10 Tf 20 150 Td (The market opens on a Friday in) Tj 0 -14 Td (the old hall, with pears and also) Tj 0 -14 Td (3. plums and a little music) Tj ET",
      ),
    );
    const [flowing] = of(story, "text");
    expect(flowing?.text).toBe(
      "The market opens on a Friday in the old hall, with pears and also 3. plums and a little music",
    );
    expect(flowing).toMatchObject({ flows: true, breaks: [32, 66] });
    expect(flowing?.widths).toHaveLength(3);
  });

  it("reads rectangles, outlines, dashes, holes and curves", async () => {
    const f = await objects(
      onePage(
        "0 0.5 0 rg 10 10 50 40 re f 2 w [4 2] 0 d 0 0 1 RG 100 20 m 150 60 l S 200 10 60 60 re 215 25 30 30 re f* 1 0 0 rg 0 0 0 RG [] 0 d 20 100 m 40 140 60 140 80 100 c h B",
      ),
    );
    const nodes = shapes(f);
    expect(nodes).toHaveLength(4);
    expect(nodes[0]?.fill).toMatch(/^#00(?:7F|80)00$/);
    expect(nodes[1]).toMatchObject({ fill: "none", stroke: "#0000FF" });
    expect(nodes[1]?.strokeDash?.[0]).toBeCloseTo(4 * K);
    expect(nodes[2]).toMatchObject({ fillRule: "evenodd" });
    expect(nodes[3]).toMatchObject({ fill: "#FF0000", stroke: "#000000" });
  });

  it("cuts shapes by the clip around them", async () => {
    const f = await objects(
      onePage("q 0 0 50 200 re W n 1 0 0 rg 20 50 100 20 re f Q 100 100 10 10 re f"),
    );
    const [cut] = all(f);
    expect(cut?.box.x).toBeCloseTo(20 * K, 1);
    expect(cut?.box.width).toBeCloseTo(30 * K, 1);
  });

  it("reads gradients, opacity and groups that are seen through", async () => {
    const f = await objects(
      onePage(
        "q 10 10 100 50 re W n /S1 sh Q /G1 gs 0 0 1 rg 150 10 40 40 re f /X1 Do",
        "/Shading << /S1 6 0 R >> /ExtGState << /G1 << /ca 0.5 >> >> /XObject << /X1 8 0 R >>",
        [
          "<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [10 0 110 0] /Extend [true true] /Function 7 0 R >>",
          "<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>",
          {
            dict: "/Type /XObject /Subtype /Form /BBox [0 0 300 200] /Group << /S /Transparency >>",
            stream: "1 0 0 rg 200 100 40 40 re f 0 1 0 rg 220 120 40 40 re f",
          },
        ],
      ),
    );
    const nodes = shapes(f);
    expect(nodes[0]?.fillGradient).toMatchObject({ type: "linear", angle: 90 });
    expect(nodes[0]?.fillGradient?.stops[0]).toMatchObject({ color: "#FF0000", at: 0 });
    expect(nodes[1]?.fill).toBe("#0000FF80");
    const group = f.pages[0]?.parts.at(-1);
    expect(group?.opacity).toBeCloseTo(0.5, 2);
    // Both in full colour: the group is seen through as a whole.
    expect(nodes.slice(2).map((n) => n.fill)).toEqual(["#FF0000", "#00FF00"]);
  });

  it("reads pictures with their see-through parts, the right way up", async () => {
    const f = await objects(
      onePage("q 60 0 0 40 20 30 cm /I1 Do Q", "/XObject << /I1 6 0 R >>", [
        {
          dict: "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 7 0 R",
          stream: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]),
        },
        {
          dict: "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8",
          stream: Uint8Array.from([255, 255, 255, 0]),
        },
      ]),
    );
    const [picture] = of(f, "picture");
    expect(picture?.box.x).toBeCloseTo(20 * K);
    expect(picture?.box.y).toBeCloseTo((200 - 70) * K);
    expect(picture).not.toHaveProperty("flipY");
    const pixels = f.pictures.get(picture?.picture ?? "");
    const rgba = pixels?.kind === "pixels" ? [...pixels.rgba] : [];
    expect(rgba.slice(0, 12)).toEqual([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
    expect(rgba[15]).toBe(0);
  });

  it("repeats a pattern inside its shape", async () => {
    const f = await objects(
      onePage("/Pattern cs /P1 scn 0 0 40 20 re f", "/Pattern << /P1 6 0 R >>", [
        {
          dict: "/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources << >>",
          stream: "1 0 0 rg 0 0 5 5 re f",
        },
      ]),
    );
    expect(shapes(f)).toHaveLength(8);
  });

  it("paints a colour mesh as a picture", async () => {
    const f = await objects(
      onePage("q 0 0 100 100 re W n /S1 sh Q", "/Shading << /S1 6 0 R >>", [
        {
          dict: "/ShadingType 4 /ColorSpace /DeviceRGB /BitsPerCoordinate 8 /BitsPerComponent 8 /BitsPerFlag 8 /Decode [0 100 0 100 0 1 0 1 0 1]",
          stream: Uint8Array.from([
            ...[0, 0, 0, 255, 0, 0],
            ...[0, 255, 0, 0, 255, 0],
            ...[0, 0, 255, 0, 0, 255],
          ]),
        },
      ]),
    );
    const p = f.pictures.get(of(f, "picture")[0]?.picture ?? "");
    if (p?.kind !== "pixels") throw new Error("no pixels");
    const at = (x: number, y: number) => [...p.rgba.subarray((y * p.width + x) * 4).slice(0, 4)];
    expect(at(2, p.height - 3)[0]).toBeGreaterThan(230);
    expect(at(p.width - 8, p.height - 3)[1]).toBeGreaterThan(220);
    expect(at(p.width - 3, 3)[3]).toBe(0);
  });

  it("turns pages that are turned in the file", async () => {
    const f = await objects(onePage("BT /F1 12 Tf 20 20 Td (Side) Tj ET", "", [], "/Rotate 90"));
    expect(f.pages[0]).toMatchObject({ width: 267, height: 400 });
    expect(of(f, "text")[0]?.rotate).toBe(90);
  });

  it("leaves hidden layers out and says so", async () => {
    const f = await objects(
      onePage(
        "/OC /L1 BDC 0 0 50 50 re f EMC 100 100 9 9 re f",
        "/Properties << /L1 6 0 R >>",
        ["<< /Type /OCG /Name (Notes) >>"],
        "",
        "/OCProperties << /OCGs [6 0 R] /D << /OFF [6 0 R] >> >>",
      ),
    );
    expect(shapes(f)).toHaveLength(1);
    expect(f.changes.dropped).toContain("Hidden layers were left out");
  });

  it("keeps invisible words of a scan, for searching", async () => {
    const f = await objects(onePage("BT 3 Tr /F1 12 Tf 20 20 Td (Scanned) Tj ET"));
    expect(of(f, "text")[0]).toMatchObject({ text: "Scanned", color: "transparent" });
  });
});

describe("a PDF as pictures", () => {
  it("draws each page at twice its size and lays the words over it", async () => {
    const sizes: number[][] = [];
    const unit = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const context = new Proxy(
      {},
      {
        get: (_, key) => {
          if (key === "canvas") return { width: 800, height: 533 };
          if (key === "getTransform") return () => ({ ...unit, inverse: () => unit });
          return () => undefined;
        },
        set: () => true,
      },
    );
    const pdf = await openPdf(onePage("BT /F1 18 Tf 30 150 Td (Hello world) Tj ET"), {
      ...options,
      paper: {
        create: (width, height) => {
          sizes.push([width, height]);
          return { canvas: { width, height }, context };
        },
        bytes: async () => new Uint8Array([1, 2, 3]),
      },
    });
    const f = await pdf.read({ pages: [1], as: "pictures" });
    await pdf.close();
    expect(sizes[0]).toEqual([800, 533]);
    const [picture, words] = f.pages[0]?.parts ?? [];
    expect(picture).toMatchObject({ kind: "picture", locked: true });
    expect(words).toMatchObject({ kind: "group", locked: true });
    expect((words as GroupPart).children[0]).toMatchObject({
      text: "Hello world",
      color: "transparent",
      family: "Helvetica",
    });
  });
});

interface Drawn {
  width: number;
  height: number;
  getContext(kind: "2d"): CanvasRenderingContext2D;
}
/** pdf.js brings a canvas for Node where there is one for the system. */
const canvas = (() => {
  try {
    return createRequire(join(folder, "package.json"))("@napi-rs/canvas") as {
      createCanvas(width: number, height: number): Drawn;
    };
  } catch {
    return null;
  }
})();
/** Keeps the pixels of each picture, four numbers for each. */
const drawing = () => {
  const made: { width: number; height: number; at(x: number, y: number): number[] }[] = [];
  const paper: PdfOptions["paper"] = {
    create: (width, height) => {
      const it = canvas?.createCanvas(width, height) as Drawn;
      return { canvas: it, context: it.getContext("2d") };
    },
    bytes: async (from) => {
      const { width, height } = from as Drawn;
      const { data } = (from as Drawn).getContext("2d").getImageData(0, 0, width, height);
      const at = (x: number, y: number) => {
        const o = 4 * (Math.floor(y * height) * width + Math.floor(x * width));
        return Array.from(data.subarray(o, o + 4));
      };
      made.push({ width, height, at });
      return new Uint8Array([made.length]);
    },
  };
  return { made, paper };
};

/** Two red squares behind a mask: the left half shows all, the right half a fifth. */
const masked = (content: string, mask = "1 g 50 50 50 100 re f 0.2 g 100 50 50 100 re f") =>
  onePage(content, "/ExtGState << /M 6 0 R /N << /SMask /None >> >>", [
    "<< /SMask << /S /Luminosity /G 7 0 R >> >>",
    {
      dict: "/Type /XObject /Subtype /Form /BBox [0 0 300 200] /Group << /S /Transparency /CS /DeviceGray >>",
      stream: mask,
    },
  ]);

describe.skipIf(!canvas)("masks of many tones", () => {
  const read = async (file: Uint8Array, as: "objects" | "pictures") => {
    const { made, paper } = drawing();
    const pdf = await openPdf(file, { ...options, paper });
    const f = await pdf.read({ pages: [1], as });
    await pdf.close();
    return { f, made };
  };
  const file = masked(
    "0 0 1 rg 0 0 300 20 re f q /M gs 1 0 0 rg 50 50 100 50 re f 50 110 100 40 re f Q BT /F1 18 Tf 200 100 Td (Words) Tj ET",
  );

  it("fade out what is painted through them, in the picture of a page", async () => {
    const { made } = await read(file, "pictures");
    expect(made[0]?.at(75 / 300, 125 / 200)).toEqual([255, 0, 0, 255]);
    const [r, g] = made[0]?.at(125 / 300, 125 / 200) ?? [];
    expect(r).toBe(255);
    expect(g).toBeGreaterThan(195);
    expect(g).toBeLessThan(213);
    // Outside the mask nothing is painted, and what is under it stays.
    expect(made[0]?.at(20 / 300, 100 / 200)).toEqual([255, 255, 255, 255]);
    expect(made[0]?.at(20 / 300, 190 / 200)).toEqual([0, 0, 255, 255]);
  });

  it("become one picture among the objects, and nothing else is in it", async () => {
    const { f, made } = await read(file, "objects");
    const parts = f.pages[0]?.parts ?? [];
    expect(parts.map((p) => p.kind)).toEqual(["vector", "picture", "text"]);
    const [, picture] = parts;
    expect(picture?.box.x).toBeCloseTo(50 * K, 0);
    expect(picture?.box.y).toBeCloseTo(50 * K, 0);
    expect(picture?.box.width).toBeCloseTo(100 * K, 0);
    expect(picture?.box.height).toBeCloseTo(100 * K, 0);
    expect(f.pictures.size).toBe(1);
    expect(made[0]?.at(0.25, 0.8)).toEqual([255, 0, 0, 255]);
    const faded = made[0]?.at(0.75, 0.8) ?? [];
    expect(faded[0]).toBe(255);
    expect(faded[3]).toBeGreaterThan(45);
    expect(faded[3]).toBeLessThan(57);
    // Between the two squares.
    expect(made[0]?.at(0.25, 0.46)?.[3]).toBe(0);
    expect(f.changes.changed).toContain("Parts that fade out became pictures");
    expect(f.changes.dropped).toEqual([]);
  });
});

describe("PDF files from strangers", () => {
  it("refuses what is no PDF, or a broken one, in plain words", async () => {
    const text = (s: string) => new TextEncoder().encode(s);
    await expect(openPdf(text("hello"), options)).rejects.toThrow("This file is not a PDF.");
    await expect(openPdf(text("%PDF-1.7\nrubbish"), options)).rejects.toThrow(CannotOpen);
  });

  it("asks for the password of a locked file", async () => {
    // Forty bit encryption with a key nobody has.
    const locked = pdfOf(
      [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [] /Count 0 >>",
        `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${"11".repeat(32)}> /U <${"22".repeat(32)}> >>`,
      ],
      `/Encrypt 3 0 R /ID [<${"33".repeat(16)}> <${"33".repeat(16)}>]`,
    );
    const first = await openPdf(locked, options).catch((e) => e);
    expect(first).toBeInstanceOf(NeedsPassword);
    expect(first.wrong).toBe(false);
    const second = await openPdf(locked, { ...options, password: "guess" }).catch((e) => e);
    expect(second.wrong).toBe(true);
  });

  it("runs no script, opens no link and asks only for files of the app", async () => {
    asked.length = 0;
    const before = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (() => {
      fetched++;
      return Promise.reject(new Error("no network"));
    }) as typeof fetch;
    try {
      const f = await objects(
        onePage(
          "BT /F1 12 Tf 20 20 Td (Fine) Tj ET",
          "",
          ["<< /S /JavaScript /JS (globalThis.ranFromPdf = true;) >>"],
          "/AA << /O 6 0 R >> /Annots [<< /Type /Annot /Subtype /Link /Rect [0 0 50 50] /A << /S /URI /URI (https://example.org) >> >>]",
          "/OpenAction 6 0 R",
        ),
      );
      expect(of(f, "text")[0]?.text).toBe("Fine");
      expect(f.changes.dropped).toContain("Links were left out");
    } finally {
      globalThis.fetch = before;
    }
    expect((globalThis as { ranFromPdf?: boolean }).ranFromPdf).toBeUndefined();
    expect(fetched).toBe(0);
    expect(asked.every((a) => /^(?:fonts|cmaps)\/[\w-]+\.\w+$/.test(a))).toBe(true);
  });

  it("stops at forms that draw themselves", async () => {
    const f = await objects(
      onePage("/X1 Do 0 0 9 9 re f", "/XObject << /X1 6 0 R >>", [
        {
          dict: "/Type /XObject /Subtype /Form /BBox [0 0 9 9] /Resources << /XObject << /X1 6 0 R >> >>",
          stream: "/X1 Do",
        },
      ]),
    ).catch((e) => e);
    if (f instanceof Error) expect(f).toBeInstanceOf(CannotOpen);
    else expect(shapes(f).length).toBeLessThan(5);
  });

  it("does not repeat a pattern without end", async () => {
    const f = await objects(
      onePage("/Pattern cs /P1 scn 0 0 300 200 re f", "/Pattern << /P1 6 0 R >>", [
        {
          dict: "/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 1 1] /XStep 0.001 /YStep 0.001 /Resources << >>",
          stream: "0 0 1 1 re f",
        },
      ]),
    );
    expect(shapes(f)).toHaveLength(1);
    expect(f.changes.changed.join()).toMatch(/pattern/);
  });

  it("refuses more shapes than a page can have", async () => {
    const many = Array.from({ length: 21_000 }, (_, i) => `${i % 290} ${i % 190} 1 1 re f`).join(
      "\n",
    );
    await expect(objects(onePage(many))).rejects.toThrow(/Open it as a picture/);
  }, 60_000);

  it("survives broken bytes in any place", async () => {
    const good = onePage(
      "q 0 0 100 100 re W n /S1 sh Q BT /F1 12 Tf 20 20 Td (Words) Tj ET 0 0 9 9 re B",
      "/Shading << /S1 6 0 R >>",
      [
        "<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [50 50 0 50 50 40] /Function 7 0 R >>",
        "<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>",
      ],
    );
    let seed = 11;
    const next = () => {
      seed = (seed * 16807) % 2147483647;
      return seed;
    };
    for (let i = 0; i < 80; i++) {
      const bad = good.slice();
      for (let k = 0; k < 5; k++) bad[10 + (next() % (bad.length - 10))] = next() % 256;
      const result = await objects(bad).catch((e) => e);
      if (result instanceof Error && !(result instanceof CannotOpen)) throw result;
    }
  }, 60_000);
});

import { fineOf } from "@rune/raster";
import type { Psd, Layer as PsdLayer } from "ag-psd";
import { writePsdUint8Array } from "ag-psd";
import { describe, expect, it } from "vitest";
import type { ImportedFile, Part, PicturePart, TextPart, VectorPart } from "../src/parts.ts";
import { CannotOpen, every } from "../src/parts.ts";
import { openPhotoshop } from "../src/psd.ts";

const flat = (width: number, height: number, [r, g, b, a = 255]: number[]) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r ?? 0, g ?? 0, b ?? 0, a], i);
  return { width, height, data };
};
const layer = (
  name: string,
  [x, y, w, h]: [number, number, number, number],
  colour: number[],
  more: PsdLayer = {},
): PsdLayer => ({
  name,
  left: x,
  top: y,
  right: x + w,
  bottom: y + h,
  imageData: flat(w, h, colour),
  ...more,
});
const file = (children: PsdLayer[], more: Partial<Psd> = {}) =>
  writePsdUint8Array(
    { width: 200, height: 100, children, imageData: flat(200, 100, [255, 255, 255]), ...more },
    { invalidateTextLayers: true, noBackground: true },
  );
const names = (parts: readonly Part[]): unknown[] =>
  parts.map((p) => (p.kind === "group" ? [p.name, names(p.children)] : p.name));
const find = (f: ImportedFile, name: string) =>
  f.pages.flatMap((p) => every(p.parts)).find((p) => p.name === name) as Part;
const pixel = (f: ImportedFile, part: Part, x: number, y: number) => {
  const p = f.pictures.get((part as PicturePart).picture);
  if (p?.kind !== "pixels") throw new Error("no pixels");
  const o = (y * p.width + x) * 4;
  return [...p.rgba.subarray(o, o + 4)];
};
const square = (x: number, y: number, s: number, operation = "combine") => ({
  open: false,
  operation,
  fillRule: "even-odd",
  knots: [
    [x, y],
    [x + s, y],
    [x + s, y + s],
    [x, y + s],
  ].map(([a, b]) => ({ linked: true, points: [a, b, a, b, a, b] })),
});

describe("openPhotoshop", () => {
  it("keeps layers, groups, order, places, opacity, blend modes and hidden ones", () => {
    const f = openPhotoshop(
      file([
        layer("Ground", [0, 0, 200, 100], [10, 20, 30]),
        {
          name: "Cards",
          opened: true,
          children: [
            layer("Left", [10, 10, 40, 20], [255, 0, 0], { opacity: 0.5 }),
            layer("Right", [60, 10, 40, 20], [0, 0, 255], { blendMode: "multiply", hidden: true }),
          ],
        },
      ]),
      { name: "Card" },
    );
    expect(f.pages).toHaveLength(1);
    expect(f.pages[0]).toMatchObject({ name: "Card", width: 200, height: 100 });
    expect(names(f.pages[0]?.parts ?? [])).toEqual(["Ground", ["Cards", ["Left", "Right"]]]);
    expect(find(f, "Left").box).toEqual({ x: 10, y: 10, width: 40, height: 20 });
    expect(find(f, "Left").opacity).toBeCloseTo(0.5, 1);
    expect(find(f, "Right")).toMatchObject({ blend: "multiply", hidden: true });
    expect(pixel(f, find(f, "Left"), 3, 3)).toEqual([255, 0, 0, 255]);
  });

  it("reads text as text with its font, size, colour, runs and place", () => {
    const f = openPhotoshop(
      file([
        {
          name: "Title",
          text: {
            text: "Good morning\rworld",
            transform: [1, 0, 0, 1, 20, 40],
            style: {
              font: { name: "Arial-BoldMT" },
              fontSize: 20,
              fillColor: { r: 200, g: 10, b: 10 },
              tracking: 50,
              leading: 30,
              autoLeading: false,
            },
            styleRuns: [
              { length: 13, style: {} },
              { length: 5, style: { fillColor: { r: 0, g: 0, b: 255 }, fontSize: 10 } },
            ],
            paragraphStyle: { justification: "center" },
          },
        },
      ]),
    );
    const text = find(f, "Title") as TextPart;
    expect(text).toMatchObject({
      kind: "text",
      text: "Good morning\nworld",
      family: "Arial",
      weight: 700,
      size: 20,
      color: "#C80A0A",
      align: "center",
      spacing: 0.05,
      lineHeight: 1.5,
    });
    expect(text.baseline).toBeCloseTo(40, 0);
    expect(text.box.x + text.box.width / 2).toBeCloseTo(20, 0);
    expect(text.runs).toEqual([{ start: 13, end: 18, color: "#0000FF", scale: 0.5 }]);
  });

  it("reads shapes as drawings, holes included", () => {
    const f = openPhotoshop(
      file([
        layer("Frame", [10, 10, 60, 60], [0, 128, 0], {
          vectorFill: { type: "color", color: { r: 0, g: 128, b: 0 } },
          vectorMask: { paths: [square(10, 10, 60), square(20, 20, 20, "subtract")] as never },
        }),
      ]),
    );
    const part = find(f, "Frame") as VectorPart;
    expect(part.kind).toBe("vector");
    expect(part.box.x).toBeCloseTo(10, 1);
    expect(part.box.width).toBeCloseTo(60, 1);
    const [node] = Object.values(part.asset.nodes);
    expect(node?.fill).toBe("#008000");
    expect((node as { d: string }).d.match(/M/g)).toHaveLength(2);
  });

  it("applies a mask and keeps the whole picture behind it", () => {
    const mask = { left: 0, top: 0, right: 20, bottom: 20, defaultColor: 0 };
    const f = openPhotoshop(
      file([
        layer("Photo", [0, 0, 40, 20], [9, 99, 199], {
          mask: { ...mask, imageData: flat(20, 20, [255, 255, 255]) },
        }),
      ]),
    );
    const part = find(f, "Photo");
    expect(pixel(f, part, 5, 5)[3]).toBe(255);
    expect(pixel(f, part, 30, 5)[3]).toBe(0);
    const kept = f.pictures.get((part as PicturePart).picture);
    expect(kept?.kind === "pixels" && kept.layers).toBeTruthy();
    expect(f.changes.kept.join()).toMatch(/Masks and adjustments of 1 picture/);
  });

  it("draws what is clipped to a layer inside it", () => {
    const f = openPhotoshop(
      file([
        layer("Base", [0, 0, 20, 20], [255, 0, 0]),
        layer("Over", [10, 0, 40, 20], [0, 255, 0], { clipping: true }),
      ]),
    );
    expect(names(f.pages[0]?.parts ?? [])).toEqual(["Base"]);
    const base = find(f, "Base");
    expect(base.box.width).toBe(20);
    expect(pixel(f, base, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixel(f, base, 15, 5)).toEqual([0, 255, 0, 255]);
  });

  it("applies an adjustment layer to all below it and not to what is above", () => {
    const f = openPhotoshop(
      file([
        layer("Below", [0, 0, 20, 20], [255, 0, 0]),
        { name: "Turn", adjustment: { type: "invert" } },
        layer("Above", [40, 0, 20, 20], [255, 0, 0]),
      ]),
    );
    expect(pixel(f, find(f, "Below"), 1, 1)).toEqual([0, 255, 255, 255]);
    expect(pixel(f, find(f, "Above"), 1, 1)).toEqual([255, 0, 0, 255]);
  });

  it("makes each artboard a page and keeps what lies outside", () => {
    const board = (name: string, x: number): PsdLayer => ({
      name,
      artboard: { rect: { top: 0, left: x, bottom: 80, right: x + 90 }, backgroundType: 1 },
      children: [layer(`${name} box`, [x + 5, 5, 10, 10], [1, 2, 3])],
    });
    const f = openPhotoshop(
      file([layer("Loose", [95, 0, 4, 4], [0, 0, 0]), board("One", 0), board("Two", 100)]),
    );
    expect(f.pages.map((p) => [p.name, p.width, p.height])).toEqual([
      ["One", 90, 80],
      ["Two", 90, 80],
      ["Outside the artboards", 200, 100],
    ]);
    expect(find(f, "Two box").box).toMatchObject({ x: 5, y: 5 });
  });

  it("keeps a shadow and names the effects it cannot keep", () => {
    const f = openPhotoshop(
      file([
        layer("Badge", [0, 0, 20, 20], [255, 0, 0], {
          effects: {
            dropShadow: [
              {
                enabled: true,
                angle: 90,
                distance: { units: "Pixels", value: 6 },
                size: { units: "Pixels", value: 8 },
                color: { r: 0, g: 0, b: 0 },
                opacity: 0.5,
                blendMode: "multiply",
              },
            ],
            bevel: { enabled: true, size: { units: "Pixels", value: 4 } },
          },
        }),
      ]),
    );
    const { shadow } = find(f, "Badge");
    expect(shadow).toMatchObject({ blur: 8, y: 6 });
    expect(shadow?.x).toBeCloseTo(0);
    expect(f.changes.dropped).toContain("Bevels were left out: Badge");
  });

  it("names a blend mode the page cannot do", () => {
    const f = openPhotoshop(
      file([layer("Light", [0, 0, 9, 9], [9, 9, 9], { blendMode: "vivid light" })]),
    );
    expect(find(f, "Light").blend).toBe("hard-light");
    expect(f.changes.changed.join()).toContain("vivid light");
  });
});

describe("Photoshop files from strangers", () => {
  const good = file([
    { name: "Group", children: [layer("A", [0, 0, 50, 50], [1, 2, 3])] },
    layer("B", [5, 5, 20, 20], [4, 5, 6]),
  ]);
  const survives = (bytes: Uint8Array) => {
    try {
      openPhotoshop(bytes);
    } catch (error) {
      if (!(error instanceof CannotOpen)) throw error;
    }
  };
  it("keeps the 16 bits of a picture for the photo editor", () => {
    const data = Uint16Array.from({ length: 20 * 20 * 4 }, (_, i) =>
      i % 4 === 3 ? 65535 : 5000 + i,
    );
    const deep = { width: 20, height: 20, data } as unknown as PsdLayer["imageData"];
    const f = openPhotoshop(
      writePsdUint8Array(
        {
          width: 20,
          height: 20,
          bitsPerChannel: 16,
          children: [{ name: "Deep", left: 0, top: 0, right: 20, bottom: 20, imageData: deep }],
          imageData: deep,
        } as Psd,
        { noBackground: true },
      ),
      { name: "Deep" },
    );
    const p = f.pictures.get((find(f, "Deep") as PicturePart).picture);
    if (p?.kind !== "pixels" || !p.layers) throw new Error("no layers");
    const [l] = Object.values(p.layers.picture.layers);
    const [tile] = l?.kind === "pixels" ? [...l.surface.tiles.values()] : [];
    const fine = tile && fineOf(tile);
    expect(fine && [...fine.subarray(0, 3)]).toEqual([5000, 5001, 5002]);
    expect(p.rgba[0]).toBe(Math.round(5000 / 257));
    expect(f.changes.changed.join()).toContain("all 16");
    expect(f.changes.kept.join()).not.toContain("Masks");
  });

  it("refuses other files, empty ones and ones cut off anywhere", () => {
    expect(() => openPhotoshop(new Uint8Array(0))).toThrow(CannotOpen);
    const other = new TextEncoder().encode("%PDF-1.7 not a psd at all");
    expect(() => openPhotoshop(other)).toThrow(CannotOpen);
    for (let n = 1; n < good.length; n += Math.ceil(good.length / 60)) survives(good.slice(0, n));
  });
  it("refuses sizes no computer can hold", () => {
    const huge = good.slice();
    new DataView(huge.buffer).setUint32(14, 300_000);
    new DataView(huge.buffer).setUint32(18, 300_000);
    expect(() => openPhotoshop(huge)).toThrow(CannotOpen);
  });
  it("survives broken bytes in any place", () => {
    let seed = 7;
    const next = () => {
      seed = (seed * 16807) % 2147483647;
      return seed;
    };
    for (let i = 0; i < 150; i++) {
      const bad = good.slice();
      for (let k = 0; k < 6; k++) bad[26 + (next() % (bad.length - 26))] = next() % 256;
      survives(bad);
    }
  }, 60_000);
});

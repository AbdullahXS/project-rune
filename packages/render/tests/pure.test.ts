import { LAYER_BLEND_MODES, type Vec2 } from "@rune/document";
import type { FrameLayer } from "@rune/motion";
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { blendColor, composite, type Rgb } from "../src/blend.ts";
import { curveFunction, curveTable } from "../src/curves.ts";
import { kernel } from "../src/effects/gaussian.ts";
import { crc32, encodePng } from "../src/export/png.ts";
import { rgbToI420 } from "../src/export/yuv.ts";
import { outlineBounds, roundedPolygon, shapeOutline, trimSubpath } from "../src/geometry.ts";
import { sampleCount, shutterTimes } from "../src/motion-blur.ts";
import { sharedScales } from "../src/sources/sources.ts";
import { placeLines, wrapText } from "../src/text.ts";
import { steadyWiggle } from "../src/wiggle.ts";

const shape = (over: object) =>
  ({
    type: "shape",
    shape: "rect",
    size: [100, 100],
    radius: 0,
    points: 5,
    inner: 0.5,
    ...over,
  }) as never;

describe("outlines", () => {
  const square = shapeOutline(shape({}));
  const ends = (paths: ReturnType<typeof trimSubpath>) =>
    paths.map((p) => [p.segments[0]?.[0], p.segments.at(-1)?.[3]]);

  it("measures a trim by length, clockwise from the start", () => {
    const [piece] = trimSubpath(square, { start: 0, end: 0.25, offset: 0 });
    expect(piece?.segments).toHaveLength(1);
    expect(ends([piece as never])[0]?.[1]?.[0]).toBeCloseTo(50, 3);
  });

  it("wraps around a closed outline as one piece", () => {
    const paths = trimSubpath(square, { start: 0, end: 0.5, offset: 0.75 });
    expect(paths).toHaveLength(1);
    const [[from, to]] = ends(paths) as [[Vec2, Vec2]];
    expect(from[0]).toBeCloseTo(-50, 3);
    expect(from[1]).toBeCloseTo(50, 3);
    expect(to[0]).toBeCloseTo(50, 3);
    expect(to[1]).toBeCloseTo(-50, 3);
  });

  it("splits an open line in two when the offset wraps it, and takes negative offsets", () => {
    const open = shapeOutline(
      shape({ shape: "path", path: { closed: false, points: [{ p: [0, 0] }, { p: [100, 0] }] } }),
    );
    const paths = trimSubpath(open, { start: 0, end: 0.5, offset: -0.25 });
    expect(paths).toHaveLength(2);
    expect(paths[0]?.segments[0]?.[0][0]).toBeCloseTo(75, 3);
    expect(paths[1]?.segments.at(-1)?.[3][0]).toBeCloseTo(25, 3);
  });

  it("draws nothing, everything, or the same for swapped ends", () => {
    expect(trimSubpath(square, { start: 0.3, end: 0.3, offset: 2 })).toEqual([]);
    expect(trimSubpath(square, { start: 0, end: 1, offset: 0.4 })).toEqual([square]);
    expect(trimSubpath(square, { start: 0.6, end: 0.2, offset: 0 })).toEqual(
      trimSubpath(square, { start: 0.2, end: 0.6, offset: 0 }),
    );
  });

  it("keeps every shape inside its size", () => {
    for (const kind of ["rect", "ellipse", "polygon", "star"]) {
      const box = outlineBounds([shapeOutline(shape({ shape: kind, radius: 12, points: 6 }))]);
      expect(box.width, kind).toBeLessThanOrEqual(100.001);
      expect(box.height, kind).toBeLessThanOrEqual(100.001);
    }
    const huge = roundedPolygon(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      1000,
    );
    expect(outlineBounds([huge])).toMatchObject({ x: 0, y: 0, width: 10, height: 10 });
    expect(shapeOutline(shape({ size: [0, 40] })).segments).toEqual([]);
  });
});

describe("text", () => {
  const measure = (s: string) => s.length * 10;

  it("wraps at spaces and hyphens and breaks words that cannot fit", () => {
    expect(wrapText("one two three", 70, measure)).toEqual(["one two", "three"]);
    expect(wrapText("well-made", 50, measure)).toEqual(["well-", "made"]);
    expect(wrapText("abcdefgh", 30, measure)).toEqual(["abc", "def", "gh"]);
    expect(wrapText("a\n\nb", 100, measure)).toEqual(["a", "", "b"]);
    expect(wrapText("a long line", undefined, measure)).toEqual(["a long line"]);
    expect(wrapText("日本語の文章", 30, measure)).toEqual(["日本語", "の文章"]);
  });

  it("aligns around zero, or inside the box", () => {
    const content = { size: 10, leading: 1.5, align: "center" as const };
    expect(placeLines(content, ["ab", "abcd"], measure)).toMatchObject([
      { x: -10, y: 0 },
      { x: -20, y: 15 },
    ]);
    expect(placeLines({ ...content, width: 100 }, ["ab"], measure)[0]?.x).toBe(40);
    expect(placeLines({ ...content, align: "right" }, ["ab"], measure)[0]?.x).toBe(-20);
  });
});

describe("blending", () => {
  it("has a formula for every mode", () => {
    for (const mode of LAYER_BLEND_MODES) {
      const out = blendColor(mode, [0.2, 0.5, 0.9], [0.7, 0.4, 0.1]);
      expect(
        out.every((v) => v >= -1e-9 && v <= 1 + 1e-9),
        mode,
      ).toBe(true);
    }
  });

  it("matches known values", () => {
    const b: Rgb = [0.25, 0.5, 0.75];
    expect(blendColor("multiply", b, [0.5, 0.5, 0.5])).toEqual([0.125, 0.25, 0.375]);
    expect(blendColor("difference", b, [1, 1, 1])).toEqual([0.75, 0.5, 0.25]);
    expect(blendColor("overlay", b, [0.5, 0.5, 0.5])).toEqual(b);
    expect(blendColor("color-dodge", [0, 0.5, 1], [1, 0.5, 0])).toEqual([0, 1, 1]);
    expect(composite("screen", [0, 0, 0, 0], [0.3, 0.6, 0.9, 0.5])).toEqual([0.3, 0.6, 0.9, 0.5]);
  });
});

describe("motion blur", () => {
  const probes = (travel: number): Vec2[][] => [[[0, 0]], [[travel / 2, 0]], [[travel, 0]]];

  it("takes about one sample per pixel travelled, up to the limit", () => {
    expect(sampleCount(probes(0.2), 64)).toBe(1);
    expect(sampleCount(probes(20), 64)).toBe(21);
    expect(sampleCount(probes(500), 64)).toBe(64);
    expect(sampleCount(probes(500), 0)).toBe(1);
    expect(sampleCount(probes(0), 64, true)).toBe(8);
  });

  it("spreads the moments evenly around the frame time", () => {
    expect(shutterTimes(1, 0.4, 4)).toEqual([0.85, 0.95, 1.05, 1.15].map((t) => expect.closeTo(t)));
  });
});

describe("tables and files", () => {
  it("draws monotone curves without overshoot", () => {
    const f = curveFunction([
      [0, 0],
      [0.4, 0.8],
      [0.5, 0.8],
      [1, 1],
    ]);
    expect(f(0.45)).toBeCloseTo(0.8, 6);
    for (let i = 0; i < 100; i++)
      expect(f((i + 1) / 100)).toBeGreaterThanOrEqual(f(i / 100) - 1e-9);
    const line: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    const table = curveTable(line, line, line, line);
    expect(table[4 * 1023]).toBeCloseTo(1, 6);
  });

  it("keeps a gaussian kernel summing to one", () => {
    for (const sigma of [0.3, 1, 3, 6]) {
      const k = kernel(sigma);
      const sum = k.weights.slice(0, k.pairs).reduce((s, w) => s + 2 * w, k.center);
      expect(sum).toBeCloseTo(1, 5);
    }
  });

  it("writes a PNG with exact straight-alpha pixels", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const pixels = Uint8Array.from([200, 100, 50, 1, 0, 0, 0, 0, 1, 2, 3, 4, 250, 251, 252, 253]);
    const png = encodePng(pixels, 2, 2);
    const view = new DataView(png.buffer);
    let at = 8;
    let data: Uint8Array = new Uint8Array();
    while (at < png.length) {
      const length = view.getUint32(at);
      if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === "IDAT") {
        data = unzlibSync(png.subarray(at + 8, at + 8 + length));
      }
      at += length + 12;
    }
    // Undo the Paeth filter.
    const out = new Uint8Array(16);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 8; x++) {
        const i = y * 8 + x;
        const a = x >= 4 ? (out[i - 4] as number) : 0;
        const b = y ? (out[i - 8] as number) : 0;
        const c = x >= 4 && y ? (out[i - 12] as number) : 0;
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        const guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        out[i] = (data[y * 9 + 1 + x] as number) + guess;
      }
    }
    expect([...out]).toEqual([...pixels]);
  });

  it("converts to BT.709 limited range and refuses odd sizes", () => {
    const solid = (r: number, g: number, b: number) =>
      rgbToI420(new Float32Array([r, g, b, 1, r, g, b, 1, r, g, b, 1, r, g, b, 1]), 2, 2);
    expect([...solid(0, 0, 0)]).toEqual([16, 16, 16, 16, 128, 128]);
    expect([...solid(1, 1, 1)]).toEqual([235, 235, 235, 235, 128, 128]);
    const red = solid(1, 0, 0);
    expect(Math.abs((red[0] as number) - 63)).toBeLessThanOrEqual(1);
    expect(Math.abs((red[4] as number) - 102)).toBeLessThanOrEqual(1);
    expect(red[5]).toBe(240);
    expect(() => rgbToI420(new Float32Array(12), 3, 1)).toThrow();
  });
});

describe("copies of a shape", () => {
  it("share a drawing down to half its size", () => {
    expect(sharedScales([1, 1.19, 2, 0, 0.9])).toEqual([2, 2, 2, 0, 0.9]);
    expect(sharedScales([])).toEqual([]);
    expect(sharedScales([4, 1, 2])).toEqual([4, 1, 4]);
  });
});

describe("an outline alive within motion blur", () => {
  const layer = (evolution: number, scale = 1) =>
    ({
      id: "a",
      matrix: [scale, 0, 0, scale, 0, 0],
      content: { type: "shape", wiggle: { size: 16, detail: 9, evolution, seed: 1 } },
    }) as unknown as FrameLayer;
  const evolution = (l: FrameLayer) =>
    l.content.type === "shape" ? (l.content.wiggle?.evolution as number) : Number.NaN;

  it("uses a few outlines, close to the exact ones, while the layer zooms", () => {
    const exact = Array.from({ length: 48 }, (_, i) => 3 + (i / 47 - 0.5) * 0.04);
    const used = exact.map((e, i) => evolution(steadyWiggle(layer(3, 2), layer(e, 2 + i / 48), 1)));
    expect(new Set(used).size).toBeLessThan(6);
    // Half a step of at most 0.75 pixels.
    used.forEach((u, i) => {
      expect(Math.abs(u - (exact[i] as number)) * 16 * 2 * 2).toBeLessThanOrEqual(0.376);
    });
  });

  it("leaves other layers and still outlines alone", () => {
    const l = layer(1);
    expect(steadyWiggle(undefined, l, 1)).toBe(l);
    expect(evolution(steadyWiggle(l, l, 1))).toBe(1);
  });
});

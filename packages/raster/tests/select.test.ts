import { describe, expect, it } from "vitest";
import { Editor, picture, pixelLayer, readRect } from "../src/index.ts";
import {
  combine,
  everything,
  expand,
  feather,
  invert,
  outline,
  refine,
  smooth,
} from "../src/select/ops.ts";
import { ellipse, polygon, rectangle } from "../src/select/shapes.ts";
import { minCut } from "../src/select/subject.ts";
import { contentBounds, fromPixels, readPixel, type Surface } from "../src/surface.ts";
import { drawn, layerOf, mulberry, pictureOf } from "./helpers.ts";

const F = { x: 0, y: 0, width: 600, height: 400 };
const sum = (s: Surface) => readRect(s, F).reduce((a, v) => a + v, 0) / 255;
const v = (s: Surface | null, x: number, y: number) => (s ? (readPixel(s, x, y)[0] as number) : 0);

describe("shapes", () => {
  it("have the area they should", () => {
    expect(sum(rectangle({ x: 10, y: 20, width: 100, height: 50 }, F))).toBe(5000);
    expect(sum(ellipse({ x: 100, y: 100, width: 200, height: 100 }, F))).toBeCloseTo(
      Math.PI * 5000,
      -2,
    );
    const t = polygon(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 100 },
      ],
      F,
    );
    expect(Math.abs(sum(t) - 5000)).toBeLessThan(15);
  });
  it("stay inside the picture", () => {
    expect(sum(rectangle({ x: -50, y: -50, width: 100, height: 100 }, F))).toBe(2500);
    expect(sum(rectangle({ x: 700, y: 0, width: 100, height: 100 }, F))).toBe(0);
  });
});

describe("combining and changing", () => {
  const a = rectangle({ x: 0, y: 0, width: 300, height: 100 }, F);
  const b = rectangle({ x: 200, y: 0, width: 300, height: 100 }, F);
  it("adds, subtracts, intersects and inverts", () => {
    expect(sum(combine(a, b, "add"))).toBe(50000);
    expect(sum(combine(a, b, "subtract"))).toBe(20000);
    expect(sum(combine(a, b, "intersect"))).toBe(10000);
    expect(sum(combine(null, b, "subtract"))).toBe(0);
    expect(sum(invert(a, F))).toBe(240000 - 30000);
    expect(sum(everything(F))).toBe(240000);
  });
  it("grows and shrinks by the distance asked for", () => {
    const r = rectangle({ x: 250, y: 250, width: 20, height: 20 }, F);
    const big = expand(r, F, 10);
    expect(v(big, 241, 260)).toBe(255);
    expect(v(big, 239, 260)).toBeLessThan(128);
    // Corners become round: 7 across and 7 down is within 10, 8 and 8 is not.
    expect(v(big, 243, 243)).toBeGreaterThan(128);
    expect(v(big, 241, 241)).toBeLessThan(128);
    const small = expand(r, F, -5);
    expect(contentBounds(small)).toEqual({ x: 255, y: 255, width: 10, height: 10 });
  });
  it("feathers evenly and across tiles", () => {
    const r = rectangle({ x: 100, y: 100, width: 300, height: 200 }, F);
    const soft = feather(r, F, 10);
    expect(Math.abs(v(soft, 100, 200) - 132)).toBeLessThan(6);
    expect(v(soft, 250, 200)).toBe(255);
    expect(Math.abs(sum(soft) - sum(r))).toBeLessThan(60);
    // The picture's own edge is not an edge of the selection.
    expect(v(feather(everything(F), F, 20), 0, 0)).toBe(255);
  });
  it("smooths away a spike", () => {
    const spiky = combine(
      rectangle({ x: 100, y: 100, width: 200, height: 200 }, F),
      rectangle({ x: 300, y: 200, width: 30, height: 2 }, F),
      "add",
    );
    const out = smooth(spiky, F, 6);
    expect(v(out, 320, 200)).toBe(0);
    expect(v(out, 200, 200)).toBe(255);
  });
  it("outlines a rectangle with four lines", () => {
    const px = readRect(rectangle({ x: 2, y: 3, width: 4, height: 2 }, F), {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
    const lines = [...outline(px, 10, 10)];
    expect(lines).toHaveLength(16);
    expect(lines).toEqual(expect.arrayContaining([2, 3, 6, 5]));
  });
  it("refine finds a soft edge again", () => {
    // A blurred disc on a blue ground, selected with a rough polygon.
    const inside = (x: number, y: number) =>
      Math.max(0, Math.min(1, (80 - Math.hypot(x - 300, y - 200)) / 8 + 0.5));
    const px = drawn(600, 400, (x, y) => {
      const t = inside(x, y);
      return [30 + 200 * t, 60 + 100 * t, 200 - 150 * t];
    });
    const rough = ellipse({ x: 214, y: 126, width: 170, height: 150 }, F);
    const fine = refine(rough, F, (r) => readRect(fromPixels(px, F, 4), r), {
      radius: 14,
      smooth: 0,
      feather: 0,
      contrast: 0,
      shift: 0,
    });
    let before = 0;
    let after = 0;
    for (let y = 110; y < 290; y++) {
      for (let x = 210; x < 390; x++) {
        before += Math.abs(v(rough, x, y) / 255 - inside(x, y));
        after += Math.abs(v(fine, x, y) / 255 - inside(x, y));
      }
    }
    expect(after).toBeLessThan(before * 0.35);
  });
});

describe("by colour", () => {
  const p = pictureOf(600, 400, (x, y) =>
    Math.hypot(x - 150, y - 200) < 60 || Math.hypot(x - 450, y - 200) < 60
      ? [220, 40, 40]
      : [40, 90 + (x % 7), 200],
  );
  const disc = Math.PI * 3600;
  it("wand takes one patch, or all alike", () => {
    const e = new Editor(p);
    const o = { how: "replace", tolerance: 20, contiguous: true, all: true } as const;
    e.wand({ x: 150, y: 200 }, o);
    expect(Math.abs(sum(e.picture.selection as Surface) - disc)).toBeLessThan(80);
    expect(v(e.picture.selection, 450, 200)).toBe(0);
    e.wand({ x: 150, y: 200 }, { ...o, contiguous: false });
    expect(v(e.picture.selection, 450, 200)).toBe(255);
    e.wand({ x: 10, y: 10 }, { ...o, tolerance: 2 });
    expect(sum(e.picture.selection as Surface)).toBeLessThan(150000);
  });
  it("colour range fades with the distance", () => {
    const e = new Editor(p);
    e.selectColours([[220, 40, 40]], 40, { how: "replace", all: true });
    expect(v(e.picture.selection, 450, 200)).toBe(255);
    expect(v(e.picture.selection, 300, 20)).toBe(0);
  });
  it("traces along an edge", () => {
    const e = new Editor(p);
    const path = e.trace({ x: 91, y: 200 }, { x: 150, y: 141 }, 0);
    expect(path.length).toBeGreaterThan(40);
    const off = path.slice(5, -5).map((q) => Math.abs(Math.hypot(q.x - 150, q.y - 200) - 60));
    expect(Math.max(...off)).toBeLessThan(3);
  });
});

describe("subject", () => {
  it("minimum cut separates two seeds at the weakest link", () => {
    const source = Float32Array.from([10, 0, 0, 0, 0, 0]);
    const sink = Float32Array.from([0, 0, 0, 0, 0, 10]);
    const cut = minCut(6, 1, source, sink, (a, b) => (Math.min(a, b) === 3 ? 1 : 5));
    expect([...cut]).toEqual([1, 1, 1, 1, 0, 0]);
  });
  it("finds a textured thing on an uneven ground", () => {
    const next = mulberry(9);
    const is = (x: number, y: number) => ((x - 330) / 110) ** 2 + ((y - 220) / 140) ** 2 < 1;
    const e = new Editor(
      pictureOf(600, 400, (x, y) => {
        const n = (next() - 0.5) * 30;
        return is(x, y)
          ? [190 + n, 120 + ((x >> 3) % 2) * 40 + n, 60 + n]
          : [90 + x / 12 + n, 140 + y / 10 + n, 170 + n];
      }),
    );
    e.selectSubject();
    const s = readRect(e.picture.selection as Surface, F);
    let both = 0;
    let either = 0;
    for (let i = 0; i < s.length; i++) {
      const on = (s[i] as number) > 127;
      const want = is(i % 600, Math.floor(i / 600));
      if (on && want) both++;
      if (on || want) either++;
    }
    expect(both / either).toBeGreaterThan(0.93);
  });
  it("says so when there is nothing", () => {
    const e = new Editor(picture(300, 200, [pixelLayer("Empty")]));
    expect(() => e.selectSubject()).toThrow(/subject/);
  });
});

describe("selection and mask", () => {
  it("go both ways", () => {
    const e = new Editor(picture(600, 400, [layerOf(600, 400, () => [255, 0, 0])]));
    e.selectShape("rectangle", { x: 100, y: 100, width: 50, height: 50 }, { how: "replace" });
    e.addMask("selection");
    expect(e.render({ x: 110, y: 110, width: 1, height: 1 }, 0)[3]).toBe(255);
    expect(e.render({ x: 10, y: 10, width: 1, height: 1 }, 0)[3]).toBe(0);
    e.selectNone();
    e.setMask("invert");
    e.selectLayer(e.active, "mask", { how: "replace" });
    expect(sum(e.picture.selection as Surface)).toBe(240000 - 2500);
  });
});

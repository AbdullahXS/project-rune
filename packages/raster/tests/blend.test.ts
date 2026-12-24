import { LAYER_BLEND_MODES } from "@rune/document";
import { composite } from "@rune/render/blend";
import { describe, expect, it } from "vitest";
import { blendInto } from "../src/blend.ts";
import { Editor, neutral } from "../src/index.ts";
import {
  adjustLayer,
  BLEND_MODES,
  groupLayer,
  type Layer,
  picture,
  pixelLayer,
} from "../src/model.ts";
import { fromPixels } from "../src/surface.ts";
import { layerOf, mulberry, one } from "./helpers.ts";

const at = { opacity: 1, mask: null, x: 0, y: 0, width: 1 };

describe("blending", () => {
  it("has the usual 27 modes", () => expect(new Set(BLEND_MODES).size).toBe(27));

  it.each(LAYER_BLEND_MODES)("%s matches the renderer's formula", (mode) => {
    const next = mulberry(7);
    for (let i = 0; i < 300; i++) {
      const v = () => (next() < 0.15 ? Math.round(next()) : next());
      const b = [v(), v(), v(), v()] as [number, number, number, number];
      const s = [v(), v(), v(), v()] as [number, number, number, number];
      const dst = Float32Array.from(b);
      blendInto(dst, Float32Array.from(s), { ...at, mode });
      const want = composite(mode, b, s);
      if (want[3] < 1e-3 || mode === "hard-mix") continue;
      for (let c = 0; c < 4; c++) expect(dst[c]).toBeCloseTo(want[c] as number, 3);
    }
  });

  it("darker and lighter colour take a whole pixel, not channels", () => {
    const red = [1, 0, 0, 1];
    const blue = [0, 0, 1, 1];
    const dark = Float32Array.from(red);
    blendInto(dark, Float32Array.from(blue), { ...at, mode: "darker-color" });
    expect([...dark]).toEqual(blue);
    const light = Float32Array.from(red);
    blendInto(light, Float32Array.from(blue), { ...at, mode: "lighter-color" });
    expect([...light]).toEqual(red);
  });

  it("dissolve shows whole pixels in proportion to the opacity", () => {
    const n = 100;
    const dst = new Float32Array(n * n * 4).fill(1);
    const src = new Float32Array(n * n * 4);
    for (let i = 3; i < src.length; i += 4) src[i] = 0.3;
    blendInto(dst, src, { ...at, mode: "dissolve", width: n });
    const black = dst.filter((v, i) => i % 4 === 0 && v === 0).length;
    expect(black / (n * n)).toBeCloseTo(0.3, 1);
    expect(dst.every((v) => v === 0 || v === 1)).toBe(true);
  });
});

const flat = (rgba: readonly number[], name?: string) => layerOf(8, 8, () => rgba, name);
const show = (layers: Layer[], root: string[]) => {
  const p = { ...picture(8, 8, layers), root };
  return [...new Editor(p).render(one(3, 3), 0)];
};

describe("layers", () => {
  it("applies opacity and masks", () => {
    const base = flat([0, 0, 0]);
    const top = { ...flat([200, 100, 50]), opacity: 0.5 };
    expect(show([base, top], [base.id, top.id])).toEqual([100, 50, 25, 255]);
    const half = fromPixels(
      new Uint8ClampedArray(64).fill(51),
      { x: 0, y: 0, width: 8, height: 8 },
      1,
    );
    const masked = { ...flat([200, 100, 50]), mask: { surface: half, x: 0, y: 0, on: true } };
    expect(show([base, masked], [base.id, masked.id])).toEqual([40, 20, 10, 255]);
    const off = { ...masked, mask: { ...masked.mask, on: false } };
    expect(show([base, off], [base.id, off.id])).toEqual([200, 100, 50, 255]);
  });

  it("clips a layer to the one below", () => {
    const base = flat([0, 0, 255]);
    const shape = layerOf(8, 8, (x) => (x < 4 ? [0, 255, 0] : [0, 0, 0, 0]));
    const paint = { ...flat([255, 0, 0]), clipped: true };
    const p = { ...picture(8, 8, [base, shape, paint]), root: [base.id, shape.id, paint.id] };
    const e = new Editor(p);
    expect([...e.render(one(1, 1), 0)]).toEqual([255, 0, 0, 255]);
    expect([...e.render(one(6, 1), 0)]).toEqual([0, 0, 255, 255]);
  });

  it("keeps an isolated group's effects inside, and lets them through otherwise", () => {
    const base = flat([200, 200, 200]);
    const inner = flat([101, 1, 1]);
    const invert = adjustLayer("Invert", neutral("invert"));
    const g = { ...groupLayer("Group", [invert.id]), blend: "pass-through" as const };
    expect(show([base, invert, g], [base.id, g.id])).toEqual([55, 55, 55, 255]);
    expect(show([base, invert, { ...g, blend: "normal" }], [base.id, g.id])).toEqual([
      200, 200, 200, 255,
    ]);
    const both = {
      ...groupLayer("Group", [inner.id, invert.id]),
      blend: "normal" as const,
      opacity: 0.5,
    };
    expect(show([base, inner, invert, both], [base.id, both.id])).toEqual([177, 227, 227, 255]);
  });

  it("adjusts only what lies below, and by its opacity", () => {
    const base = flat([200, 100, 0]);
    const invert = { ...adjustLayer("Invert", neutral("invert")), opacity: 0.5 };
    const over = { ...pixelLayer("Empty") };
    expect(show([base, invert, over], [base.id, invert.id, over.id])).toEqual([128, 128, 128, 255]);
  });
});

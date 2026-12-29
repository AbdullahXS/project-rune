import { describe, expect, it } from "vitest";
import { openLayers, saveLayers } from "../src/file.ts";
import type { Effect } from "../src/filters/effect-types.ts";
import { Editor, fromPixels, type Picture, picture, pixelLayer } from "../src/index.ts";
import { readPsd, writePsd } from "../src/psd.ts";
import { effectsFromPsd, effectsToPsd } from "../src/psd-effects.ts";
import { drawn, one, pictureOf } from "./helpers.ts";

const SHADOW: Effect = {
  type: "shadow",
  on: true,
  color: "#000000",
  opacity: 1,
  angle: 180,
  distance: 10,
  size: 0,
};
const OUTLINE: Effect = {
  type: "outline",
  on: true,
  color: "#00ff00",
  opacity: 1,
  size: 4,
  position: "outside",
};
/** A red square from 30 to 60 on nothing. */
const square = (...filters: Effect[]): Picture => {
  const px = drawn(30, 30, () => [255, 0, 0]);
  const at = { x: 30, y: 30, width: 30, height: 30 };
  return picture(100, 100, [{ ...pixelLayer("Square", fromPixels(px, at, 4)), filters }]);
};
const at = (e: Editor, x: number, y: number) => [...e.render(one(x, y), 0)];

describe("effects of a layer", () => {
  it("cast a hard shadow away from the light, below the layer", () => {
    const e = new Editor(square(SHADOW));
    // The light comes from the left, so the shadow falls to the right.
    expect(at(e, 45, 45)).toEqual([255, 0, 0, 255]);
    expect(at(e, 65, 45)).toEqual([0, 0, 0, 255]);
    expect(at(e, 72, 45)[3]).toBe(0);
    expect(at(e, 25, 45)[3]).toBe(0);
    expect(at(e, 65, 28)[3]).toBe(0);
  });
  it("draw an outline of the width asked for on the side asked for", () => {
    const outside = new Editor(square(OUTLINE));
    expect(at(outside, 27, 45)).toEqual([0, 255, 0, 255]);
    expect(at(outside, 25, 45)[3]).toBe(0);
    expect(at(outside, 30, 45)).toEqual([255, 0, 0, 255]);
    // Round at the corners.
    expect(at(outside, 26, 26)[3]).toBeLessThan(40);
    const inside = new Editor(square({ ...OUTLINE, position: "inside" }));
    expect(at(inside, 29, 45)[3]).toBe(0);
    expect(at(inside, 33, 45)).toEqual([0, 255, 0, 255]);
    expect(at(inside, 34, 45)).toEqual([255, 0, 0, 255]);
    const centre = new Editor(square({ ...OUTLINE, position: "centre" }));
    expect(at(centre, 28, 45)).toEqual([0, 255, 0, 255]);
    expect(at(centre, 31, 45)).toEqual([0, 255, 0, 255]);
    expect(at(centre, 27, 45)[3]).toBe(0);
  });
  it("let a glow fade outwards", () => {
    const glow: Effect = { type: "glow", on: true, color: "#0000ff", opacity: 1, size: 12 };
    const e = new Editor(square(glow));
    const alphas = [61, 64, 68, 72, 85].map((x) => at(e, x, 45)[3] as number);
    expect(alphas[0]).toBeGreaterThan(200);
    for (let i = 1; i < alphas.length; i++) expect(alphas[i]).toBeLessThan(alphas[i - 1] as number);
    expect(alphas.at(-1)).toBe(0);
    expect(at(e, 64, 45).slice(0, 3)).toEqual([0, 0, 255]);
  });
  it("follow the mask, and stay out of the pixels", () => {
    const e = new Editor(square(OUTLINE));
    e.selectShape("rectangle", { x: 0, y: 0, width: 45, height: 100 }, { how: "replace" });
    e.addMask("selection");
    e.selectNone();
    // The mask cuts at 45, and the outline runs along the cut.
    expect(at(e, 47, 45)).toEqual([0, 255, 0, 255]);
    expect(at(e, 52, 45)[3]).toBe(0);
    // Made permanent it looks the same.
    const before = e.render(e.frame, 0);
    e.applyFilters(e.active);
    expect(e.picture.layers[e.active]).toMatchObject({ filters: [], mask: null });
    const after = e.render(e.frame, 0);
    let most = 0;
    for (let i = 3; i < before.length; i += 4)
      most = Math.max(most, Math.abs((before[i] as number) - (after[i] as number)));
    expect(most).toBeLessThanOrEqual(1);
  });
  it("draw the edge of a picture that fills everything inside only", () => {
    const e = new Editor(pictureOf(50, 50, () => [255, 0, 0]));
    e.setFilters(e.active, [{ ...OUTLINE, position: "inside" }]);
    expect(at(e, 1, 25)).toEqual([0, 255, 0, 255]);
    expect(at(e, 48, 25)).toEqual([0, 255, 0, 255]);
    expect(at(e, 25, 25)).toEqual([255, 0, 0, 255]);
  });
  it("look the same drawn whole and in pieces", () => {
    const e = new Editor(square({ ...SHADOW, size: 14, angle: 120 }, OUTLINE));
    const whole = e.render(e.frame, 0);
    const other = new Editor(e.picture);
    for (const [x, y] of [
      [62, 66],
      [58, 72],
      [27, 40],
    ] as const) {
      const i = (y * 100 + x) * 4;
      for (const [c, v] of at(other, x, y).entries())
        expect(Math.abs(v - (whole[i + c] as number))).toBeLessThanOrEqual(2);
    }
  });
  it("tell where a stroke changes them", () => {
    const e = new Editor(square(SHADOW));
    const told: unknown[] = [];
    e.onDirty = (rects) => told.push(rects);
    e.selectShape("rectangle", { x: 30, y: 30, width: 5, height: 5 }, { how: "replace" });
    told.length = 0;
    e.clear();
    const rects = told[0] as { x: number; width: number }[];
    expect(rects.some((r) => r.x + r.width >= 45)).toBe(true);
  });
});

describe("effects in files", () => {
  const list: Effect[] = [
    { ...SHADOW, color: "#203040", opacity: 0.5, angle: 120, distance: 8, size: 12 },
    { type: "glow", on: true, color: "#ffee00", opacity: 0.75, size: 20 },
    { ...OUTLINE, position: "centre" },
    { ...OUTLINE, on: false, size: 9 },
  ];
  it("survive the layers file and a Photoshop file", async () => {
    const e = new Editor(square(...list));
    const kept = await openLayers(await saveLayers(e.picture, e.active, null), null);
    expect(kept.ok && Object.values(kept.picture.layers)[0]).toMatchObject({ filters: list });
    const { bytes, notes } = writePsd(e.picture, e.reader);
    expect(notes).toEqual([]);
    const back = readPsd(bytes);
    const [layer] = Object.values(back.picture.layers);
    const filters = layer?.kind === "pixels" ? layer.filters : [];
    // One that is off is not read again.
    expect(filters.map((f) => f.type)).toEqual(["shadow", "glow", "outline"]);
    for (const [i, f] of filters.entries()) {
      const { opacity, ...rest } = list[i] as Effect;
      expect(f).toMatchObject(rest);
      expect((f as Effect).opacity).toBeCloseTo(opacity, 2);
    }
    expect(back.notes).toEqual([]);
    const a = e.render(e.frame, 0);
    const b = new Editor(back.picture).render(e.frame, 0);
    let most = 0;
    for (let i = 0; i < a.length; i++)
      most = Math.max(most, Math.abs((a[i] as number) - (b[i] as number)));
    expect(most).toBeLessThanOrEqual(2);
  });
  it("say what a Photoshop file has beyond them", () => {
    const read = effectsFromPsd(
      {
        dropShadow: [
          {
            enabled: true,
            color: { r: 255, g: 0, b: 0 },
            blendMode: "multiply",
            useGlobalLight: true,
          },
          { enabled: false },
        ],
        stroke: [{ enabled: true, fillType: "gradient" }],
        bevel: { enabled: false },
      },
      200,
    );
    expect(read).toMatchObject({ changed: true, dropped: true });
    expect(read.effects).toMatchObject([{ type: "shadow", color: "#ff0000", angle: -160 }]);
    expect(effectsFromPsd({ disabled: true, dropShadow: [{ enabled: true }] }).effects).toEqual([]);
    expect(effectsToPsd([])).toBeUndefined();
  });
});

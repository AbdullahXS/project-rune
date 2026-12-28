import { describe, expect, it } from "vitest";
import { boxBlur, cutOut, enlargeMask, refine } from "../src/matte.ts";
import type { Field } from "../src/pixels.ts";
import { bandError, hair, random } from "./scenes.ts";

const SCENES = {
  plain: { subject: [60, 40, 30], ground: [190, 200, 210], texture: 4 },
  lawn: { subject: [190, 150, 90], ground: [70, 110, 50], texture: 25 },
  busy: { subject: [60, 45, 35], ground: [150, 140, 130], texture: 45 },
  alike: { subject: [90, 80, 70], ground: [110, 100, 85], texture: 20 },
};
const SIZE = 320;

/** The usual better way: a guided filter (He 2010) with brightness as its guide. */
function guided(scene: ReturnType<typeof hair>): Float32Array {
  const { data } = scene.picture;
  const g = Float32Array.from(
    { length: SIZE * SIZE },
    (_, i) =>
      ((data[i * 4] as number) + (data[i * 4 + 1] as number) + (data[i * 4 + 2] as number)) / 765,
  );
  const p = Float32Array.from(enlargeMask(scene.mask, SIZE, SIZE).data, (v) => v / 255);
  const mean = (v: Float32Array) => boxBlur(v, SIZE, SIZE, 6);
  const mg = mean(g);
  const mp = mean(p);
  const gg = mean(g.map((v) => v * v));
  const gp = mean(g.map((v, i) => v * (p[i] as number)));
  const a = gp.map((v, i) => {
    const m = mg[i] as number;
    return (v - m * (mp[i] as number)) / ((gg[i] as number) - m * m + 1e-4);
  });
  const b = a.map((v, i) => (mp[i] as number) - v * (mg[i] as number));
  const ma = mean(a);
  const mb = mean(b);
  return g.map((v, i) => Math.max(0, Math.min(1, (ma[i] as number) * v + (mb[i] as number))));
}

describe("the edge at full size", () => {
  it.each([
    ["plain", 0.2],
    ["lawn", 0.45],
    ["busy", 0.6],
    ["alike", 0.95],
  ] as const)("finds hair against a %s background", (name, most) => {
    const scene = hair(SIZE, { ...SCENES[name], mask: 80 });
    const enlarged = bandError(enlargeMask(scene.mask, SIZE, SIZE).data, 255, scene);
    const usual = bandError(guided(scene), 1, scene);
    const ours = bandError(refine(scene.picture, scene.mask).data, 255, scene);
    console.log(
      `${name}: enlarged ${enlarged.toFixed(4)}, guided filter ${usual.toFixed(4)}, refined ${ours.toFixed(4)}`,
    );
    expect(ours).toBeLessThan(enlarged * most);
    expect(ours).toBeLessThan(usual);
  });

  it("leaves sure areas alone, whatever colour they have", () => {
    const scene = hair(SIZE, SCENES.lawn);
    // A spot in the background with exactly the subject's colour.
    const { data } = scene.picture;
    for (let y = 10; y < 30; y++) {
      for (let x = 10; x < 30; x++) data.set([190, 150, 90, 255], (y * SIZE + x) * 4);
    }
    const { data: matte } = refine(scene.picture, scene.mask);
    expect(matte[20 * SIZE + 20] as number).toBeLessThan(8);
    expect(matte[(SIZE / 2) * SIZE + SIZE / 2] as number).toBeGreaterThan(245);
  });

  it("keeps the enlarged mask when detail is off, and what was see-through stays so", () => {
    const scene = hair(SIZE, SCENES.busy);
    const plain = enlargeMask(scene.mask, SIZE, SIZE).data;
    const off = refine(scene.picture, scene.mask, { detail: 0 }).data;
    for (let i = 0; i < off.length; i += 97)
      expect(Math.abs((off[i] as number) - (plain[i] as number))).toBeLessThan(2);
    const middle = (SIZE / 2) * SIZE + SIZE / 2;
    scene.picture.data[middle * 4 + 3] = 0;
    expect(refine(scene.picture, scene.mask).data[middle]).toBe(0);
  });

  it("copes with masks that are empty, full or one pixel wide, and pictures of any shape", () => {
    const one = (v: number, w = 4, h = 4): Field => ({
      width: w,
      height: h,
      data: new Float32Array(w * h).fill(v),
    });
    for (const [w, h] of [
      [1, 1],
      [1, 50],
      [50, 1],
      [700, 3],
    ] as const) {
      const picture = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) };
      for (let i = 3; i < picture.data.length; i += 4) picture.data[i] = 255;
      expect(refine(picture, one(0)).data.every((v) => v === 0)).toBe(true);
      expect(refine(picture, one(1)).data.every((v) => v === 255)).toBe(true);
      const matte = refine(picture, one(0.5, 1, 1));
      cutOut(picture, matte);
      expect(picture.data).toHaveLength(w * h * 4);
    }
  });
});

describe("the subject's own colour", () => {
  it("is found under half-transparent hair", () => {
    const scene = hair(SIZE, { subject: [190, 150, 90], ground: [40, 130, 50], texture: 25 });
    const { truth, subject } = scene;
    const wrong = (data: Uint8ClampedArray) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < truth.data.length; i++) {
        const a = truth.data[i] as number;
        if (a < 0.05 || a > 0.95) continue;
        for (let c = 0; c < 3; c++) {
          sum += Math.abs((data[i * 4 + c] as number) - (subject[i * 3 + c] as number)) * a;
          n += a;
        }
      }
      return sum / n;
    };
    const before = wrong(scene.picture.data);
    const matte = {
      width: SIZE,
      height: SIZE,
      data: new Uint8ClampedArray(truth.data.map((v) => v * 255)),
    };
    cutOut(scene.picture, matte);
    const after = wrong(scene.picture.data);
    console.log(
      `colour error in hair: ${before.toFixed(1)} before, ${after.toFixed(1)} after, of 255`,
    );
    expect(after).toBeLessThan(before * 0.5);
    for (let i = 0; i < matte.data.length; i++)
      expect(scene.picture.data[i * 4 + 3]).toBe(matte.data[i]);
  });

  it("does not change solid pixels, also across tiles", () => {
    const w = 1100;
    const r = random(3);
    const picture = {
      width: w,
      height: 40,
      data: Uint8ClampedArray.from({ length: w * 40 * 4 }, (_, i) =>
        i % 4 === 3 ? 255 : r() * 255,
      ),
    };
    const before = new Uint8ClampedArray(picture.data);
    const matte = {
      width: w,
      height: 40,
      data: Uint8ClampedArray.from({ length: w * 40 }, (_, i) =>
        i % w < 500 ? 255 : i % w < 530 ? 128 : 0,
      ),
    };
    cutOut(picture, matte);
    for (let i = 0; i < w * 40; i++) {
      if (i % w < 500)
        for (let c = 0; c < 4; c++) expect(picture.data[i * 4 + c]).toBe(before[i * 4 + c]);
    }
  });
});

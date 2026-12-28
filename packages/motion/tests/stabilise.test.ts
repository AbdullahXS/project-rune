import type { Stabilise } from "@rune/document";
import { describe, expect, it } from "vitest";
import { apply, invert } from "../src/matrix.ts";
import { correction, smoothPath, stabiliseMatrix } from "../src/stabilise.ts";

const W = 1920;
const H = 1080;

const shaky = (n: number, size: number) =>
  Array.from({ length: n }, (_, i) => size * Math.sin(i * 2.7) * Math.cos(i * 1.1));

const settings = (over: Partial<Stabilise> = {}): Stabilise => ({
  strength: 1,
  smoothness: 1,
  zoom: 1.2,
  from: 2,
  step: 0.04,
  x: shaky(100, 30),
  y: shaky(100, 20),
  angle: shaky(100, 0.02),
  scale: shaky(100, 0.01),
  ...over,
});

/** Every corner of the frame shows a part of the picture. */
function covered(s: Stabilise, time: number) {
  const back = invert(stabiliseMatrix(s, W, H, time));
  expect(back).not.toBeNull();
  for (const [x, y] of [
    [-W / 2, -H / 2],
    [W / 2, -H / 2],
    [W / 2, H / 2],
    [-W / 2, H / 2],
  ] as const) {
    const [u, v] = apply(back as NonNullable<typeof back>, [x, y]);
    expect(Math.abs(u)).toBeLessThanOrEqual(W / 2 + 0.01);
    expect(Math.abs(v)).toBeLessThanOrEqual(H / 2 + 0.01);
  }
}

describe("a camera path", () => {
  it("keeps a straight pan as it is, without lag at either end", () => {
    const pan = Array.from({ length: 80 }, (_, i) => i * 12);
    const smooth = smoothPath(pan, 25, 0.08);
    for (const [i, v] of smooth.entries()) expect(v).toBeCloseTo(pan[i] as number, 5);
  });

  it("evens a shaking one", () => {
    const smooth = smoothPath(shaky(200, 10), 25, 0.08);
    expect(Math.max(...smooth.slice(5, -5).map(Math.abs))).toBeLessThan(1);
  });

  it("never shows an empty edge, whatever the second asked for", () => {
    for (const s of [
      settings(),
      settings({ x: shaky(100, 500), angle: shaky(100, 0.3), zoom: 1.1 }),
      settings({ strength: 0.5 }),
    ]) {
      for (let t = 0; t < 8; t += 0.037) covered(s, t);
    }
  });

  it("enlarges no more than allowed", () => {
    expect(correction(settings(), W, H).zoom).toBeGreaterThan(1);
    const wild = settings({ x: shaky(100, 900), zoom: 1.15 });
    expect(correction(wild, W, H).zoom).toBeLessThanOrEqual(1.1501);
  });

  it("leaves the picture alone at no strength", () => {
    expect(stabiliseMatrix(settings({ strength: 0 }), W, H, 3)).toEqual(
      [1, 0, -0, 1, 0, 0].map((v) => expect.closeTo(v)),
    );
  });
});

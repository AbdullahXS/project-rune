import { describe, expect, it } from "vitest";
import { emitterPoints } from "../src/particles/points.ts";
import { topSpeed } from "../src/particles/speed.ts";

/** A picture of `size` by `size` with a white square of `opacity` from 2 to 8. */
function square(opacity = 1, size = 10) {
  const pixels = new Float32Array(size * size * 4);
  for (let y = 2; y < 8; y++) {
    for (let x = 2; x < 8; x++) pixels.fill(opacity, (y * size + x) * 4, (y * size + x) * 4 + 4);
  }
  return { pixels, width: size, height: size, x: 100, y: 50, step: 2 };
}

const pairs = (places: Float32Array) =>
  Array.from({ length: places.length / 2 }, (_, i) => [
    places[i * 2] as number,
    places[i * 2 + 1] as number,
  ]);

describe("emitter points", () => {
  it("covers the area in layer pixels, sorted along the sweep", () => {
    const points = emitterPoints(square(), "area", 0);
    expect(points.along.length).toBe(36 * 4);
    for (const [x, y] of pairs(points.places)) {
      expect(x).toBeGreaterThanOrEqual(104);
      expect(x).toBeLessThanOrEqual(116);
      expect(y).toBeGreaterThanOrEqual(54);
      expect(y).toBeLessThanOrEqual(66);
    }
    const xs = pairs(points.places).map(([x]) => x as number);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect([points.along[0], points.along.at(-1)]).toEqual([0, 1]);
    const down = emitterPoints(square(), "area", 90);
    const ys = pairs(down.places).map(([, y]) => y as number);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it("takes pixels in proportion to their opacity and gives straight colours", () => {
    const picture = square(1);
    for (let y = 2; y < 8; y++) {
      for (let x = 5; x < 8; x++) {
        picture.pixels.set([0.25, 0, 0, 0.25], (y * 10 + x) * 4);
      }
    }
    const points = emitterPoints(picture, "area", 0);
    const faint = pairs(points.places).filter(([x]) => (x as number) > 110).length;
    expect(faint / (points.along.length - faint)).toBeCloseTo(0.25, 1);
    expect([...points.colors.slice(-4)]).toEqual([1, 0, 0, 0.25]);
  });

  it("keeps only the outline for edges, also of a faint layer", () => {
    for (const opacity of [1, 0.2]) {
      const points = emitterPoints(square(opacity), "edge", 0);
      expect(points.along.length).toBe(20 * 4);
      for (const [x, y] of pairs(points.places)) {
        const inside = (x as number) > 107 && (x as number) < 113 && (y as number) > 57;
        expect(inside && (y as number) < 63).toBe(false);
      }
    }
  });

  it("is the same every time and empty for an empty picture", () => {
    expect(emitterPoints(square(), "edge", 30)).toEqual(emitterPoints(square(), "edge", 30));
    expect(emitterPoints(square(0), "area", 0).along.length).toBe(0);
  });
});

describe("top speed", () => {
  const field = (props: object) => ({
    layerId: "l_00000001",
    begin: 0,
    time: 1,
    colors: [{ t: 0, v: [1, 1, 1, 1] as [number, number, number, number] }],
    props: {
      seed: 1,
      emitter: { shape: { kind: "point" as const }, position: { v: [0, 0] as [number, number] } },
      rate: { v: 100 },
      life: [2, 2] as [number, number],
      speed: [300, 300] as [number, number],
      direction: { v: 0 },
      spread: { v: 360 },
      look: { kind: "circle" as const, softness: 0 },
      size: [4, 4] as [number, number],
      colorOverLife: [{ t: 0, v: "#ffffff" }],
      overlap: "normal" as const,
      max: 1000,
      ...props,
    },
  });

  it("is the speed of the fastest particle, gravity and drag included", () => {
    expect(topSpeed(field({}))).toBeCloseTo(300, 0);
    const falling = topSpeed(field({ speed: [0, 0], gravity: [0, 100] }));
    expect(falling).toBeGreaterThan(95);
    expect(falling).toBeLessThan(101);
    expect(topSpeed(field({ drag: 3 }))).toBeLessThan(310);
    expect(topSpeed(field({ rate: { v: 0 } }))).toBe(0);
  });
});

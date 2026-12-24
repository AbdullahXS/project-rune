import { describe, expect, it } from "vitest";
import { gaussian, motion } from "../src/filters/blur.ts";
import { type Filter, newFilter, reach, runFilter } from "../src/filters/index.ts";
import { Editor, picture } from "../src/index.ts";
import { layerOf, mulberry, one, pictureOf } from "./helpers.ts";

const run = (f: Filter, w: number, h: number, v: (x: number, y: number) => number[], scale = 1) => {
  const px = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) px.set([...v(x, y), 1].slice(0, 4), (y * w + x) * 4);
  }
  runFilter(f, px, { x: 0, y: 0, width: w, height: h, scale, fullWidth: w, fullHeight: h });
  return (x: number, y: number) => [...px.slice((y * w + x) * 4, (y * w + x) * 4 + 4)] as number[];
};
const grey = (v: number) => [v, v, v];

describe("blur", () => {
  it.each([0.8, 2, 5, 12])("gaussian of %d has the right shape", (sigma) => {
    const n = 101;
    const px = new Float32Array(n * n);
    px[50 * n + 50] = 1;
    gaussian(px, n, n, sigma, 1);
    let sum = 0;
    let spread = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = px[y * n + x] as number;
        sum += v;
        spread += v * (x - 50) ** 2;
      }
    }
    expect(sum).toBeCloseTo(1, 2);
    expect(Math.sqrt(spread / sum)).toBeCloseTo(sigma, sigma > 10 ? 0 : 1);
    // Against the formula, relative to the peak. Three boxes flatten a single point by up to 12 %;
    // on an edge that is less than 3 of 255 (next test).
    const peak = 1 / (2 * Math.PI * sigma * sigma);
    for (const d of [0, 1, 2, 4].map((k) => Math.round((k * sigma) / 2))) {
      const want = Math.exp(-(d * d) / (2 * sigma * sigma));
      expect(Math.abs((px[50 * n + 50 + d] as number) / peak - want)).toBeLessThan(0.12);
    }
  });

  it("an edge blurs to the error function within 2 of 255", () => {
    const at = run({ type: "gaussian", on: true, radius: 6 }, 100, 5, (x) => grey(x < 50 ? 0 : 1));
    for (const d of [-10, -5, 0, 5, 10]) {
      const z = (d + 0.5) / 6;
      const want = 0.5 * (1 + Math.sign(z) * Math.sqrt(1 - Math.exp((-2 * z * z) / Math.PI)));
      expect(Math.abs((at(50 + d, 2)[0] as number) - want) * 255).toBeLessThan(3);
    }
  });

  it("motion blurs along its angle only", () => {
    const w = 41;
    const make = (angle: number) => {
      const px = new Float32Array(w * w * 4);
      px.set([1, 1, 1, 1], (20 * w + 20) * 4);
      motion(px, w, w, angle, 10);
      return (x: number, y: number) => px[(y * w + x) * 4] as number;
    };
    const across = make(0);
    expect(across(25, 20)).toBeCloseTo(1 / 11);
    expect(across(26, 20)).toBe(0);
    expect(across(20, 21)).toBe(0);
    const up = make(90);
    expect(up(20, 16)).toBeCloseTo(1 / 11);
    expect(up(21, 20)).toBe(0);
  });

  it("lens blur makes an even disc", () => {
    const at = run({ type: "lens", on: true, radius: 6, highlights: 0 }, 41, 41, (x, y) =>
      grey(x === 20 && y === 20 ? 1 : 0),
    );
    expect(at(20, 20)[0]).toBeCloseTo(at(24, 20)[0] as number, 5);
    expect(at(20, 26)[0]).toBeGreaterThan(0);
    expect(at(20, 28)[0]).toBe(0);
    expect(at(25, 25)[0]).toBe(0);
  });
});

describe("other filters", () => {
  it("sharpening raises contrast at an edge and leaves flat areas", () => {
    for (const type of ["unsharp", "highpass"] as const) {
      const at = run(newFilter(type), 40, 9, (x) => grey(x < 20 ? 0.3 : 0.7));
      expect(at(19, 4)[0]).toBeLessThan(0.29);
      expect(at(20, 4)[0]).toBeGreaterThan(0.71);
      expect(at(2, 4)[0]).toBeCloseTo(0.3, 2);
    }
  });

  it("median removes specks and keeps edges", () => {
    const at = run({ type: "median", on: true, radius: 2 }, 40, 20, (x, y) =>
      grey((x * 7 + y * 13) % 11 === 0 ? 1 : x < 20 ? 0.2 : 0.8),
    );
    expect(at(10, 10)[0]).toBeCloseTo(0.2, 2);
    expect(at(18, 10)[0]).toBeCloseTo(0.2, 2);
    expect(at(21, 10)[0]).toBeCloseTo(0.8, 2);
  });

  it("noise is the same every time and as strong as asked", () => {
    const f: Filter = { type: "noise", on: true, amount: 0.2, mono: true };
    const a = run(f, 60, 60, () => grey(0.5));
    const b = run(f, 60, 60, () => grey(0.5));
    let sum = 0;
    let square = 0;
    for (let i = 0; i < 3600; i++) {
      const v = a(i % 60, Math.floor(i / 60))[0] as number;
      expect(v).toBe(b(i % 60, Math.floor(i / 60))[0]);
      sum += v;
      square += (v - 0.5) ** 2;
    }
    expect(sum / 3600).toBeCloseTo(0.5, 2);
    // Two even numbers added spread by 1/√6.
    expect(Math.sqrt(square / 3600)).toBeCloseTo(0.2 / Math.sqrt(6), 2);
  });

  it("noise reduction calms noise and keeps an edge", () => {
    const next = mulberry(3);
    const at = run({ type: "denoise", on: true, strength: 0.7, colour: 0.7 }, 60, 40, (x) =>
      grey((x < 30 ? 0.25 : 0.75) + (next() - 0.5) * 0.1),
    );
    const spread = (x0: number) => {
      const v = Array.from(
        { length: 100 },
        (_, i) => at(x0 + (i % 10), 10 + Math.floor(i / 10))[0] as number,
      );
      const mean = v.reduce((s, x) => s + x) / v.length;
      return Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length);
    };
    expect(spread(10)).toBeLessThan(0.012);
    expect((at(33, 20)[0] as number) - (at(26, 20)[0] as number)).toBeGreaterThan(0.45);
  });

  it("vignette darkens the corners, clarity the slow changes", () => {
    const v = run(newFilter("vignette"), 100, 100, () => grey(0.8));
    expect(v(50, 50)[0]).toBeCloseTo(0.8, 5);
    expect(v(0, 0)[0]).toBeLessThan(0.65);
    const c = run({ type: "clarity", on: true, amount: 1 }, 200, 20, (x) =>
      grey(x < 100 ? 0.4 : 0.6),
    );
    expect(c(99, 10)[0]).toBeLessThan(0.38);
    expect(c(100, 10)[0]).toBeGreaterThan(0.62);
  });
});

describe("filters on layers", () => {
  it("gives the same pixels whichever part is asked for", () => {
    const next = mulberry(5);
    const l = layerOf(700, 300, () => [next() * 255, next() * 255, next() * 255]);
    for (const f of [
      newFilter("gaussian"),
      newFilter("unsharp"),
      newFilter("vignette"),
      newFilter("noise"),
    ]) {
      const p = picture(700, 300, [{ ...l, filters: [f] }]);
      const whole = new Editor(p).render({ x: 0, y: 0, width: 700, height: 300 }, 0);
      const e = new Editor(p);
      for (const [x, y] of [
        [0, 0],
        [255, 255],
        [256, 256],
        [511, 10],
        [699, 299],
      ] as const) {
        const part = e.render(one(x, y), 0);
        for (let c = 0; c < 4; c++) {
          expect(
            Math.abs((part[c] as number) - (whole[(y * 700 + x) * 4 + c] as number)),
          ).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("does not let the ground shine through at the picture's edge", () => {
    const p = pictureOf(300, 300, () => [120, 60, 30]);
    const id = p.root[0] as string;
    const e = new Editor(p);
    e.setFilters(id, [{ type: "gaussian", on: true, radius: 20 }]);
    expect([...e.render(one(0, 0), 0)]).toEqual([120, 60, 30, 255]);
    e.applyFilters(id);
    expect([...e.render(one(299, 299), 0)]).toEqual([120, 60, 30, 255]);
    expect(
      reach(
        { type: "gaussian", on: false, radius: 20 },
        { scale: 1, fullWidth: 300, fullHeight: 300 },
      ),
    ).toBe(0);
  });
});

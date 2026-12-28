import { describe, expect, it } from "vitest";
import { bilinear } from "../bench/others.ts";
import { Demosaic, type Planes, planes } from "../src/develop/demosaic.ts";
import { Developer } from "../src/develop/developer.ts";
import { Lens } from "../src/develop/lens.ts";
import { Denoiser, measureNoise, type Noise } from "../src/develop/noise.ts";
import { Sensor } from "../src/develop/sensor.ts";
import { Sharpener } from "../src/develop/sharpen.ts";
import { followJpeg, lift, Tone, through, USUAL } from "../src/develop/tone.ts";
import { XTrans } from "../src/develop/xtrans.ts";
import type { RawPhoto, Rect } from "../src/photo.ts";
import { NEUTRAL, type Settings } from "../src/settings.ts";
import { near, photograph, scene, XTRANS } from "./scene.ts";

const W = 276;
const H = 180;
const rgb = (p: Planes) => [p.r, p.g, p.b];
function truth(w = W, h = H): Float32Array[] {
  const t = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      scene(x, y).forEach((v, c) => {
        t[c]![y * w + x] = v;
      });
    }
  }
  return t;
}
const seen = (photo: RawPhoto) => {
  const cfa = new Float32Array(photo.width * photo.height);
  new Sensor(photo).mosaic({ x: 0, y: 0, width: photo.width, height: photo.height }, cfa);
  return cfa;
};
const plain: Settings = { ...NEUTRAL, look: "flat", sharpen: 0, noise: 0, colourNoise: 0 };

describe("three colours for each pixel", () => {
  it("beats plain averaging by far on a Bayer sensor", () => {
    const cfa = seen(photograph({ width: W, height: H }));
    const [simple, own] = [planes(W * H), planes(W * H)];
    bilinear(cfa, W, H, [0, 1, 1, 2], simple);
    new Demosaic().run(cfa, W, H, [0, 1, 1, 2], own);
    const t = truth();
    expect(near(rgb(own), t, W, H)).toBeGreaterThan(near(rgb(simple), t, W, H) + 3);
  });
  it("beats plain averaging on an X-Trans sensor", () => {
    const cfa = seen(photograph({ width: W, height: H, crossed: true }));
    const own = planes(W * H);
    new XTrans(1).run(cfa, W, H, XTRANS, own);
    const simple = [0, 1, 2].map((c) => {
      const out = new Float32Array(W * H);
      for (let y = 2; y < H - 2; y++) {
        for (let x = 2; x < W - 2; x++) {
          let [sum, n] = [0, 0];
          for (let j = -2; j <= 2; j++) {
            for (let i = -2; i <= 2; i++) {
              if (XTRANS[((y + j) % 6) * 6 + ((x + i) % 6)] !== c) continue;
              const s = (3 - Math.abs(i)) * (3 - Math.abs(j));
              sum += s * cfa[(y + j) * W + x + i]!;
              n += s;
            }
          }
          const own = XTRANS[(y % 6) * 6 + (x % 6)] === c;
          out[y * W + x] = own ? cfa[y * W + x]! : sum / n;
        }
      }
      return out;
    });
    const t = truth();
    expect(near(rgb(own), t, W, H)).toBeGreaterThan(near(simple, t, W, H) + 3);
  });
});

describe("noise", () => {
  const noise: Noise = { shot: 0.004, read: 2e-5 };
  it("is measured from the photo alone", () => {
    const see = (x: number, y: number): [number, number, number] => {
      const v = 0.02 + 0.8 * (x / 600) * (0.6 + 0.4 * Math.sin(y / 90));
      return [v * 2, v, v * 1.6];
    };
    const photo = photograph({ width: 600, height: 480, see, ...noise });
    const found = measureNoise(photo, 16383);
    for (const light of [0.03, 0.2, 0.6]) {
      const [a, b] = [found, noise].map((n) => Math.sqrt(n.shot * light + n.read)) as [
        number,
        number,
      ];
      expect(a / b).toBeGreaterThan(0.8);
      expect(a / b).toBeLessThan(1.25);
    }
  });
  it("goes, and detail stays: better than the best blur", () => {
    const cfa = seen(photograph({ width: W, height: H, ...noise }));
    const p = planes(W * H);
    const pattern = [0, 1, 1, 2];
    new Demosaic().run(cfa, W, H, pattern, p);
    const t = truth();
    const before = near(rgb(p), t, W, H, 24);
    let best = 0;
    for (const s of [0.5, 0.7, 1, 1.5])
      best = Math.max(
        best,
        near(
          rgb(p).map((a) => blur(a, W, H, s)),
          t,
          W,
          H,
          24,
        ),
      );
    const cleaner = new Denoiser(noise, (level, n) => {
      const flat = photograph({ width: 160, height: 160, see: () => [level, level, level], ...n });
      const q = planes(160 * 160);
      new Demosaic().run(seen(flat), 160, 160, pattern, q);
      return { p: q, w: 160, h: 160 };
    });
    cleaner.run(p, W, H, 0.5, 0.5);
    const after = near(rgb(p), t, W, H, 24);
    expect(after).toBeGreaterThan(before + 2);
    // Real photographs gain more: 1.5 to 2.4 dB over the best blur (bench/noise.ts).
    expect(after).toBeGreaterThan(best);
  });
});

function blur(a: Float32Array, w: number, h: number, s: number): Float32Array {
  const k = [-3, -2, -1, 0, 1, 2, 3].map((d) => Math.exp((-d * d) / (2 * s * s)));
  const sum = k.reduce((x, v) => x + v, 0);
  const run = (from: Float32Array, step: number) =>
    from.map((own, i) => {
      if (i < 3 * step || i >= w * h - 3 * step) return own;
      return k.reduce((v, f, d) => v + f * from[i + (d - 3) * step]!, 0) / sum;
    });
  return run(run(a, 1), w);
}

describe("sharpening", () => {
  it("brings back detail without halos", () => {
    const t = truth();
    const soft = t.map((a) => blur(a, W, H, 0.7));
    const p = { r: soft[0]!.slice(), g: soft[1]!.slice(), b: soft[2]!.slice() };
    new Sharpener().run(p, W, H, 0.67, () => 1e-8);
    expect(near(rgb(p), t, W, H)).toBeGreaterThan(near(soft, t, W, H) + 2);
    // Beside an edge nothing may be brighter or darker than a little beyond both sides.
    const edge = new Float32Array(40 * 40).map((_, i) => (i % 40 < 20 ? 0.2 : 0.6));
    const e = blur(edge, 40, 40, 0.7);
    const q = { r: e.slice(), g: e.slice(), b: e.slice() };
    new Sharpener().run(q, 40, 40, 1, () => 1e-8);
    expect(Math.max(...q.g)).toBeLessThan(0.6 + 0.4 * 0.36);
    expect(Math.min(...q.g)).toBeGreaterThan(0.2 - 0.4 * 0.36);
  });
});

describe("burnt-out light", () => {
  // A coloured glow that gets too bright for green first, then for all.
  const see = (x: number, y: number): [number, number, number] => {
    const v = 1.75 * Math.exp(-((x - 150) ** 2 + (y - 120) ** 2) / 5000);
    return [v * 0.98, v, v * 0.75];
  };
  const photo = photograph({ width: 300, height: 240, see });
  it("is worked out from the colours that have room", () => {
    const sensor = new Sensor(photo);
    const rect: Rect = { x: 60, y: 40, width: 180, height: 160 };
    const cut = new Float32Array(rect.width * rect.height);
    sensor.mosaic(rect, cut);
    const whole = cut.slice();
    sensor.highlights.mosaic(rect, cut, false);
    sensor.highlights.mosaic(rect, whole, true);
    const wrong = (a: Float32Array) => {
      let [sum, n] = [0, 0];
      for (let i = 0; i < a.length; i++) {
        const [x, y] = [rect.x + (i % rect.width), rect.y + Math.floor(i / rect.width)];
        const v = see(x, y);
        // Red and blue still have room here.
        if (v[1] < 1 || v[0] > 1.6 || v[2] > 1.4 || sensor.colourAt(x, y) !== 1) continue;
        sum += Math.abs(a[i]! - v[1]) / v[1];
        n++;
      }
      return sum / n;
    };
    expect(wrong(whole)).toBeLessThan(0.03);
    expect(wrong(cut)).toBeGreaterThan(5 * wrong(whole));
  });
  it("never turns pink where everything is full", () => {
    const bright = photograph({ width: 120, height: 96, see: () => [9, 9, 9] });
    const d = new Developer(bright);
    for (const rebuild of [true, false]) {
      const out = d
        .develop({ ...plain, rebuild, exposure: -1.5 })
        .read({ x: 20, y: 20, width: 8, height: 8 });
      expect(Math.abs(out[0]! - out[1]!)).toBeLessThan(3);
      expect(Math.abs(out[2]! - out[1]!)).toBeLessThan(3);
    }
  });
});

describe("a developed picture", () => {
  const photo = photograph({ width: W, height: H });
  const whole = { x: 0, y: 0, width: W, height: H };
  it("shows the colours that were there", () => {
    const see = (x: number): [number, number, number] =>
      [
        [0.4, 0.4, 0.4],
        [0.5, 0.1, 0.08],
        [0.1, 0.35, 0.12],
      ][Math.floor(x / 60) % 3] as [number, number, number];
    const d = new Developer(photograph({ width: 180, height: 60, see }));
    const out = d.develop(plain).read({ x: 0, y: 30, width: 180, height: 1 });
    for (const x of [30, 90, 150]) {
      see(x).forEach((v, c) => {
        const want = 255 * (1.055 * v ** (1 / 2.4) - 0.055);
        expect(Math.abs(out[x * 4 + c]! - want)).toBeLessThan(5);
      });
    }
  });
  it("is the same in pieces as in one, for every setting that looks around", () => {
    const lens = {
      radial: [1.001, 1, 0.999].map((f) => ({
        at: Float64Array.of(0, 1),
        by: Float64Array.of(1, 0.96 * f),
      })) as never,
    };
    const d = new Developer({ ...photo, lens });
    const s: Settings = {
      ...NEUTRAL,
      noise: 50,
      colourNoise: 60,
      highlights: -60,
      shadows: 70,
      vibrance: 30,
    };
    for (const side of [Number.POSITIVE_INFINITY, 150]) {
      const picture = d.develop(s, "display-p3", side);
      const { width, height } = picture;
      const once = picture.read({ x: 0, y: 0, width, height });
      const [cx, cy] = [Math.floor(width * 0.4), Math.floor(height * 0.6)];
      for (const r of [
        { x: 0, y: 0, width: cx, height: cy },
        { x: cx, y: 0, width: width - cx, height: cy },
        { x: cx, y: cy, width: width - cx, height: height - cy },
      ]) {
        const part = picture.read(r);
        let most = 0;
        for (let y = 0; y < r.height; y++) {
          for (let i = 0; i < r.width * 4; i++) {
            const a = part[y * r.width * 4 + i]!;
            most = Math.max(most, Math.abs(a - once[((y + r.y) * width + r.x) * 4 + i]!));
          }
        }
        expect(most).toBeLessThanOrEqual(1);
      }
    }
  });
  it("turns the way the camera was held", () => {
    for (let o = 1; o <= 8; o++) {
      const d = new Developer({ ...photo, orientation: o });
      const picture = d.develop(plain);
      expect([picture.width, picture.height]).toEqual(o >= 5 ? [H, W] : [W, H]);
      const lying = new Developer(photo).develop(plain).read(whole);
      const out = picture.read({ x: 0, y: 0, width: picture.width, height: picture.height });
      // First pixel of the lying picture's second row.
      const at = {
        1: [0, 1],
        2: [W - 1, 1],
        3: [W - 1, H - 2],
        4: [0, H - 2],
        5: [1, 0],
        6: [H - 2, 0],
        7: [H - 2, W - 1],
        8: [1, W - 1],
      }[o] as [number, number];
      const k = (at[1] * picture.width + at[0]) * 4;
      expect([...out.slice(k, k + 3)]).toEqual([...lying.slice(W * 4, W * 4 + 3)]);
    }
  });
  it("looks the same in the small preview", () => {
    const see = (x: number, y: number): [number, number, number] => {
      const v = 0.05 + 0.6 * (x / 480) * (0.7 + 0.3 * Math.sin(y / 60));
      return [v, v * 0.8, v * (0.4 + 0.5 * (y / 320))];
    };
    const d = new Developer(photograph({ width: 480, height: 320, see }));
    const s: Settings = {
      ...NEUTRAL,
      exposure: 0.7,
      highlights: -80,
      shadows: 60,
      contrast: 30,
      saturation: 20,
      kelvin: 4800,
      tint: 12,
    };
    const small = d.preview(s, 240);
    const full = d.develop(s, "srgb", 240);
    expect([small.width, small.height]).toEqual([full.width, full.height]);
    const all = full.read({ x: 0, y: 0, width: 240, height: 160 });
    let sum = 0;
    for (let i = 0; i < all.length; i++) sum += Math.abs(all[i]! - small.pixels[i]!);
    expect(sum / all.length).toBeLessThan(1);
  });
  it("gives sixteen bits that agree with eight", () => {
    const picture = new Developer(photo).develop(NEUTRAL);
    const r = { x: 100, y: 60, width: 20, height: 10 };
    const [a, b] = [picture.read(r), picture.read16(r)];
    a.forEach((v, i) => {
      expect(Math.abs(v - b[i]! / 257)).toBeLessThan(0.51);
    });
  });
});

describe("a lens", () => {
  it("is straightened without empty corners, each colour by its own amount", () => {
    const radial = [1.002, 1, 0.998].map((f) => ({
      at: Float64Array.of(0, 0.5, 1),
      by: Float64Array.of(1, 0.98, 0.92 * f),
    })) as never;
    const lens = new Lens(
      photograph({ width: W, height: H, more: { lens: { radial } } }),
      true,
      true,
    );
    for (const [x, y] of [
      [0, 0],
      [W - 1, 0],
      [0, H - 1],
      [W - 1, H - 1],
      [W / 2, 0],
      [0, H / 2],
    ] as const) {
      const at = [0, 1, 2].map((c) => lens.from(x, y, c));
      for (const [sx, sy] of at) {
        expect(sx).toBeGreaterThanOrEqual(-1.01);
        expect(sy).toBeGreaterThanOrEqual(-1.01);
        expect(sx).toBeLessThanOrEqual(W + 0.01);
        expect(sy).toBeLessThanOrEqual(H + 0.01);
      }
      if (x === 0 && y === 0) expect(at[0]![0]).toBeLessThan(at[2]![0]);
    }
  });
});

describe("tone", () => {
  it("rises everywhere and ends at white, whatever is set", () => {
    for (const s of [
      {},
      { contrast: 100, blacks: -100, whites: 100 },
      { contrast: -100, blacks: 100, whites: -100, exposure: -3 },
      { look: "flat" as const, exposure: 5 },
    ]) {
      const t = new Tone({ ...NEUTRAL, ...s }, null);
      let last = -1;
      for (let stop = -14; stop < 3; stop += 0.1) {
        const v = t.at(2 ** stop);
        expect(v).toBeGreaterThanOrEqual(last - 1e-6);
        expect(v).toBeLessThanOrEqual(1);
        last = v;
      }
    }
  });
  it("never turns bright and dark round with highlights and shadows", () => {
    for (const [h, s] of [
      [-100, 100],
      [100, -100],
      [-100, -100],
      [100, 100],
    ] as const) {
      let last = Number.NEGATIVE_INFINITY;
      for (let z = -12; z < 2; z += 0.05) {
        const v = z + lift(z, h, s);
        expect(v).toBeGreaterThan(last);
        last = v;
      }
    }
  });
  it("finds the camera's curve from its JPEG", () => {
    const usual = through(USUAL);
    const light = Float32Array.from(
      { length: 40000 },
      (_, i) => 2 ** (-10 + (10 * ((i * 7919) % 40000)) / 40000),
    );
    const shown = light.map((v) => usual(Math.min(0, Math.log2(v) + 1.2)));
    const curve = through(followJpeg(light, shown)!);
    for (const stop of [-7, -5, -3, -2])
      expect(Math.abs(curve(stop) - usual(stop + 1.2))).toBeLessThan(0.02);
    expect(followJpeg(new Float32Array(2000).fill(0.1), new Float32Array(2000).fill(1))).toBeNull();
  });
});

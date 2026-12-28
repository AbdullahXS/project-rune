import { describe, expect, it } from "vitest";
import type { Pixels } from "./measure.ts";
import { differing, phash, samePicture } from "./phash.ts";

/** Soft shapes, as a photograph has, with noise of the size recompression leaves. */
function scene(width: number, height: number, variant: number, noise = 0): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      seed = (seed * 16807) % 2147483647;
      const n = ((seed / 2147483647) * 2 - 1) * noise;
      const light =
        variant === 1
          ? 128 +
            90 * Math.sin(u * 5) * Math.cos(v * 3) +
            (Math.hypot(u - 0.7, v - 0.3) < 0.2 ? 60 : 0)
          : 128 + 90 * Math.cos(u * 9 + 1) * Math.sin(v * 7) - (u > 0.5 ? 50 : 0);
      data.set([light + n, light + n, light * 0.9 + n, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const of = (p: Pixels) => ({ hash: phash(p)!, ratio: p.width / p.height });

describe("perceptual hash", () => {
  it("survives resizing and recompression noise", () => {
    const original = of(scene(128, 96, 1));
    expect(samePicture(original, of(scene(60, 45, 1)))).toBe(true);
    expect(samePicture(original, of(scene(128, 96, 1, 12)))).toBe(true);
  });

  it("tells different pictures apart", () => {
    expect(differing(of(scene(128, 96, 1)).hash, of(scene(128, 96, 2)).hash)).toBeGreaterThan(16);
    expect(samePicture(of(scene(128, 96, 1)), of(scene(96, 128, 1)))).toBe(false);
  });

  it("gives a flat picture none", () => {
    const flat = { data: new Uint8ClampedArray(64 * 64 * 4).fill(200), width: 64, height: 64 };
    expect(phash(flat)).toBeNull();
  });
});

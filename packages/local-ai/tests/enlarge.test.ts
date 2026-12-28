import { describe, expect, it } from "vitest";
import { enlarge, fits, REACH } from "../src/enlarge.ts";
import { type Pixels, resample } from "../src/pixels.ts";
import type { Net, Tensor } from "../src/runtime.ts";
import { noise, random } from "./scenes.ts";

/** Stands in for the model: each output pixel depends on input as far away as the model's reach. */
const wide: Net = {
  inputs: ["input"],
  async run({ input }) {
    const [, , h, w] = (input as Tensor).dims as [number, number, number, number];
    const data = (input as Tensor).data as Float32Array;
    const out = new Float32Array(3 * h * w * 16);
    for (let c = 0; c < 3; c++) {
      for (let y = 0; y < h * 4; y++) {
        for (let x = 0; x < w * 4; x++) {
          const at = (u: number, v: number) => {
            const i = (y >> 2) + v;
            const j = (x >> 2) + u;
            // Zero outside, as in the real convolutions.
            return i < 0 || j < 0 || i >= h || j >= w ? 0 : (data[(c * h + i) * w + j] as number);
          };
          out[(c * h * 4 + y) * w * 4 + x] =
            at(0, 0) * 0.6 +
            at(REACH, 0) * 0.1 +
            at(-REACH, 0) * 0.1 +
            at(0, REACH) * 0.1 +
            at(0, -REACH) * 0.1;
        }
      }
    }
    return { output: { type: "float32", data: out, dims: [1, 3, h * 4, w * 4] } };
  },
};

function photo(w: number, h: number): Pixels {
  const r = random(5);
  const soft = noise(w, h, 23, 2);
  return {
    width: w,
    height: h,
    data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : 128 + (soft[i >> 2] as number) * 90 + r() * 20,
    ),
  };
}
const cut = (p: Pixels, x0: number, y0: number, w: number, h: number): Pixels => ({
  width: w,
  height: h,
  data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => {
    const x = x0 + ((i >> 2) % w);
    const y = y0 + Math.floor((i >> 2) / w);
    return p.data[(y * p.width + x) * 4 + (i % 4)] as number;
  }),
});

describe("enlarging in tiles", () => {
  it("has no seams: any part is the same whichever tile it was in", {
    timeout: 60_000,
  }, async () => {
    // The tile border at 192 lies in the middle of the part compared, and nowhere near it in the cut.
    const whole = photo(300, 210);
    const all = await enlarge(wide, whole, { factor: 4, clean: 1 });
    const part = await enlarge(wide, cut(whole, 100, 10, 200, 200), { factor: 4, clean: 1 });
    let most = 0;
    for (let y = 40 * 4; y < 160 * 4; y += 3) {
      for (let x = 40 * 4; x < 160 * 4; x++) {
        const a = all.data[((y + 40) * all.width + x + 400) * 4] as number;
        const b = part.data[(y * part.width + x) * 4] as number;
        most = Math.max(most, Math.abs(a - b));
      }
    }
    expect(most).toBeLessThanOrEqual(1);
  });

  it("gives back the picture when made small again, unless flaws are to be removed", async () => {
    const small = photo(60, 50);
    const change = async (clean: number) => {
      const big = await enlarge(wide, small, { factor: 4, clean });
      const again = new Float32Array(60 * 50 * 4);
      resample(big.data, 4, [240, 200], [60, 50], again, "bilinear");
      let sum = 0;
      for (let i = 0; i < again.length; i++)
        sum += Math.abs((again[i] as number) - (small.data[i] as number));
      return sum / again.length;
    };
    expect(await change(0)).toBeLessThan((await change(1)) * 0.5);
  });

  it("keeps see-through parts, takes no colour from them, and reports progress", async () => {
    const small = photo(40, 40);
    for (let i = 0; i < 1600; i++) if (i % 40 < 20) small.data.set([0, 0, 0, 0], i * 4);
    const shares: number[] = [];
    const big = await enlarge(wide, small, {
      factor: 2,
      clean: 1,
      onProgress: (s) => shares.push(s),
    });
    expect([big.width, big.height]).toEqual([80, 80]);
    expect(big.data[(40 * 80 + 5) * 4 + 3]).toBe(0);
    expect(big.data[(40 * 80 + 70) * 4 + 3]).toBe(255);
    // Next to the empty half: as light as the rest, not darkened by the black beyond.
    expect(big.data[(40 * 80 + 44) * 4] as number).toBeGreaterThan(40);
    expect(shares.at(-1)).toBe(1);
  });

  it("refuses results that would not fit into memory", async () => {
    expect(fits(1500, 1200, 4)).toBe(true);
    expect(fits(2000, 2000, 4)).toBe(false);
    expect(fits(4096, 100, 4)).toBe(false);
    const huge = { width: 5000, height: 5000, data: new Uint8ClampedArray(4) };
    await expect(enlarge(wide, huge, { factor: 2 })).rejects.toMatchObject({ reason: "memory" });
  });
});

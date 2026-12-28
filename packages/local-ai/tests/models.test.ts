/**
 * With the real models, when RUNE_MODELS names a folder filled by scripts/models/fetch.mjs:
 *
 *   RUNE_MODELS=<folder> pnpm exec vitest run tests/models.test.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { enlarge } from "../src/enlarge.ts";
import { type Pixels, resample } from "../src/pixels.ts";
import { type LoadedNet, openNet } from "../src/runtime.ts";

const folder = process.env.RUNE_MODELS;
const open = async (name: string): Promise<LoadedNet> =>
  openNet(
    { ort: async () => (await import("onnxruntime-web")) as never },
    readFileSync(join(folder as string, name)),
    "cpu",
  );

/** Rings, spokes and a slanted bar on a soft ground, each pixel the mean of 16 samples. */
function drawing(size: number): Pixels {
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  const value = (x: number, y: number): readonly [number, number, number] => {
    const u = x / size - 0.5;
    const v = y / size - 0.5;
    const r = Math.hypot(u, v);
    if (Math.abs(u * 0.6 + v - 0.33) < 0.03) return [30, 60, 140];
    if (r < 0.32 && r > 0.29) return [20, 20, 24];
    if (r < 0.26 && Math.abs(Math.sin(Math.atan2(v, u) * 7)) < 0.25 && r > 0.06)
      return [190, 50, 40];
    return [205 + u * 60, 200 + v * 50, 180];
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let k = 0; k < 16; k++) {
        const c = value(x + ((k % 4) + 0.5) / 4, y + ((k >> 2) + 0.5) / 4);
        for (let i = 0; i < 3; i++) sum[i] = (sum[i] as number) + (c[i] as number) / 16;
      }
      data.set(sum, (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}
const sized = (p: Pixels, to: number, how: "bilinear" | "bicubic" | "lanczos"): Pixels => {
  const out = new Float32Array(to * to * 4);
  resample(p.data, 4, [p.width, p.height], [to, to], out, how);
  return { width: to, height: to, data: Uint8ClampedArray.from(out) };
};
/** Closeness to the truth in decibels; three more is half the squared error. */
function psnr(a: Pixels, b: Pixels): number {
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) {
    if (i % 4 !== 3) sum += ((a.data[i] as number) - (b.data[i] as number)) ** 2;
  }
  return 10 * Math.log10((255 * 255) / (sum / (a.width * a.height * 3)));
}

describe.skipIf(!folder || !existsSync(folder))("real models", () => {
  it("enlarge comes closer to the truth than Lanczos and bicubic", {
    timeout: 180_000,
  }, async () => {
    const net = await open("realesr-general-x4v3.onnx");
    for (const factor of [2, 4] as const) {
      const truth = drawing(256);
      const small = sized(truth, 256 / factor, "bilinear");
      const ours = psnr(truth, await enlarge(net, small, { factor }));
      const lanczos = psnr(truth, sized(small, 256, "lanczos"));
      const bicubic = psnr(truth, sized(small, 256, "bicubic"));
      console.log(
        `${factor}x: model ${ours.toFixed(2)} dB, Lanczos ${lanczos.toFixed(2)}, bicubic ${bicubic.toFixed(2)}`,
      );
      expect(ours).toBeGreaterThan(Math.max(lanczos, bicubic) + 1);
    }
    await net.release();
  });
});

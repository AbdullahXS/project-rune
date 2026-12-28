/** Light from all around as a table that rays can be aimed with. */
import { DataUtils, FloatType, HalfFloatType } from "three";
import { type Preset, radiance, STUDIO_SETS, shown } from "../scene/studio-sets.ts";
import type { V3 } from "../scene/volume.ts";

export interface Sky {
  width: number;
  height: number;
  /** Linear colour per texel and how likely a ray is aimed at it, rows from the top. */
  light: Float32Array;
  /** Running shares: of each texel within its row, and of each row. */
  row: Float32Array;
  rows: Float32Array;
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Directions as three lays out pictures of the surroundings. */
export function skyDirection(u: number, v: number): V3 {
  const phi = (u - 0.5) * 2 * Math.PI;
  const theta = v * Math.PI;
  return [Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)];
}

/** `at` writes the colour of a texel into `out`. */
export function skyOf(
  width: number,
  height: number,
  at: (x: number, y: number, out: V3) => void,
): Sky {
  const light = new Float32Array(width * height * 4);
  const row = new Float32Array(width * height);
  const rows = new Float32Array(height);
  const out: V3 = [0, 0, 0];
  let total = 0;
  for (let y = 0; y < height; y++) {
    const solid = Math.sin(((y + 0.5) / height) * Math.PI);
    let sum = 0;
    for (let x = 0; x < width; x++) {
      at(x, y, out);
      const i = y * width + x;
      light.set(out, i * 4);
      const weight = Math.max(0, luma(...out)) * solid;
      light[i * 4 + 3] = weight;
      sum += weight;
      row[i] = sum;
    }
    for (let x = 0; x < width; x++)
      row[y * width + x] = sum > 0 ? row[y * width + x]! / sum : (x + 1) / width;
    total += sum;
    rows[y] = total;
  }
  for (let y = 0; y < height; y++) {
    const solid = Math.sin(((y + 0.5) / height) * Math.PI);
    rows[y] = total > 0 ? rows[y]! / total : (y + 1) / height;
    // Likelihood per unit of solid angle: the share of the texel over the angle it covers.
    const angle = ((2 * Math.PI) / width) * (Math.PI / height) * solid;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4 + 3;
      light[i] = total > 0 ? light[i]! / total / angle : 1 / (4 * Math.PI);
    }
  }
  return { width, height, light, row, rows };
}

export function studioSky(preset: Preset): Sky {
  const set = STUDIO_SETS[preset];
  const gain = set.level / shown(set, [0, 0, 1]);
  const [width, height] = [1024, 512];
  return skyOf(width, height, (x, y, out) => {
    const c = radiance(set, skyDirection((x + 0.5) / width, (y + 0.5) / height));
    for (let i = 0; i < 3; i++) out[i] = c[i]! * gain;
  });
}

/** A picture file, made smaller when it is finer than a few thousand texels across. */
export function pictureSky(picture: {
  data: ArrayLike<number>;
  width: number;
  height: number;
  type: number;
  bottomUp: boolean;
}): Sky {
  const { data, width, height, type, bottomUp } = picture;
  const channels = data.length / (width * height);
  const step = Math.max(1, Math.ceil(width / 2048));
  const [w, h] = [Math.floor(width / step), Math.floor(height / step)];
  const value = (i: number) => {
    const raw = data[i] as number;
    const v = type === HalfFloatType ? DataUtils.fromHalfFloat(raw) : type === FloatType ? raw : 0;
    return Number.isFinite(v) ? Math.max(0, v) : 0;
  };
  return skyOf(w, h, (x, y, out) => {
    out.fill(0);
    for (let j = 0; j < step; j++) {
      const line = y * step + j;
      const from = (bottomUp ? height - 1 - line : line) * width;
      for (let i = 0; i < step; i++) {
        const p = (from + x * step + i) * channels;
        for (let k = 0; k < 3; k++) out[k]! += value(channels >= 3 ? p + k : p);
      }
    }
    for (let k = 0; k < 3; k++) out[k]! /= step * step;
  });
}

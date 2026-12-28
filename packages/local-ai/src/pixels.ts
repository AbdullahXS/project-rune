/** Plain picture data and the resampling every tool here shares. */

/** RGBA, row by row, colour not multiplied by opacity. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** One value a pixel. A `Matte` is a selection too: 0 leaves a pixel out, 255 takes it whole. */
export interface Matte {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** One number a pixel, unrounded; what the models give back. */
export interface Field {
  width: number;
  height: number;
  data: Float32Array;
}

export const field = (width: number, height: number): Field => ({
  width,
  height,
  data: new Float32Array(width * height),
});

type Kernel = (x: number) => number;
const triangle: Kernel = (x) => Math.max(0, 1 - Math.abs(x));
const cubic: Kernel = (t) => {
  const x = Math.abs(t);
  if (x >= 2) return 0;
  return x < 1 ? 1.5 * x ** 3 - 2.5 * x * x + 1 : -0.5 * x ** 3 + 2.5 * x * x - 4 * x + 2;
};
const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const lanczos: Kernel = (x) => (Math.abs(x) >= 3 ? 0 : sinc(x) * sinc(x / 3));
export const KERNELS = {
  bilinear: { reach: 1, at: triangle },
  bicubic: { reach: 2, at: cubic },
  lanczos: { reach: 3, at: lanczos },
} as const;
export type KernelName = keyof typeof KERNELS;

/** For each output position: the first input position and its weights, which add up to 1. */
function weights(from: number, to: number, name: KernelName) {
  const { reach, at } = KERNELS[name];
  const step = from / to;
  // Making smaller, the kernel covers everything that falls into one pixel.
  const wide = Math.max(1, step);
  const count = Math.min(from, Math.ceil(reach * wide) * 2 + 1);
  const first = new Int32Array(to);
  const values = new Float32Array(to * count);
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * step - 0.5;
    const start = Math.max(0, Math.min(from - count, Math.floor(centre - reach * wide) + 1));
    first[i] = start;
    let sum = 0;
    for (let k = 0; k < count; k++) {
      const w = at((start + k - centre) / wide);
      values[i * count + k] = w;
      sum += w;
    }
    for (let k = 0; k < count; k++) values[i * count + k]! /= sum;
  }
  return { first, values, count };
}

/**
 * Any number of channels lying side by side in `data`, from one size to another. Row by row, so
 * that only the rows a kernel covers are held besides input and output.
 */
export function resample(
  data: ArrayLike<number>,
  channels: number,
  [w, h]: [number, number],
  [tw, th]: [number, number],
  out: Float32Array | Uint8ClampedArray,
  kernel: KernelName = "bicubic",
): void {
  const across = weights(w, tw, kernel);
  const down = weights(h, th, kernel);
  const rows = new Map<number, Float32Array>();
  const spare: Float32Array[] = [];
  const row = (y: number): Float32Array => {
    const known = rows.get(y);
    if (known) return known;
    const made = spare.pop() ?? new Float32Array(tw * channels);
    for (let x = 0; x < tw; x++) {
      const from = (y * w + (across.first[x] as number)) * channels;
      for (let c = 0; c < channels; c++) {
        let sum = 0;
        for (let k = 0; k < across.count; k++) {
          sum +=
            (data[from + k * channels + c] as number) *
            (across.values[x * across.count + k] as number);
        }
        made[x * channels + c] = sum;
      }
    }
    rows.set(y, made);
    return made;
  };
  const line = new Float32Array(tw * channels);
  for (let y = 0; y < th; y++) {
    const first = down.first[y] as number;
    for (const [at, old] of rows) {
      if (at >= first) continue;
      rows.delete(at);
      spare.push(old);
    }
    line.fill(0);
    for (let k = 0; k < down.count; k++) {
      const weight = down.values[y * down.count + k] as number;
      if (weight === 0) continue;
      const source = row(first + k);
      for (let i = 0; i < line.length; i++) line[i]! += (source[i] as number) * weight;
    }
    out.set(line, y * tw * channels);
  }
}

export function resizeField(
  from: Field,
  width: number,
  height: number,
  kernel?: KernelName,
): Field {
  const to = field(width, height);
  resample(from.data, 1, [from.width, from.height], [width, height], to.data, kernel);
  return to;
}

/** Largest size within `max` that keeps the shape. */
export function within(width: number, height: number, max: number): [number, number] {
  const k = Math.min(1, max / Math.max(width, height));
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
}

/**
 * What a model takes: three planes of numbers, each (value / 255 - mean) / deviation. Transparent
 * parts of the picture count as `under`, a grey the models are not surprised by.
 */
export function planes(
  picture: Pixels,
  [width, height]: [number, number],
  mean: readonly number[],
  deviation: readonly number[],
  under = 127,
): Float32Array {
  const { data } = picture;
  const n = picture.width * picture.height;
  let flat: ArrayLike<number> = data;
  for (let i = 3; i < n * 4; i += 4) {
    if (data[i] === 255) continue;
    const solid = new Uint8ClampedArray(data);
    for (let p = 0; p < n * 4; p += 4) {
      const a = (data[p + 3] as number) / 255;
      for (let c = 0; c < 3; c++) solid[p + c] = (data[p + c] as number) * a + under * (1 - a);
    }
    flat = solid;
    break;
  }
  const small = new Float32Array(width * height * 4);
  resample(flat, 4, [picture.width, picture.height], [width, height], small, "bilinear");
  const out = new Float32Array(width * height * 3);
  const size = width * height;
  for (let c = 0; c < 3; c++) {
    const m = mean[c] as number;
    const s = deviation[c] as number;
    for (let i = 0; i < size; i++) out[c * size + i] = ((small[i * 4 + c] as number) / 255 - m) / s;
  }
  return out;
}

/**
 * Enlarges a picture two or four times with Real-ESRGAN's small general model, tile by tile.
 *
 * The model is 34 plain 3×3 convolutions in a row, so an output pixel depends on exactly 34 input
 * pixels to each side. Tiles that overlap by that much and drop the overlap therefore give the same
 * numbers as the whole picture at once: there is no seam to hide.
 */
import { LocalAiError } from "./errors.ts";
import { boxBlur } from "./matte.ts";
import { type Pixels, resample } from "./pixels.ts";
import { floats, type Net, sane } from "./runtime.ts";

export const REACH = 34;
const TILE = 192;
const SIZE = TILE + REACH * 2;
/** Largest result; one more doubling would not fit into the memory of most computers. */
export const LARGEST = { side: 8192, area: 48_000_000 };

export type Factor = 2 | 4;
export const fits = (width: number, height: number, factor: Factor): boolean =>
  Math.max(width, height) * factor <= LARGEST.side &&
  width * height * factor * factor <= LARGEST.area;

export interface EnlargeOptions {
  factor: Factor;
  /**
   * 0 to 1: how far noise and the marks of compression are taken for flaws. At 0 the result made
   * small again is the picture as it was; at 1 it is what the model thinks it should have been.
   */
  clean?: number;
  onProgress?(share: number): void;
}

export async function enlarge(net: Net, picture: Pixels, options: EnlargeOptions): Promise<Pixels> {
  const { width, height } = picture;
  const { factor } = options;
  if (!fits(width, height, factor))
    throw new LocalAiError("memory", "The result would be too large.");
  const clean = Math.max(0, Math.min(1, options.clean ?? 0.25));
  const out: Pixels = {
    width: width * factor,
    height: height * factor,
    data: new Uint8ClampedArray(width * factor * height * factor * 4),
  };
  const across = Math.ceil(width / TILE);
  const down = Math.ceil(height / TILE);
  const input = new Float32Array(SIZE * SIZE * 3);
  for (let ty = 0; ty < down; ty++) {
    for (let tx = 0; tx < across; tx++) {
      const left = tx * TILE;
      const top = ty * TILE;
      read(picture, left - REACH, top - REACH, input);
      const { output } = await net.run({ input: floats(input, [1, 3, SIZE, SIZE]) });
      const made = output?.data;
      if (!(made instanceof Float32Array) || !sane(made)) throw new LocalAiError("failed");
      if (clean < 1) keepColours(made, input, 1 - clean);
      write(
        made,
        out,
        left,
        top,
        Math.min(TILE, width - left),
        Math.min(TILE, height - top),
        factor,
      );
      options.onProgress?.((ty * across + tx + 1) / (across * down));
    }
  }
  opacity(picture, out);
  return out;
}

/** A square of the picture as numbers from 0 to 1; beyond its edge it is mirrored. */
function read(picture: Pixels, left: number, top: number, into: Float32Array): void {
  const { width, height, data } = picture;
  const mirror = (v: number, n: number) => {
    if (n === 1) return 0;
    const m = ((v % (2 * n - 2)) + 2 * n - 2) % (2 * n - 2);
    return m < n ? m : 2 * n - 2 - m;
  };
  const n = SIZE * SIZE;
  let clear: Float32Array | null = null;
  for (let y = 0; y < SIZE; y++) {
    const row = mirror(top + y, height) * width;
    for (let x = 0; x < SIZE; x++) {
      const p = (row + mirror(left + x, width)) * 4;
      const i = y * SIZE + x;
      for (let c = 0; c < 3; c++) into[c * n + i] = (data[p + c] as number) / 255;
      const a = data[p + 3] as number;
      if (a === 255) continue;
      clear ??= new Float32Array(n).fill(1);
      clear[i] = a / 255;
    }
  }
  if (!clear) return;
  // What is see-through has any colour at all, often black; it takes that of its surroundings.
  const near = boxBlur(clear, SIZE, SIZE, 6);
  for (let c = 0; c < 3; c++) {
    const plane = into.subarray(c * n, (c + 1) * n);
    const spread = boxBlur(
      plane.map((v, i) => v * (clear[i] as number)),
      SIZE,
      SIZE,
      6,
    );
    for (let i = 0; i < n; i++) {
      const a = clear[i] as number;
      const around = (near[i] as number) > 1e-4 ? (spread[i] as number) / (near[i] as number) : 0.5;
      plane[i] = (plane[i] as number) * a + around * (1 - a);
    }
  }
}

/**
 * What the model changed about the picture as it was, given back (one step of iterative back
 * projection, Irani and Peleg 1991): the result made small again is compared with the input, and
 * the difference, enlarged smoothly, is added.
 */
function keepColours(made: Float32Array, input: Float32Array, amount: number): void {
  const n = SIZE * SIZE;
  const big = SIZE * 4;
  const off = new Float32Array(n);
  const wide = new Float32Array(big * big);
  for (let c = 0; c < 3; c++) {
    const at = c * big * big;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        let sum = 0;
        for (let v = 0; v < 4; v++) {
          const row = at + (y * 4 + v) * big + x * 4;
          sum +=
            (made[row] as number) +
            (made[row + 1] as number) +
            (made[row + 2] as number) +
            (made[row + 3] as number);
        }
        const i = y * SIZE + x;
        off[i] = ((input[c * n + i] as number) - sum / 16) * amount;
      }
    }
    resample(off, 1, [SIZE, SIZE], [big, big], wide, "bicubic");
    for (let i = 0; i < wide.length; i++) made[at + i]! += wide[i] as number;
  }
}

function write(
  made: Float32Array,
  out: Pixels,
  left: number,
  top: number,
  width: number,
  height: number,
  factor: Factor,
): void {
  const big = SIZE * 4;
  const step = 4 / factor;
  const per = 255 / (step * step);
  for (let y = 0; y < height * factor; y++) {
    for (let x = 0; x < width * factor; x++) {
      const to = ((top * factor + y) * out.width + left * factor + x) * 4;
      for (let c = 0; c < 3; c++) {
        const from = c * big * big + (REACH * 4 + y * step) * big + REACH * 4 + x * step;
        let sum = 0;
        for (let v = 0; v < step; v++) {
          for (let u = 0; u < step; u++) sum += made[from + v * big + u] as number;
        }
        out.data[to + c] = sum * per;
      }
      out.data[to + 3] = 255;
    }
  }
}

function opacity(from: Pixels, to: Pixels): void {
  let solid = true;
  for (let i = 3; i < from.data.length && solid; i += 4) solid = from.data[i] === 255;
  if (solid) return;
  const a = new Uint8ClampedArray(from.width * from.height);
  for (let i = 0; i < a.length; i++) a[i] = from.data[i * 4 + 3] as number;
  const wide = new Uint8ClampedArray(to.width * to.height);
  resample(a, 1, [from.width, from.height], [to.width, to.height], wide, "bicubic");
  for (let i = 0; i < wide.length; i++) to.data[i * 4 + 3] = wide[i] as number;
}

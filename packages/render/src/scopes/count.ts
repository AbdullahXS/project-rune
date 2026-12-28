/** Counting the colours of a picture for the scopes. Pure, so it runs in a worker. */

export const SCOPES = ["waveform", "parade", "vector", "histogram"] as const;
export type ScopeKind = (typeof SCOPES)[number];

/** Columns of the waveform. */
export const COLUMNS = 256;
const LEVELS = 256;

export interface ScopeCounts {
  /** How often each level (0 at the start of a column) occurs in each column, for Y, R, G and B. */
  columns: Record<"y" | "r" | "g" | "b", Uint32Array>;
  /** Cb across, Cr down, 256 by 256, both 128 for grey. Rec. 709. */
  vector: Uint32Array;
  /** How often each level occurs. */
  levels: Record<"y" | "r" | "g" | "b", Uint32Array>;
  /** Pixels looked at, and the shares of them with a channel at its lowest or highest. */
  pixels: number;
  black: number;
  white: number;
}

/** Up to here every pixel is counted. */
export const EXACT = 2_100_000;

/**
 * Counts an RGBA picture. A larger one is laid out in cells and one pixel of each is taken, at a
 * place that changes from cell to cell: every pixel is as likely as any other, and fine patterns
 * cannot fall in step with the counting as they do when every n-th pixel is read.
 */
export function countPicture(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  most = EXACT,
): ScopeCounts {
  const channel = () => ({
    y: new Uint32Array(COLUMNS * LEVELS),
    r: new Uint32Array(COLUMNS * LEVELS),
    g: new Uint32Array(COLUMNS * LEVELS),
    b: new Uint32Array(COLUMNS * LEVELS),
  });
  const columns = channel();
  const { y: cy, r: cr, g: cg, b: cb } = columns;
  const vector = new Uint32Array(256 * 256);
  let pixels = 0;
  let black = 0;
  let white = 0;
  const cell = Math.max(1, Math.ceil(Math.sqrt((width * height) / most)));
  let seed = 0x9e3779b9;
  for (let top = 0; top < height; top += cell) {
    const tall = Math.min(cell, height - top);
    for (let left = 0; left < width; left += cell) {
      let x = left;
      let y = top;
      if (cell > 1) {
        // Marsaglia's xorshift: the same picture always gives the same scope.
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const n = seed >>> 0;
        x += (n & 0xffff) % Math.min(cell, width - left);
        y += (n >>> 16) % tall;
      }
      const at = (y * width + x) * 4;
      if ((data[at + 3] as number) === 0) continue;
      const r = data[at] as number;
      const g = data[at + 1] as number;
      const b = data[at + 2] as number;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const column = (((x * COLUMNS) / width) | 0) << 8;
      const l = column | ((luma + 0.5) | 0);
      cy[l] = (cy[l] as number) + 1;
      cr[column | r] = (cr[column | r] as number) + 1;
      cg[column | g] = (cg[column | g] as number) + 1;
      cb[column | b] = (cb[column | b] as number) + 1;
      const u = ((b - luma) / 1.8556 + 128.5) | 0;
      const v = ((r - luma) / 1.5748 + 128.5) | 0;
      const at2 = (Math.min(255, 255 - v + 1) << 8) | Math.min(255, u);
      vector[at2] = (vector[at2] as number) + 1;
      pixels++;
      if (r === 0 || g === 0 || b === 0) black++;
      if (r === 255 || g === 255 || b === 255) white++;
    }
  }
  const total = (from: Uint32Array) => {
    const out = new Uint32Array(LEVELS);
    for (let i = 0; i < from.length; i++) {
      out[i & 255] = (out[i & 255] as number) + (from[i] as number);
    }
    return out;
  };
  const share = (n: number) => (pixels ? n / pixels : 0);
  return {
    columns,
    vector,
    levels: { y: total(cy), r: total(cr), g: total(cg), b: total(cb) },
    pixels,
    black: share(black),
    white: share(white),
  };
}

/** Where a colour lies in the vector scope, 0..1 across and down. */
export function vectorPlace(r: number, g: number, b: number): [number, number] {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [((b - luma) / 1.8556 + 128) / 256, (128 - (r - luma) / 1.5748) / 256];
}

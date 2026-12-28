/** Plain pixels: four bytes each, not premultiplied, as the browser gives them. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LIMITS = {
  /** Side of a sheet; what every graphics card of the last ten years takes. */
  side: 8192,
  /** Pixels in all frames together. */
  pixels: 32 * 1024 * 1024,
  frames: 2048,
  json: 5 * 1024 * 1024,
} as const;

export function blank(width: number, height: number): Pixels {
  if (!(width >= 1 && height >= 1 && width * height <= LIMITS.pixels * 2)) {
    throw new Error("The picture is too large.");
  }
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cut(from: Pixels, r: Rect): Pixels {
  const out = blank(r.w, r.h);
  for (let y = 0; y < r.h; y++) {
    const start = ((r.y + y) * from.width + r.x) * 4;
    out.data.set(from.data.subarray(start, start + r.w * 4), y * r.w * 4);
  }
  return out;
}

/** The smallest box around everything that is not fully transparent; null when nothing is. */
export function solid({ width, height, data }: Pixels): Rect | null {
  const row = (y: number) => {
    for (let i = y * width * 4 + 3, end = i + width * 4; i < end; i += 4) if (data[i]) return true;
    return false;
  };
  let top = 0;
  while (top < height && !row(top)) top++;
  if (top === height) return null;
  let bottom = height - 1;
  while (!row(bottom)) bottom--;
  let [left, right] = [width, -1];
  for (let y = top; y <= bottom; y++) {
    const at = y * width * 4 + 3;
    for (let x = 0; x < left; x++) if (data[at + x * 4]) left = x;
    for (let x = width - 1; x > right; x--) if (data[at + x * 4]) right = x;
  }
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** A quarter turn clockwise, as sheets store turned frames; `back` undoes it. */
export function quarter(from: Pixels, back = false): Pixels {
  const { width: w, height: h } = from;
  const out = blank(h, w);
  const a = new Uint32Array(from.data.buffer, from.data.byteOffset, w * h);
  const b = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const to = back ? (w - 1 - x) * h + y : x * h + (h - 1 - y);
      b[to] = a[y * w + x] as number;
    }
  }
  return out;
}

/** Copies whole pixels, and repeats the edge `extrude` times so that filtering finds no gap. */
export function stamp(on: Pixels, from: Pixels, x: number, y: number, extrude = 0) {
  const a = new Uint32Array(from.data.buffer, from.data.byteOffset, from.width * from.height);
  const b = new Uint32Array(on.data.buffer, on.data.byteOffset, on.width * on.height);
  for (let v = -extrude; v < from.height + extrude; v++) {
    const ty = y + v;
    if (ty < 0 || ty >= on.height) continue;
    const row = Math.min(from.height - 1, Math.max(0, v)) * from.width;
    for (let u = -extrude; u < from.width + extrude; u++) {
      const tx = x + u;
      if (tx < 0 || tx >= on.width) continue;
      b[ty * on.width + tx] = a[row + Math.min(from.width - 1, Math.max(0, u))] as number;
    }
  }
}

/** Larger by whole steps, every pixel a clean square. */
export function enlarge(from: Pixels, by: number): Pixels {
  if (by === 1) return from;
  const out = blank(from.width * by, from.height * by);
  const a = new Uint32Array(from.data.buffer, from.data.byteOffset, from.width * from.height);
  const b = new Uint32Array(out.data.buffer);
  for (let y = 0; y < from.height; y++) {
    const line = y * by * out.width;
    for (let x = 0; x < from.width; x++) {
      b.fill(a[y * from.width + x] as number, line + x * by, line + (x + 1) * by);
    }
    for (let k = 1; k < by; k++) b.copyWithin(line + k * out.width, line, line + out.width);
  }
  return out;
}

const hash = (p: Pixels) => {
  let h = 2166136261 ^ p.width;
  const words = new Uint32Array(p.data.buffer, p.data.byteOffset, p.width * p.height);
  for (const v of words) h = Math.imul(h ^ v, 16777619);
  return `${p.width}x${p.height}:${h >>> 0}`;
};

/** For each picture, the place of the first one with the very same pixels. */
export function sameAs(list: readonly Pixels[]): number[] {
  const seen = new Map<string, number[]>();
  return list.map((p, i) => {
    const key = hash(p);
    const others = seen.get(key) ?? [];
    const twin = others.find((k) => {
      const q = (list[k] as Pixels).data;
      return p.data.every((v, n) => v === q[n]);
    });
    if (twin !== undefined) return twin;
    seen.set(key, [...others, i]);
    return i;
  });
}

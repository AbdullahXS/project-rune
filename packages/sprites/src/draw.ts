/** Drawing pixel by pixel: hard edges, whole pixels, and colours of a palette. */
import { blank, type Pixels } from "./pixels.ts";

export type Colour = readonly [r: number, g: number, b: number, a: number];
export const CLEAR: Colour = [0, 0, 0, 0];

export const copyOf = (p: Pixels): Pixels => ({ ...p, data: p.data.slice() });

export function colourAt(p: Pixels, x: number, y: number): Colour | null {
  if (x < 0 || y < 0 || x >= p.width || y >= p.height) return null;
  const i = (y * p.width + x) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]] as unknown as Colour;
}

/** Every pixel on the way, both ends included, without corners. */
export function line(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const [dx, dy] = [Math.abs(x1 - x0), -Math.abs(y1 - y0)];
  const [sx, sy] = [x0 < x1 ? 1 : -1, y0 < y1 ? 1 : -1];
  let [x, y, error] = [x0, y0, dx + dy];
  for (;;) {
    out.push([x, y]);
    if (x === x1 && y === y1) return out;
    const twice = 2 * error;
    if (twice >= dy) {
      error += dy;
      x += sx;
    }
    if (twice <= dx) {
      error += dx;
      y += sy;
    }
  }
}

export interface Pencil {
  colour: Colour;
  /** Side of the square that is set around each point. */
  size: number;
  /** Also on the other side of the middle. */
  mirror?: boolean;
}
/** Sets pixels in `p` itself, along a line. Opaque or clear: nothing is mixed. */
export function draw(
  p: Pixels,
  from: readonly [number, number],
  to: readonly [number, number],
  { colour, size, mirror }: Pencil,
): void {
  const back = Math.floor((size - 1) / 2);
  const dot = (cx: number, cy: number) => {
    for (let y = Math.max(0, cy - back); y < Math.min(p.height, cy - back + size); y++) {
      for (let x = Math.max(0, cx - back); x < Math.min(p.width, cx - back + size); x++) {
        p.data.set(colour, (y * p.width + x) * 4);
        if (mirror) p.data.set(colour, (y * p.width + p.width - 1 - x) * 4);
      }
    }
  };
  for (const [x, y] of line(...from, ...to)) dot(x, y);
}

const word = (c: Colour) => new Uint32Array(Uint8Array.from(c).buffer)[0] as number;

/** Fills everything of the very same colour: only what touches, or in the whole picture. */
export function fill(p: Pixels, x: number, y: number, colour: Colour, touching = true): void {
  if (x < 0 || y < 0 || x >= p.width || y >= p.height) return;
  const { width: w, height: h } = p;
  const px = new Uint32Array(p.data.buffer, p.data.byteOffset, w * h);
  const old = px[y * w + x] as number;
  const next = word(colour);
  if (old === next) return;
  if (!touching) {
    for (let i = 0; i < px.length; i++) if (px[i] === old) px[i] = next;
    return;
  }
  const open = [y * w + x];
  while (open.length > 0) {
    const at = open.pop() as number;
    if (px[at] !== old) continue;
    const row = Math.floor(at / w) * w;
    let left = at;
    while (left > row && px[left - 1] === old) left--;
    let [above, below] = [false, false];
    for (let i = left; i < row + w && px[i] === old; i++) {
      px[i] = next;
      const up = i >= w && px[i - w] === old;
      const down = i + w < px.length && px[i + w] === old;
      if (up && !above) open.push(i - w);
      if (down && !below) open.push(i + w);
      above = up;
      below = down;
    }
  }
}

/** Moves everything by whole pixels; what leaves on one side comes back on the other. */
export function roll(p: Pixels, dx: number, dy: number): Pixels {
  const out = blank(p.width, p.height);
  const a = new Uint32Array(p.data.buffer, p.data.byteOffset, p.width * p.height);
  const b = new Uint32Array(out.data.buffer);
  const wrap = (v: number, n: number) => ((v % n) + n) % n;
  for (let y = 0; y < p.height; y++) {
    const row = wrap(y + dy, p.height) * p.width;
    for (let x = 0; x < p.width; x++) {
      b[row + wrap(x + dx, p.width)] = a[y * p.width + x] as number;
    }
  }
  return out;
}

// ── palettes ─────────────────────────────────────────────────────────────────
export const toHex = ([r, g, b]: Colour): string =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
export function fromHex(hex: string): Colour {
  const n = Number.parseInt(hex.slice(1, 7), 16) || 0;
  return [n >> 16, (n >> 8) & 255, n & 255, 255];
}

/** The colours used most, as they are; clear pixels do not count. */
export function paletteOf(list: readonly Pixels[], most = 32): string[] {
  const count = new Map<number, number>();
  for (const p of list) {
    for (let i = 0; i < p.data.length; i += 4) {
      if ((p.data[i + 3] as number) < 128) continue;
      const key =
        ((p.data[i] as number) << 16) |
        ((p.data[i + 1] as number) << 8) |
        (p.data[i + 2] as number);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, most)
    .map(([key]) => `#${key.toString(16).padStart(6, "0")}`);
}

/** Every pixel in the nearest colour of the palette, and either solid or clear. */
export function limitTo(p: Pixels, palette: readonly string[]): Pixels {
  const colours = palette.map(fromHex);
  if (colours.length === 0) return p;
  const out = blank(p.width, p.height);
  const known = new Map<number, Colour>();
  for (let i = 0; i < p.data.length; i += 4) {
    if ((p.data[i + 3] as number) < 128) continue;
    const [r, g, b] = [p.data[i], p.data[i + 1], p.data[i + 2]] as [number, number, number];
    const key = (r << 16) | (g << 8) | b;
    let best = known.get(key);
    if (!best) {
      let least = Number.POSITIVE_INFINITY;
      for (const c of colours) {
        // Weighted by how far the eye tells them apart ("redmean").
        const mean = (r + c[0]) / 2;
        const [dr, dg, db] = [r - c[0], g - c[1], b - c[2]];
        const far = (2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db;
        if (far < least) {
          least = far;
          best = c;
        }
      }
      known.set(key, best as Colour);
    }
    out.data.set(best as Colour, i);
  }
  return out;
}

const ramp = (text: string) => text.split(" ").map((c) => `#${c}`);
/** Palettes to begin with, made for Rune. */
export const PALETTES: readonly { id: string; label: string; colours: string[] }[] = [
  { id: "two", label: "Ink and paper", colours: ramp("14181c f2efe4") },
  { id: "four", label: "Four greens", colours: ramp("12281f 2f5d43 7fa65a dbe8a0") },
  {
    id: "eight",
    label: "Eight, warm",
    colours: ramp("1d1a26 4a2f44 86403f c4693a e6a64c f3dc8a 5c7a5a 2c4653"),
  },
  {
    id: "sixteen",
    label: "Sixteen",
    colours: ramp(
      "111318 3a4350 7d8a94 c9d2d3 fbf7ea 5b2a35 b0383f e8713c f4b844 f7e27c 2f5b3c 66a34a 23415f 3579b0 6cc3cf 7a4a8c",
    ),
  },
];

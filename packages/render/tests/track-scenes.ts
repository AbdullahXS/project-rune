import type { Grey } from "../src/track/track.ts";

/** Made-up shots with a known path, and the plain ways of following a point to compare with. */

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77) ^ Math.imul(s, 0xc2b2ae3d);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
};
/** Smooth texture between 0 and 1, the same wherever it is asked for. */
const texture = (x: number, y: number, seed: number) => {
  let sum = 0;
  for (const [size, gain] of [
    [13, 0.5],
    [6, 0.3],
    [3.1, 0.2],
  ] as const) {
    const [px, py] = [x / size, y / size];
    const [ix, iy] = [Math.floor(px), Math.floor(py)];
    const s = (v: number) => v * v * (3 - 2 * v);
    const [fx, fy] = [s(px - ix), s(py - iy)];
    const at = (i: number, j: number) => hash(ix + i, iy + j, seed + size * 10);
    sum +=
      gain *
      ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) +
        (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy);
  }
  return sum;
};

const grounds = new Map<number, Float32Array>();
/** What does not move is worked out once. */
function ground(seed: number): Float32Array {
  let made = grounds.get(seed);
  if (!made) {
    made = Float32Array.from({ length: WIDTH * HEIGHT }, (_, p) =>
      texture(p % WIDTH, Math.floor(p / WIDTH), seed),
    );
    grounds.set(seed, made);
  }
  return made;
}

export interface Shot {
  name: string;
  frames: number;
  /** Place, size and turn (radians) of the thing at a frame. */
  path(f: number): { x: number; y: number; scale: number; turn: number };
  light?(f: number): [gain: number, lift: number];
  noise?: number;
  /** Something in front: its left and right edge. */
  cover?(f: number): [number, number] | null;
}
export const WIDTH = 320;
export const HEIGHT = 200;

export function draw(shot: Shot, f: number): Grey {
  const data = new Float32Array(WIDTH * HEIGHT);
  const { x, y, scale, turn } = shot.path(f);
  const [gain, lift] = shot.light?.(f) ?? [1, 0];
  const cover = shot.cover?.(f);
  const [behind, front] = [ground(2), ground(3)];
  const [c, s] = [Math.cos(turn) / scale, Math.sin(turn) / scale];
  for (let j = 0; j < HEIGHT; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const p = j * WIDTH + i;
      const [dx, dy] = [i - x, j - y];
      const [u, v] = [c * dx + s * dy, -s * dx + c * dy];
      const mine = Math.hypot(u, v) < 34;
      let value = mine ? texture(u + 200, v + 200, 1) : 0.25 + 0.5 * (behind[p] as number);
      if (cover && i >= cover[0] && i < cover[1]) value = 0.5 + 0.3 * (front[p] as number);
      value = value * gain + lift + (hash(i, j, 100 + f) - 0.5) * 2 * (shot.noise ?? 0);
      data[p] = Math.min(1, Math.max(0, value));
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

const steady = (x: number, y: number) => ({ x, y, scale: 1, turn: 0 });
export const SHOTS: Shot[] = [
  {
    name: "slow drift, grain",
    frames: 90,
    path: (f) => steady(100 + f * 0.83, 100 + 20 * Math.sin(f / 14)),
    noise: 0.05,
  },
  {
    name: "sudden jumps",
    frames: 40,
    path: (f) => steady(60 + Math.floor(f / 5) * 24.4, 100 + (Math.floor(f / 5) % 2) * 26.3),
    noise: 0.03,
  },
  {
    name: "turning and growing",
    frames: 80,
    path: (f) => ({ x: 120 + f * 0.7, y: 90 + f * 0.2, scale: 1 + f / 90, turn: f / 40 }),
    noise: 0.03,
  },
  {
    name: "flickering light",
    frames: 60,
    path: (f) => steady(90 + f * 1.7, 100),
    light: (f) => [0.65 + 0.3 * Math.sin(f * 1.3), 0.1 * Math.sin(f / 3) ** 2],
    noise: 0.02,
  },
  {
    name: "passes behind a post",
    frames: 70,
    path: (f) => steady(70 + f * 2.6, 100 + f * 0.15),
    cover: () => [150, 185],
    noise: 0.02,
  },
];

export type Follow = (grey: Grey) => { x: number; y: number };
const at = (g: Grey, x: number, y: number) => {
  const px = Math.min(g.width - 1.001, Math.max(0, x));
  const py = Math.min(g.height - 1.001, Math.max(0, y));
  const [ix, iy] = [Math.floor(px), Math.floor(py)];
  const [fx, fy] = [px - ix, py - iy];
  const p = iy * g.width + ix;
  const d = g.data as unknown as number[];
  return (
    ((d[p] as number) * (1 - fx) + (d[p + 1] as number) * fx) * (1 - fy) +
    ((d[p + g.width] as number) * (1 - fx) + (d[p + g.width + 1] as number) * fx) * fy
  );
};

/** Lucas and Kanade from each picture to the next. */
export function flow(first: Grey, x: number, y: number, r: number): Follow {
  let [before, px, py] = [first, x, y];
  return (now) => {
    let [dx, dy] = [0, 0];
    for (let round = 0; round < 20; round++) {
      let [xx, xy, yy, ex, ey] = [0, 0, 0, 0, 0];
      for (let v = -r; v <= r; v++) {
        for (let u = -r; u <= r; u++) {
          const gx = (at(before, px + u + 1, py + v) - at(before, px + u - 1, py + v)) / 2;
          const gy = (at(before, px + u, py + v + 1) - at(before, px + u, py + v - 1)) / 2;
          const e = at(before, px + u, py + v) - at(now, px + u + dx, py + v + dy);
          xx += gx * gx;
          xy += gx * gy;
          yy += gy * gy;
          ex += gx * e;
          ey += gy * e;
        }
      }
      const det = xx * yy - xy * xy || 1e-9;
      const [sx, sy] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det];
      dx += sx;
      dy += sy;
      if (Math.hypot(sx, sy) < 0.01) break;
    }
    [before, px, py] = [now, px + dx, py + dy];
    return { x: px, y: py };
  };
}

/** The first piece looked for in every picture, in whole pixels. */
export function compare(first: Grey, x: number, y: number, r: number, search = 30): Follow {
  const cut = (g: Grey, cx: number, cy: number) => {
    const out: number[] = [];
    for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) out.push(at(g, cx + u, cy + v));
    const mean = out.reduce((a, b) => a + b, 0) / out.length;
    const size = Math.hypot(...out.map((o) => o - mean)) || 1;
    return out.map((o) => (o - mean) / size);
  };
  const piece = cut(first, x, y);
  let [px, py] = [Math.round(x), Math.round(y)];
  return (now) => {
    let [best, bx, by] = [-2, px, py];
    // Every second place, then its neighbours: enough for a comparison.
    const look = (cx: number, cy: number) => {
      const other = cut(now, cx, cy);
      let like = 0;
      for (let i = 0; i < piece.length; i++) like += (piece[i] as number) * (other[i] as number);
      if (like > best) [best, bx, by] = [like, cx, cy];
    };
    const [ox, oy] = [px, py];
    for (let j = -search; j <= search; j += 2) {
      for (let i = -search; i <= search; i += 2) look(ox + i, oy + j);
    }
    const [qx, qy] = [bx, by];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) look(qx + i, qy + j);
    [px, py] = [bx, by];
    return { x: px, y: py };
  };
}

/** Mean distance from the truth where the thing can be seen, and the share of frames over 3 px. */
export function judge(shot: Shot, follow: Follow): { error: number; lost: number } {
  let [sum, count, lost] = [0, 0, 0];
  for (let f = 1; f < shot.frames; f++) {
    const truth = shot.path(f);
    const got = follow(draw(shot, f));
    const cover = shot.cover?.(f);
    if (cover && truth.x > cover[0] - 14 && truth.x < cover[1] + 14) continue;
    const off = Math.hypot(got.x - truth.x, got.y - truth.y);
    sum += Math.min(off, 100);
    count++;
    if (off > 3) lost++;
  }
  return { error: sum / count, lost: lost / count };
}

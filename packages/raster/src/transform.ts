/** Moving pixels: scale, rotate, skew and perspective as four corners, or a bent grid. */
import {
  blank,
  intersect,
  isEmpty,
  outward,
  type Rect,
  type Surface,
  shift,
  TILE,
  tileRect,
  tilesIn,
  union,
  Writer,
} from "./surface.ts";

export interface Point {
  x: number;
  y: number;
}
/** `from` is a rectangle of the picture; `points` says where it goes. */
export type Placing =
  /** Top left, top right, bottom right, bottom left. */
  | { kind: "corners"; from: Rect; points: readonly [Point, Point, Point, Point] }
  /** Sixteen control points, row by row, of a cubic Bézier patch. */
  | { kind: "warp"; from: Rect; points: readonly Point[] };

export const cornersOf = (r: Rect): [Point, Point, Point, Point] => [
  { x: r.x, y: r.y },
  { x: r.x + r.width, y: r.y },
  { x: r.x + r.width, y: r.y + r.height },
  { x: r.x, y: r.y + r.height },
];

export function patchOf(corners: readonly [Point, Point, Point, Point]): Point[] {
  const [a, b, c, d] = corners;
  const mix = (p: Point, q: Point, t: number) => ({
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  });
  return Array.from({ length: 16 }, (_, i) =>
    mix(mix(a, b, (i % 4) / 3), mix(d, c, (i % 4) / 3), Math.floor(i / 4) / 3),
  );
}

type Matrix = readonly number[];

/** The perspective map that takes the unit square to four points. */
function fromSquare([a, b, c, d]: readonly [Point, Point, Point, Point]): Matrix {
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const x1 = b.x - c.x;
  const y1 = b.y - c.y;
  const x2 = d.x - c.x;
  const y2 = d.y - c.y;
  const det = x1 * y2 - x2 * y1;
  const flat = Math.abs(sx) + Math.abs(sy) < 1e-9 || Math.abs(det) < 1e-12;
  const g = flat ? 0 : (sx * y2 - x2 * sy) / det;
  const h = flat ? 0 : (x1 * sy - sx * y1) / det;
  return [
    b.x - a.x + g * b.x,
    d.x - a.x + h * d.x,
    a.x,
    b.y - a.y + g * b.y,
    d.y - a.y + h * d.y,
    a.y,
    g,
    h,
    1,
  ];
}
function invert(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f, g, h, i] = m as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  return [
    e * i - f * h,
    c * h - b * i,
    b * f - c * e,
    f * g - d * i,
    a * i - c * g,
    c * d - a * f,
    d * h - e * g,
    b * g - a * h,
    a * e - b * d,
  ].map((v) => v / det);
}

const bezier = (t: number) => {
  const u = 1 - t;
  return [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
};
export function onPatch(points: readonly Point[], u: number, v: number): Point {
  const a = bezier(u);
  const b = bezier(v);
  const out = { x: 0, y: 0 };
  for (let i = 0; i < 16; i++) {
    const w = (a[i % 4] as number) * (b[i >> 2] as number);
    out.x += (points[i] as Point).x * w;
    out.y += (points[i] as Point).y * w;
  }
  return out;
}

const CELLS = 32;
/** The patch as a net of points, reaching a little past its edges so that they stay soft. */
function net(p: Extract<Placing, { kind: "warp" }>) {
  const eu = 2 / Math.max(p.from.width, 1);
  const ev = 2 / Math.max(p.from.height, 1);
  const out: { at: Point; u: number; v: number }[] = [];
  for (let j = 0; j <= CELLS; j++) {
    for (let i = 0; i <= CELLS; i++) {
      const u = -eu + ((1 + 2 * eu) * i) / CELLS;
      const v = -ev + ((1 + 2 * ev) * j) / CELLS;
      out.push({
        at: onPatch(p.points, u, v),
        u: p.from.x + u * p.from.width,
        v: p.from.y + v * p.from.height,
      });
    }
  }
  return out;
}

/** Where the moved pixels can end up. */
export function placedBounds(p: Placing): Rect {
  const pts = p.kind === "corners" ? p.points : net(p).map((n) => n.at);
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  const x = Math.min(...xs) - 2;
  const y = Math.min(...ys) - 2;
  return outward({ x, y, width: Math.max(...xs) + 2 - x, height: Math.max(...ys) + 2 - y });
}

/**
 * For every pixel of `rect` (at `scale` full pixels each) the place in the picture its colour comes
 * from; NaN where nothing does.
 */
function origins(p: Placing, rect: Rect, scale: number): Float32Array | null {
  const out = new Float32Array(rect.width * rect.height * 2);
  if (p.kind === "corners") {
    const back = invert(fromSquare(p.points));
    if (!back) return null;
    const [a, b, c, d, e, f, g, h, i] = back as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let y = 0, o = 0; y < rect.height; y++) {
      const py = (rect.y + y + 0.5) * scale;
      for (let x = 0; x < rect.width; x++, o += 2) {
        const px = (rect.x + x + 0.5) * scale;
        const w = g * px + h * py + i;
        const u = (a * px + b * py + c) / w;
        const v = (d * px + e * py + f) / w;
        // Behind the horizon, or far outside.
        const ok = u > -1 && u < 2 && v > -1 && v < 2;
        out[o] = ok ? p.from.x + u * p.from.width : Number.NaN;
        out[o + 1] = ok ? p.from.y + v * p.from.height : Number.NaN;
      }
    }
    return out;
  }
  out.fill(Number.NaN);
  const nodes = net(p);
  const row = CELLS + 1;
  const put = (n: (typeof nodes)[0]) => ({
    x: n.at.x / scale - rect.x - 0.5,
    y: n.at.y / scale - rect.y - 0.5,
    u: n.u,
    v: n.v,
  });
  const triangle = (A: ReturnType<typeof put>, B: typeof A, C: typeof A) => {
    const area = (B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y);
    if (Math.abs(area) < 1e-9) return;
    const left = Math.max(0, Math.ceil(Math.min(A.x, B.x, C.x)));
    const right = Math.min(rect.width - 1, Math.floor(Math.max(A.x, B.x, C.x)));
    const top = Math.max(0, Math.ceil(Math.min(A.y, B.y, C.y)));
    const bottom = Math.min(rect.height - 1, Math.floor(Math.max(A.y, B.y, C.y)));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const s = ((x - A.x) * (C.y - A.y) - (C.x - A.x) * (y - A.y)) / area;
        const t = ((B.x - A.x) * (y - A.y) - (x - A.x) * (B.y - A.y)) / area;
        if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue;
        const o = (y * rect.width + x) * 2;
        out[o] = A.u + (B.u - A.u) * s + (C.u - A.u) * t;
        out[o + 1] = A.v + (B.v - A.v) * s + (C.v - A.v) * t;
      }
    }
  };
  for (let j = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++) {
      const [a, b, c, d] = [
        j * row + i,
        j * row + i + 1,
        (j + 1) * row + i + 1,
        (j + 1) * row + i,
      ].map((k) => put(nodes[k] as (typeof nodes)[0])) as [
        ReturnType<typeof put>,
        ReturnType<typeof put>,
        ReturnType<typeof put>,
        ReturnType<typeof put>,
      ];
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  return out;
}

const cubic = (t: number) => {
  const x = Math.abs(t);
  if (x < 1) return (1.5 * x - 2.5) * x * x + 1;
  return x < 2 ? ((-0.5 * x + 2.5) * x - 4) * x + 2 : 0;
};

/** Pixels of a surface at a level (each level halves the size), in level pixels. */
export type ReadLevel = (level: number, rect: Rect) => Uint8ClampedArray;

/**
 * The placed pixels inside `rect`. Bicubic; where the picture gets smaller it starts from a smaller
 * copy and widens the filter, so fine detail does not turn into speckles.
 */
export function placed(
  read: ReadLevel,
  channels: 1 | 4,
  fill: number,
  p: Placing,
  rect: Rect,
  level: number,
): Uint8ClampedArray {
  const { width, height } = rect;
  const out = new Uint8ClampedArray(width * height * channels);
  if (fill) out.fill(fill);
  const from = origins(p, rect, 2 ** level);
  if (!from) return out;
  // How many source pixels one step covers, in the middle of the values found.
  const steps: number[] = [];
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 2) {
      const u = from[o] as number;
      if (Number.isNaN(u)) continue;
      const v = from[o + 1] as number;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
      if (x + 1 < width && y + 1 < height && ((x ^ y) & 7) === 0) {
        const r = o + 2;
        const d = o + width * 2;
        const s = Math.max(
          Math.hypot((from[r] as number) - u, (from[r + 1] as number) - v),
          Math.hypot((from[d] as number) - u, (from[d + 1] as number) - v),
        );
        if (!Number.isNaN(s)) steps.push(s);
      }
    }
  }
  if (right < left) return out;
  const reachable = intersect(
    { x: left - 4, y: top - 4, width: right - left + 8, height: bottom - top + 8 },
    { x: p.from.x - 4, y: p.from.y - 4, width: p.from.width + 8, height: p.from.height + 8 },
  );
  if (isEmpty(reachable)) return out;
  steps.sort((a, b) => a - b);
  const step = steps[steps.length >> 1] ?? 2 ** level;
  let at = Math.max(0, Math.floor(Math.log2(Math.max(step, 1)) + 1e-6));
  while (reachable.width / 2 ** at > 4096 || reachable.height / 2 ** at > 4096) at++;
  const k = 2 ** at;
  const wide = Math.max(1, step / k);
  const pad = Math.ceil(2 * wide) + 1;
  const area = outward({
    x: reachable.x / k - pad,
    y: reachable.y / k - pad,
    width: reachable.width / k + pad * 2,
    height: reachable.height / k + pad * 2,
  });
  const src = read(at, area);
  const taps = Math.ceil(2 * wide);
  const wx = new Float64Array(taps * 2 + 1);
  const wy = new Float64Array(taps * 2 + 1);
  for (let i = 0, o = 0; i < width * height; i++, o += 2) {
    const u = from[o] as number;
    if (Number.isNaN(u)) continue;
    const sx = u / k - 0.5 - area.x;
    const sy = (from[o + 1] as number) / k - 0.5 - area.y;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    if (ix + taps < 0 || iy + taps < 0 || ix - taps >= area.width || iy - taps >= area.height) {
      continue;
    }
    let tx = 0;
    let ty = 0;
    for (let n = 0; n <= taps * 2; n++) {
      const a = cubic((ix - taps + n - sx) / wide);
      const b = cubic((iy - taps + n - sy) / wide);
      wx[n] = a;
      wy[n] = b;
      tx += a;
      ty += b;
    }
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let m = 0; m <= taps * 2; m++) {
      const w = (wy[m] as number) / ty;
      if (!w) continue;
      const qy = iy - taps + m;
      const inY = qy >= 0 && qy < area.height;
      for (let n = 0; n <= taps * 2; n++) {
        const q = (w * (wx[n] as number)) / tx;
        if (!q) continue;
        const qx = ix - taps + n;
        const inside = inY && qx >= 0 && qx < area.width;
        if (channels === 1) {
          a += q * (inside ? (src[qy * area.width + qx] as number) : fill);
        } else if (inside) {
          const s = (qy * area.width + qx) * 4;
          const sa = (src[s + 3] as number) * q;
          r += (src[s] as number) * sa;
          g += (src[s + 1] as number) * sa;
          b += (src[s + 2] as number) * sa;
          a += sa;
        }
      }
    }
    if (channels === 1) out[i] = a;
    else if (a > 0.25) {
      out[i * 4] = r / a;
      out[i * 4 + 1] = g / a;
      out[i * 4 + 2] = b / a;
      out[i * 4 + 3] = a;
    }
  }
  return out;
}

/** Works a placing out at full size. */
export function bake(
  read: ReadLevel,
  s: Surface,
  p: Placing,
  onTile?: (done: number, all: number) => void,
): Surface {
  const area = placedBounds(p);
  const writer = new Writer(blank(s.channels, s.fill));
  const tiles = [...tilesIn(area)];
  for (const [i, [tx, ty]] of tiles.entries()) {
    const rect = tileRect(tx, ty);
    writer.write(rect, placed(read, s.channels, s.fill, p, rect, 0));
    onTile?.(i + 1, tiles.length);
  }
  return writer.done();
}

/** The rectangle a layer's pixels fill, moved with its offset. */
export const movedBy = (r: Rect, x: number, y: number) => shift(r, x, y);

/** One placing for turning a whole picture by `degrees` around a point and scaling it. */
export function turned(from: Rect, centre: Point, degrees: number, sx: number, sy = sx): Placing {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const points = cornersOf(from).map((q) => {
    const x = (q.x - centre.x) * sx;
    const y = (q.y - centre.y) * sy;
    return { x: centre.x + x * cos - y * sin, y: centre.y + x * sin + y * cos };
  }) as [Point, Point, Point, Point];
  return { kind: "corners", from, points };
}

export const boundsOfAll = (rects: readonly Rect[]): Rect =>
  rects.reduce(union, { x: 0, y: 0, width: 0, height: 0 });
export { TILE };

import type { BezierPath, Vec2 } from "@rune/document";
import type { FrameContent } from "@rune/motion";

/** Shape outlines as cubic segments, so trim, bounds and drawing share one geometry. Pure. */
export type Cubic = readonly [Vec2, Vec2, Vec2, Vec2];
export interface Subpath {
  segments: Cubic[];
  closed: boolean;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ShapeContent = Extract<FrameContent, { type: "shape" }>;

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const plus = (a: Vec2, b: Vec2 | undefined): Vec2 => (b ? [a[0] + b[0], a[1] + b[1]] : a);
export const line = (a: Vec2, b: Vec2): Cubic => [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];

/** Handle length of a quarter circle of radius 1. */
const KAPPA = 0.5522847498307936;

function ellipse(rx: number, ry: number): Subpath {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return {
    closed: true,
    segments: [
      [
        [0, -ry],
        [kx, -ry],
        [rx, -ky],
        [rx, 0],
      ],
      [
        [rx, 0],
        [rx, ky],
        [kx, ry],
        [0, ry],
      ],
      [
        [0, ry],
        [-kx, ry],
        [-rx, ky],
        [-rx, 0],
      ],
      [
        [-rx, 0],
        [-rx, -ky],
        [-kx, -ry],
        [0, -ry],
      ],
    ],
  };
}

/** A closed polygon with its corners rounded by a circular arc of `radius`, where it fits. */
export function roundedPolygon(points: Vec2[], radius: number): Subpath {
  const n = points.length;
  const corners = points.map((v, i) => {
    const a = points[(i + n - 1) % n] as Vec2;
    const b = points[(i + 1) % n] as Vec2;
    const la = Math.hypot(a[0] - v[0], a[1] - v[1]);
    const lb = Math.hypot(b[0] - v[0], b[1] - v[1]);
    if (radius <= 0 || la === 0 || lb === 0) return { from: v, to: v, arc: null };
    const u: Vec2 = [(a[0] - v[0]) / la, (a[1] - v[1]) / la];
    const w: Vec2 = [(b[0] - v[0]) / lb, (b[1] - v[1]) / lb];
    const angle = Math.acos(Math.min(1, Math.max(-1, u[0] * w[0] + u[1] * w[1])));
    const half = Math.tan(angle / 2);
    if (!(half > 1e-6) || angle > Math.PI - 1e-6) return { from: v, to: v, arc: null };
    const d = Math.min(radius / half, la / 2, lb / 2);
    const k = (4 / 3) * Math.tan((Math.PI - angle) / 4) * d * half;
    const from: Vec2 = [v[0] + u[0] * d, v[1] + u[1] * d];
    const to: Vec2 = [v[0] + w[0] * d, v[1] + w[1] * d];
    const arc: Cubic = [
      from,
      [from[0] - u[0] * k, from[1] - u[1] * k],
      [to[0] - w[0] * k, to[1] - w[1] * k],
      to,
    ];
    return { from, to, arc };
  });
  const segments: Cubic[] = [];
  for (let i = 0; i < n; i++) {
    const here = corners[i] as (typeof corners)[number];
    const next = corners[(i + 1) % n] as (typeof corners)[number];
    if (here.arc) segments.push(here.arc);
    if (Math.hypot(next.from[0] - here.to[0], next.from[1] - here.to[1]) > 1e-6) {
      segments.push(line(here.to, next.from));
    }
  }
  return { segments, closed: true };
}

export function pathSubpath(path: BezierPath): Subpath {
  const { points, closed } = path;
  const segments: Cubic[] = [];
  const count = closed && points.length > 1 ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i] as BezierPath["points"][number];
    const b = points[(i + 1) % points.length] as BezierPath["points"][number];
    segments.push(a.o || b.i ? [a.p, plus(a.p, a.o), plus(b.p, b.i), b.p] : line(a.p, b.p));
  }
  return { segments, closed: closed && points.length > 1 };
}

/** The untrimmed outline of a shape layer, around its own centre. */
export function shapeOutline(c: ShapeContent): Subpath {
  if (c.shape === "path") return c.path ? pathSubpath(c.path) : { segments: [], closed: false };
  const rx = Math.abs(c.size[0]) / 2;
  const ry = Math.abs(c.size[1]) / 2;
  if (rx === 0 || ry === 0) return { segments: [], closed: true };
  if (c.shape === "ellipse") return ellipse(rx, ry);
  if (c.shape === "rect") {
    const corners: Vec2[] = [
      [-rx, -ry],
      [rx, -ry],
      [rx, ry],
      [-rx, ry],
    ];
    return roundedPolygon(corners, Math.min(c.radius, rx, ry));
  }
  const star = c.shape === "star";
  const n = Math.max(3, Math.round(c.points)) * (star ? 2 : 1);
  const points: Vec2[] = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = star && i % 2 ? c.inner : 1;
    return [Math.cos(a) * rx * r, Math.sin(a) * ry * r];
  });
  return roundedPolygon(points, c.radius);
}

export function pointAt([a, b, c, d]: Cubic, t: number): Vec2 {
  const r = 1 - t;
  const w0 = r * r * r;
  const w1 = 3 * r * r * t;
  const w2 = 3 * r * t * t;
  const w3 = t * t * t;
  return [
    w0 * a[0] + w1 * b[0] + w2 * c[0] + w3 * d[0],
    w0 * a[1] + w1 * b[1] + w2 * c[1] + w3 * d[1],
  ];
}

function splitAt([a, b, c, d]: Cubic, t: number): [Cubic, Cubic] {
  const ab = lerp(a, b, t);
  const bc = lerp(b, c, t);
  const cd = lerp(c, d, t);
  const abc = lerp(ab, bc, t);
  const bcd = lerp(bc, cd, t);
  const m = lerp(abc, bcd, t);
  return [
    [a, ab, abc, m],
    [m, bcd, cd, d],
  ];
}

/** The piece of a segment between two parameters. */
export function slice(cubic: Cubic, t0: number, t1: number): Cubic {
  const [head] = t1 < 1 ? splitAt(cubic, t1) : [cubic];
  return t0 > 0 ? splitAt(head, t0 / t1)[1] : head;
}

export const STEPS = 48;
/** Length along a segment at each of `STEPS` even parameter steps. */
export function lengthTable(cubic: Cubic): number[] {
  const table = [0];
  let last = cubic[0];
  for (let i = 1; i <= STEPS; i++) {
    const p = pointAt(cubic, i / STEPS);
    table.push((table[i - 1] as number) + Math.hypot(p[0] - last[0], p[1] - last[1]));
    last = p;
  }
  return table;
}

export function parameterAt(table: number[], length: number): number {
  if (length <= 0) return 0;
  let i = 1;
  while (i < STEPS && (table[i] as number) < length) i++;
  const from = table[i - 1] as number;
  const span = (table[i] as number) - from;
  return Math.min(1, (i - 1 + (span > 0 ? (length - from) / span : 0)) / STEPS);
}

/**
 * The drawn part of an outline, as After Effects trims paths: `start` and `end` are fractions of the
 * measured length, `offset` is in turns and wraps around. A closed outline stays one piece across
 * its seam; an open one becomes two.
 */
export function trimSubpath(
  path: Subpath,
  trim: { start: number; end: number; offset: number },
): Subpath[] {
  const lo = Math.min(1, Math.max(0, Math.min(trim.start, trim.end)));
  const hi = Math.min(1, Math.max(0, Math.max(trim.start, trim.end)));
  const span = hi - lo;
  if (span <= 1e-6 || path.segments.length === 0) return [];
  if (span >= 1 - 1e-6) return [path];
  const tables = path.segments.map(lengthTable);
  const total = tables.reduce((sum, t) => sum + (t[STEPS] as number), 0);
  if (total <= 0) return [];
  const from = (((lo + trim.offset) % 1) + 1) % 1;
  const piece = (a: number, b: number): Cubic[] => {
    const out: Cubic[] = [];
    let at = 0;
    path.segments.forEach((segment, i) => {
      const table = tables[i] as number[];
      const length = table[STEPS] as number;
      const s = Math.max(a * total - at, 0);
      const e = Math.min(b * total - at, length);
      at += length;
      if (e - s <= total * 1e-7) return;
      out.push(slice(segment, parameterAt(table, s), parameterAt(table, e)));
    });
    return out;
  };
  const to = from + span;
  if (to <= 1 + 1e-9) return [{ segments: piece(from, Math.min(1, to)), closed: false }];
  const first = piece(from, 1);
  const second = piece(0, to - 1);
  return path.closed
    ? [{ segments: [...first, ...second], closed: false }]
    : [
        { segments: first, closed: false },
        { segments: second, closed: false },
      ];
}

function extrema(a: number, b: number, c: number, d: number): number[] {
  const x = -a + 3 * b - 3 * c + d;
  const y = 2 * (a - 2 * b + c);
  const z = b - a;
  const roots: number[] = [];
  if (Math.abs(x) < 1e-9) {
    if (Math.abs(y) > 1e-9) roots.push(-z / y);
  } else {
    const disc = y * y - 4 * x * z;
    if (disc >= 0) {
      roots.push((-y + Math.sqrt(disc)) / (2 * x), (-y - Math.sqrt(disc)) / (2 * x));
    }
  }
  return roots.filter((t) => t > 0 && t < 1);
}

export function outlineBounds(paths: Subpath[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = ([x, y]: Vec2) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const { segments } of paths) {
    for (const s of segments) {
      add(s[0]);
      add(s[3]);
      for (const i of [0, 1] as const) {
        for (const t of extrema(s[0][i], s[1][i], s[2][i], s[3][i])) add(pointAt(s, t));
      }
    }
  }
  return x1 >= x0
    ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    : { x: 0, y: 0, width: 0, height: 0 };
}

export const grow = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + by * 2,
  height: b.height + by * 2,
});

export function intersect(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The axis-aligned box around a box after a matrix. */
export function transformBox(m: readonly number[], b: Box): Box {
  const [a = 1, c2 = 0, c = 0, d = 1, e = 0, f = 0] = m;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ] as const) {
    xs.push(a * x + c * y + e);
    ys.push(c2 * x + d * y + f);
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

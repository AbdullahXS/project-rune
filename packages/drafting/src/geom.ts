/**
 * Straight and round pieces, exact to the last digits a double holds. Every calculation is made
 * around a point nearby instead of the drawing's zero, so a detail far out on a site plan is as
 * precise as one at the origin.
 */
export type P = readonly [x: number, y: number];

export interface LineSeg {
  k: "l";
  a: P;
  b: P;
}
/** `sweep` in radians, anticlockwise when positive; a full turn is a circle. */
export interface ArcSeg {
  k: "a";
  c: P;
  r: number;
  a0: number;
  sweep: number;
}
export type Seg = LineSeg | ArcSeg;
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const TAU = Math.PI * 2;
/** Two points closer than this are the same point: a millionth of a millimetre. */
export const NEAR = 1e-6;
/** The same, where the coordinates are too large for that many digits. */
export const nearFor = (...of: P[]): number => {
  let far = 0;
  for (const [x, y] of of) far = Math.max(far, Math.abs(x), Math.abs(y));
  return Math.max(NEAR, far * 2 ** -49);
};

export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
export const dot = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: P, b: P): number => a[0] * b[1] - a[1] * b[0];
export const dist = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: P, b: P, t: number): P => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
export const left = (d: P): P => [-d[1], d[0]];
export const unit = (d: P): P => {
  const l = Math.hypot(d[0], d[1]);
  return l > 0 ? [d[0] / l, d[1] / l] : [1, 0];
};
export const angleOf = (d: P): number => Math.atan2(d[1], d[0]);
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;
export const deg = (radians: number): number => (radians * 180) / Math.PI;
/** 0 up to, not including, a full turn. */
export const turn = (a: number): number => {
  const t = a % TAU;
  return t < 0 ? t + TAU : t;
};
/** Exact at the quarter turns, where cos and sin leave a tiny remainder. */
export function polar(degrees: number): P {
  const d = ((degrees % 360) + 360) % 360;
  if (d === 0) return [1, 0];
  if (d === 90) return [0, 1];
  if (d === 180) return [-1, 0];
  if (d === 270) return [0, -1];
  return [Math.cos(rad(d)), Math.sin(rad(d))];
}
export const onCircle = (c: P, r: number, a: number): P => {
  const quarter = a / (Math.PI / 2);
  const q = Math.round(quarter);
  const d = Math.abs(quarter - q) < 1e-15 ? polar(q * 90) : ([Math.cos(a), Math.sin(a)] as const);
  return [c[0] + d[0] * r, c[1] + d[1] * r];
};

export const isFull = (s: ArcSeg): boolean => Math.abs(s.sweep) >= TAU - 1e-12;
export const segStart = (s: Seg): P => (s.k === "l" ? s.a : onCircle(s.c, s.r, s.a0));
export const segEnd = (s: Seg): P => (s.k === "l" ? s.b : onCircle(s.c, s.r, s.a0 + s.sweep));
export const segAt = (s: Seg, t: number): P =>
  s.k === "l" ? lerp(s.a, s.b, t) : onCircle(s.c, s.r, s.a0 + s.sweep * t);
export const segLength = (s: Seg): number =>
  s.k === "l" ? dist(s.a, s.b) : Math.abs(s.sweep) * s.r;
/** Direction of travel. */
export const segTangent = (s: Seg, t: number): P => {
  if (s.k === "l") return unit(sub(s.b, s.a));
  const a = s.a0 + s.sweep * t;
  const d: P = [Math.cos(a), Math.sin(a)];
  return s.sweep >= 0 ? left(d) : [d[1], -d[0]];
};
export const reversed = (s: Seg): Seg =>
  s.k === "l" ? { k: "l", a: s.b, b: s.a } : { ...s, a0: s.a0 + s.sweep, sweep: -s.sweep };
/** The part between two positions along the piece. */
export const segPart = (s: Seg, t0: number, t1: number): Seg =>
  s.k === "l"
    ? {
        k: "l",
        a: t0 === 0 ? s.a : t0 === 1 ? s.b : lerp(s.a, s.b, t0),
        b: t1 === 1 ? s.b : t1 === 0 ? s.a : lerp(s.a, s.b, t1),
      }
    : { ...s, a0: s.a0 + s.sweep * t0, sweep: s.sweep * (t1 - t0) };

/** Where an angle falls on the arc: 0 at its start, 1 at its end, beyond 1 off the arc. */
export function arcParam(s: ArcSeg, angle: number, slack = 1e-12): number {
  const full = Math.abs(s.sweep);
  let d = turn(s.sweep >= 0 ? angle - s.a0 : s.a0 - angle);
  // Just before the start is the start, not a whole turn later.
  if (TAU - d < slack) d = 0;
  return full === 0 ? 0 : d / full;
}

/** Radius and centre of a polyline side from its bulge, or a line when it is straight. */
export function bulgeSeg(a: P, b: P, bulge: number): Seg {
  const chord = dist(a, b);
  if (Math.abs(bulge) < 1e-12 || chord === 0) return { k: "l", a, b };
  const sweep = 4 * Math.atan(bulge);
  const r = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
  // Distance from the middle of the chord to the centre, to the left of a → b.
  const h = (chord * (1 - bulge * bulge)) / (4 * bulge);
  const n = left(unit(sub(b, a)));
  const m = lerp(a, b, 0.5);
  const c: P = [m[0] + n[0] * h, m[1] + n[1] * h];
  return { k: "a", c, r, a0: Math.atan2(a[1] - c[1], a[0] - c[0]), sweep };
}
export const bulgeOf = (s: Seg): number => (s.k === "l" ? 0 : Math.tan(s.sweep / 4));

export function segBox(s: Seg): Box {
  if (s.k === "l") {
    return {
      x0: Math.min(s.a[0], s.b[0]),
      y0: Math.min(s.a[1], s.b[1]),
      x1: Math.max(s.a[0], s.b[0]),
      y1: Math.max(s.a[1], s.b[1]),
    };
  }
  const [cx, cy] = s.c;
  if (isFull(s)) return { x0: cx - s.r, y0: cy - s.r, x1: cx + s.r, y1: cy + s.r };
  const a = segStart(s);
  const b = segEnd(s);
  const box = segBox({ k: "l", a, b });
  for (let q = 0; q < 4; q++) {
    if (arcParam(s, (q * Math.PI) / 2) > 1) continue;
    const p = onCircle(s.c, s.r, (q * Math.PI) / 2);
    box.x0 = Math.min(box.x0, p[0]);
    box.y0 = Math.min(box.y0, p[1]);
    box.x1 = Math.max(box.x1, p[0]);
    box.y1 = Math.max(box.y1, p[1]);
  }
  return box;
}
export const joinBoxes = (boxes: Iterable<Box>): Box | null => {
  let out: Box | null = null;
  for (const b of boxes) {
    if (!out) out = { ...b };
    else {
      out.x0 = Math.min(out.x0, b.x0);
      out.y0 = Math.min(out.y0, b.y0);
      out.x1 = Math.max(out.x1, b.x1);
      out.y1 = Math.max(out.y1, b.y1);
    }
  }
  return out;
};
export const grow = (b: Box, by: number): Box => ({
  x0: b.x0 - by,
  y0: b.y0 - by,
  x1: b.x1 + by,
  y1: b.y1 + by,
});
export const overlaps = (a: Box, b: Box): boolean =>
  a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
export const boxAt = (p: P, by: number): Box =>
  grow({ x0: p[0], y0: p[1], x1: p[0], y1: p[1] }, by);

/** The closest place on the piece, or on its endless line or whole circle. */
export function nearest(s: Seg, p: P, endless = false): { p: P; t: number; d: number } {
  if (s.k === "l") {
    const d = sub(s.b, s.a);
    const l2 = dot(d, d);
    let t = l2 > 0 ? dot(sub(p, s.a), d) / l2 : 0;
    if (!endless) t = Math.max(0, Math.min(1, t));
    // From the closer end, so that nothing is lost on long lines.
    const at: P =
      t <= 0.5
        ? [s.a[0] + d[0] * t, s.a[1] + d[1] * t]
        : [s.b[0] - d[0] * (1 - t), s.b[1] - d[1] * (1 - t)];
    return { p: at, t, d: dist(at, p) };
  }
  const v = sub(p, s.c);
  const t = arcParam(s, angleOf(v));
  if (endless || t <= 1) {
    const at = add(s.c, mul(unit(v), s.r));
    return { p: at, t, d: dist(at, p) };
  }
  const [a, b] = [segStart(s), segEnd(s)];
  return dist(a, p) <= dist(b, p) ? { p: a, t: 0, d: dist(a, p) } : { p: b, t: 1, d: dist(b, p) };
}

export interface Hit {
  p: P;
  /** Positions along the two pieces; outside 0 to 1 only when asked to go on. */
  t: number;
  u: number;
}

function lineLine(s: LineSeg, o: LineSeg): Hit[] {
  const d = sub(s.b, s.a);
  const e = sub(o.b, o.a);
  const w = sub(o.a, s.a);
  const den = cross(d, e);
  // Parallel to within about a billionth of a degree.
  if (Math.abs(den) <= 1e-11 * Math.hypot(...d) * Math.hypot(...e)) return [];
  const t = cross(w, e) / den;
  const u = cross(w, d) / den;
  return [{ p: Math.abs(t) <= 0.5 || t < 0 ? add(s.a, mul(d, t)) : add(s.b, mul(d, t - 1)), t, u }];
}

function lineArc(s: LineSeg, o: ArcSeg): Hit[] {
  const d = sub(s.b, s.a);
  const l = Math.hypot(d[0], d[1]);
  if (l === 0) return [];
  const n: P = [d[0] / l, d[1] / l];
  const w = sub(o.c, s.a);
  const along = dot(w, n);
  const h = cross(n, w);
  const gap = o.r - Math.abs(h);
  const near = nearFor(s.a, o.c);
  if (gap < -near) return [];
  const foot = add(s.a, mul(n, along));
  // A line this close to touching does touch: one point, on the circle.
  const half = gap <= near * 1e-3 ? 0 : Math.sqrt(gap * (o.r + Math.abs(h)));
  const at = half === 0 ? [0] : [-half, half];
  return at.map((k) => {
    const p = add(foot, mul(n, k));
    return { p, t: (along + k) / l, u: arcParam(o, angleOf(sub(p, o.c)), near / (o.r || 1)) };
  });
}

function arcArc(s: ArcSeg, o: ArcSeg): Hit[] {
  const v = sub(o.c, s.c);
  const d = Math.hypot(v[0], v[1]);
  const near = nearFor(s.c, o.c);
  if (d < near) return [];
  const outside = d - s.r - o.r;
  const inside = Math.abs(s.r - o.r) - d;
  if (outside > near || inside > near) return [];
  const n: P = [v[0] / d, v[1] / d];
  const along = (d + ((s.r - o.r) / d) * (s.r + o.r)) / 2;
  const touch = Math.max(outside, inside) > -near * 1e-3;
  const half = touch ? 0 : Math.sqrt(Math.max(0, (s.r - along) * (s.r + along)));
  const foot = add(s.c, mul(n, touch ? Math.sign(along) * s.r : along));
  return (half === 0 ? [0] : [-half, half]).map((k) => {
    const p = add(foot, mul(left(n), k));
    return {
      p,
      t: arcParam(s, angleOf(sub(p, s.c)), near / (s.r || 1)),
      u: arcParam(o, angleOf(sub(p, o.c)), near / (o.r || 1)),
    };
  });
}

/** Position limits with a little slack at the ends, measured in millimetres. */
const within = (s: Seg, t: number, near: number): boolean => {
  const slack = near / (segLength(s) || 1);
  return t >= -slack && t <= 1 + slack;
};

/**
 * Where two pieces meet. `beyond` lets the first, the second or both go on past their ends. Pieces
 * lying on top of each other have no single crossing and give none.
 */
export function crossings(
  s: Seg,
  o: Seg,
  beyond: "none" | "first" | "second" | "both" = "none",
): Hit[] {
  const hits =
    s.k === "l"
      ? o.k === "l"
        ? lineLine(s, o)
        : lineArc(s, o)
      : o.k === "l"
        ? lineArc(o, s).map((h) => ({ p: h.p, t: h.u, u: h.t }))
        : arcArc(s, o);
  const near = nearFor(segStart(s), segStart(o));
  return hits.filter(
    (h) =>
      (beyond === "first" || beyond === "both" || within(s, h.t, near)) &&
      (beyond === "second" || beyond === "both" || within(o, h.u, near)),
  );
}

/** Points of a circle where a line from `p` only touches it. */
export function tangentPoints(p: P, c: P, r: number): P[] {
  const v = sub(p, c);
  const d = Math.hypot(v[0], v[1]);
  if (d < r - nearFor(c) || d === 0) return [];
  if (d <= r + nearFor(c)) return [add(c, mul(unit(v), r))];
  const n = mul(v, 1 / d);
  const along = (r * r) / d;
  const h = (r * Math.sqrt((d - r) * (d + r))) / d;
  return [1, -1].map((side) => add(add(c, mul(n, along)), mul(left(n), h * side)));
}

/** Signed area under the piece as seen from `o`; summed over a closed outline it is the area. */
export function areaUnder(s: Seg, o: P): number {
  if (s.k === "l") return cross(sub(s.a, o), sub(s.b, o)) / 2;
  const chord = cross(sub(segStart(s), o), sub(segEnd(s), o)) / 2;
  return chord + (s.r * s.r * (s.sweep - Math.sin(s.sweep))) / 2;
}

/** Distance along a circle from flat lines that stay within `error` of it. */
export function flatten(s: Seg, error: number): P[] {
  if (s.k === "l") return [s.a, s.b];
  const step = 2 * Math.acos(Math.max(0, 1 - Math.min(1, error / (s.r || 1)))) || 0.1;
  const n = Math.max(2, Math.min(2048, Math.ceil(Math.abs(s.sweep) / step)));
  return Array.from({ length: n + 1 }, (_, i) => segAt(s, i / n));
}

/** Whether a point lies inside a closed outline of lines and arcs, by crossings to its right. */
export function inside(outline: readonly Seg[], p: P): boolean {
  let odd = false;
  const straight = (a: P, b: P) => {
    if (a[1] > p[1] === b[1] > p[1]) return;
    if (cross(sub(b, a), sub(p, a)) > 0 === b[1] > a[1]) odd = !odd;
  };
  for (const s of outline) {
    if (s.k === "l") {
      straight(s.a, s.b);
      continue;
    }
    // The chord, and then once more for a point between the chord and the arc.
    const a = segStart(s);
    const b = segEnd(s);
    if (isFull(s)) {
      if (dist(p, s.c) < s.r) odd = !odd;
      continue;
    }
    straight(a, b);
    if (dist(p, s.c) >= s.r) continue;
    const side = cross(sub(b, a), sub(p, a));
    const bow = s.sweep > 0 ? side < 0 : side > 0;
    if (dist(a, b) === 0 || bow) odd = !odd;
  }
  return odd;
}

import { across, cross, dot, unit, type V3 } from "../vec.ts";

/**
 * Lays a piece of surface with one border flat, with as little stretch as possible.
 *
 * It starts from Tutte's embedding on a circle, which can never fold over, and then lowers the
 * symmetric Dirichlet energy with reweighted steps (Rabinovich et al. 2017, "Scalable Locally
 * Injective Mappings"). Each step stops before the first triangle would turn over (Smith and
 * Schaefer 2015), so no triangle of the result is ever flipped.
 */
export interface Sheet {
  /** Three numbers per point. */
  points: Float64Array;
  /** Three points per triangle, anticlockwise seen from outside. */
  triangles: Uint32Array;
  /** The border, in the direction of the triangles. */
  border: number[];
}

export interface Flat {
  /** Two numbers per point, in the lengths of the surface. */
  uv: Float64Array;
  stretch: Stretch;
}
export interface Stretch {
  /** 4 where nothing is stretched; the mean over the area. */
  mean: number;
  worst: number;
}

/** A sparse symmetric matrix of 2 × 2 blocks, one row of blocks per point. */
class Blocks {
  readonly starts: Uint32Array;
  readonly columns: Uint32Array;
  readonly values: Float64Array;
  /** Where the block of two corners of a triangle is: nine per triangle. */
  readonly slot: Uint32Array;
  readonly size: number;

  constructor(count: number, triangles: Uint32Array) {
    this.size = count;
    const near: number[][] = Array.from({ length: count }, (_, i) => [i]);
    for (let t = 0; t < triangles.length; t += 3) {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const list = near[triangles[t + i]!]!;
          const b = triangles[t + j]!;
          if (!list.includes(b)) list.push(b);
        }
      }
    }
    this.starts = new Uint32Array(count + 1);
    near.forEach((l, i) => {
      this.starts[i + 1] = this.starts[i]! + l.length;
    });
    this.columns = Uint32Array.from(near.flat());
    this.values = new Float64Array(this.columns.length * 4);
    this.slot = new Uint32Array(triangles.length * 3);
    for (let t = 0; t < triangles.length; t += 3) {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const a = triangles[t + i]!;
          this.slot[t * 3 + i * 3 + j] = this.starts[a]! + near[a]!.indexOf(triangles[t + j]!);
        }
      }
    }
  }

  multiply(x: Float64Array, out: Float64Array) {
    const { starts, columns, values } = this;
    for (let i = 0; i < this.size; i++) {
      let u = 0;
      let v = 0;
      const end = starts[i + 1]!;
      for (let k = starts[i]!; k < end; k++) {
        const c = columns[k]! * 2;
        const p = x[c]!;
        const q = x[c + 1]!;
        u += values[k * 4]! * p + values[k * 4 + 1]! * q;
        v += values[k * 4 + 2]! * p + values[k * 4 + 3]! * q;
      }
      out[i * 2] = u;
      out[i * 2 + 1] = v;
    }
  }

  /** Conjugate gradients, prepared with the inverse of the blocks on the diagonal. */
  solve(b: Float64Array, x: Float64Array, tolerance: number, most: number) {
    const n = this.size * 2;
    const inverse = new Float64Array(this.size * 4);
    for (let i = 0; i < this.size; i++) {
      const k = this.starts[i]! * 4;
      const [a, c, d, e] = [0, 1, 2, 3].map((j) => this.values[k + j]!) as [
        number,
        number,
        number,
        number,
      ];
      const det = a * e - c * d || 1;
      inverse.set([e / det, -c / det, -d / det, a / det], i * 4);
    }
    const prepare = (r: Float64Array, z: Float64Array) => {
      for (let i = 0; i < this.size; i++) {
        const p = r[i * 2]!;
        const q = r[i * 2 + 1]!;
        z[i * 2] = inverse[i * 4]! * p + inverse[i * 4 + 1]! * q;
        z[i * 2 + 1] = inverse[i * 4 + 2]! * p + inverse[i * 4 + 3]! * q;
      }
    };
    const dot = (p: Float64Array, q: Float64Array) => {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += p[i]! * q[i]!;
      return sum;
    };
    const [r, z, a] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    this.multiply(x, a);
    for (let i = 0; i < n; i++) r[i] = b[i]! - a[i]!;
    prepare(r, z);
    const p = z.slice();
    let rz = dot(r, z);
    const enough = tolerance * tolerance * Math.max(dot(b, b), 1e-300);
    for (let step = 0; step < most && dot(r, r) > enough; step++) {
      this.multiply(p, a);
      const k = rz / dot(p, a);
      if (!Number.isFinite(k)) break;
      for (let i = 0; i < n; i++) {
        x[i]! += k * p[i]!;
        r[i]! -= k * a[i]!;
      }
      prepare(r, z);
      const next = dot(r, z);
      const beta = next / rz;
      rz = next;
      for (let i = 0; i < n; i++) p[i] = z[i]! + beta * p[i]!;
    }
  }
}

/** Every triangle flat in its own plane: how a function changes over it, and its area. */
function shapesOf({ points, triangles }: Sheet) {
  const count = triangles.length / 3;
  // Rows of the gradient: d/dx and d/dy for each corner.
  const gradient = new Float64Array(count * 6);
  const area = new Float64Array(count);
  for (let t = 0; t < count; t++) {
    const p = [0, 1, 2].map((k) => triangles[t * 3 + k]! * 3);
    const e = (a: number, b: number) =>
      [0, 1, 2].map((k) => points[p[b]! + k]! - points[p[a]! + k]!) as [number, number, number];
    const [u, v] = [e(0, 1), e(0, 2)];
    const long = Math.hypot(...u);
    const x2 = long > 0 ? (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / long : 0;
    const high = Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - x2 * x2));
    // Needles get a little width: they weigh nothing, but must not divide by zero.
    const w = Math.max(long, 1e-12);
    const h = Math.max(high, w * 1e-4);
    area[t] = Math.max((w * h) / 2, 1e-300);
    gradient.set([-1 / w, (x2 / w - 1) / h, 1 / w, -x2 / w / h, 0, 1 / h], t * 6);
  }
  return { gradient, area };
}

/** The four numbers of the change from the flat triangle to its place in `uv`. */
function changeOf(sheet: Sheet, gradient: Float64Array, uv: Float64Array, t: number) {
  let [a, b, c, d] = [0, 0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const p = sheet.triangles[t * 3 + k]! * 2;
    const [gx, gy] = [gradient[t * 6 + k * 2]!, gradient[t * 6 + k * 2 + 1]!];
    a += uv[p]! * gx;
    b += uv[p]! * gy;
    c += uv[p + 1]! * gx;
    d += uv[p + 1]! * gy;
  }
  return [a, b, c, d] as const;
}

/** 4 for a rigid move, more for any stretch or squeeze, without end for a flipped triangle. */
function energyOf(a: number, b: number, c: number, d: number): number {
  const det = a * d - b * c;
  if (!(det > 0)) return Infinity;
  const size = a * a + b * b + c * c + d * d;
  return size + size / (det * det);
}

export function stretchOf(sheet: Sheet, uv: Float64Array): Stretch {
  const { gradient, area } = shapesOf(sheet);
  let [sum, total, worst] = [0, 0, 0];
  area.forEach((w, t) => {
    const e = energyOf(...changeOf(sheet, gradient, uv, t));
    sum += e * w;
    total += w;
    worst = Math.max(worst, e);
  });
  return { mean: sum / total, worst };
}

/** Border on a circle, everything else in the middle of its neighbours. */
export function circle(sheet: Sheet, tolerance = 1e-10): Float64Array {
  const count = sheet.points.length / 3;
  const { border, points } = sheet;
  const at = (i: number) => [0, 1, 2].map((k) => points[border[i % border.length]! * 3 + k]!);
  const lengths = border.map((_, i) => {
    const [a, b] = [at(i), at(i + 1)];
    return Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
  });
  const whole = lengths.reduce((a, b) => a + b, 0) || 1;
  const x = new Float64Array(count * 2);
  const fixed = new Uint8Array(count);
  let way = 0;
  border.forEach((p, i) => {
    const angle = (way / whole) * 2 * Math.PI;
    x[p * 2] = Math.cos(angle);
    x[p * 2 + 1] = Math.sin(angle);
    fixed[p] = 1;
    // Two points in one place would make a triangle without area.
    way += Math.max(lengths[i]!, whole * 1e-6);
  });
  const matrix = new Blocks(count, sheet.triangles);
  const b = new Float64Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [from, to] = [matrix.starts[i]!, matrix.starts[i + 1]!];
    const put = (k: number, v: number) => {
      matrix.values[k * 4] = v;
      matrix.values[k * 4 + 3] = v;
    };
    if (fixed[i]) {
      put(from, 1);
      b[i * 2] = x[i * 2]!;
      b[i * 2 + 1] = x[i * 2 + 1]!;
      continue;
    }
    put(from, to - from - 1);
    for (let k = from + 1; k < to; k++) {
      const c = matrix.columns[k]!;
      if (fixed[c]) {
        b[i * 2]! += x[c * 2]!;
        b[i * 2 + 1]! += x[c * 2 + 1]!;
      } else put(k, -1);
    }
  }
  matrix.solve(b, x, tolerance, 20 * Math.ceil(Math.sqrt(count)) + 200);
  // As large as the surface it stands for.
  const { area } = shapesOf(sheet);
  const k = Math.sqrt(area.reduce((p, q) => p + q, 0) / Math.PI);
  return x.map((v) => v * k);
}

/** Seen straight on. Good to begin with where the surface does not bend away from the viewer. */
function facing({ points, triangles }: Sheet): Float64Array {
  const sum = [0, 0, 0];
  for (let t = 0; t < triangles.length; t += 3) {
    const at = (k: number, i: number) => points[triangles[t + k]! * 3 + i]!;
    for (let i = 0; i < 3; i++) {
      const [j, k] = [(i + 1) % 3, (i + 2) % 3];
      sum[i]! +=
        (at(1, j) - at(0, j)) * (at(2, k) - at(0, k)) -
        (at(1, k) - at(0, k)) * (at(2, j) - at(0, j));
    }
  }
  const n = unit(sum as V3, [0, 0, 1]);
  const u = across(n);
  const v = cross(n, u);
  const out = new Float64Array((points.length / 3) * 2);
  for (let i = 0; i < out.length / 2; i++) {
    const p: V3 = [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
    out[i * 2] = dot(p, u);
    out[i * 2 + 1] = dot(p, v);
  }
  return out;
}

export interface FlattenOptions {
  /** Stop when the mean stretch is down to this, or when it will not get there. */
  enough?: number;
  /** How exact each step is solved. */
  tolerance?: number;
  steps?: number;
  /** Return true to stop: what is there so far is still a valid result. */
  stop?: () => boolean;
}

export function flatten(
  sheet: Sheet,
  { steps = 40, tolerance = 1e-5, enough = 0, stop }: FlattenOptions = {},
): Flat {
  const { gradient, area } = shapesOf(sheet);
  const count = area.length;
  const whole = area.reduce((p, q) => p + q, 0);
  const { triangles } = sheet;
  const size = sheet.points.length / 3;
  const matrix = new Blocks(size, triangles);
  const b = new Float64Array(size * 2);
  const total = (at: Float64Array) => {
    let sum = 0;
    for (let t = 0; t < count; t++) {
      const e = energyOf(...changeOf(sheet, gradient, at, t)) * area[t]!;
      sum += e;
      if (sum === Infinity) break;
    }
    return sum;
  };
  let uv = facing(sheet);
  let energy = total(uv);
  // A triangle seen edge on has no size there: such a start is far away from any good end.
  for (const exact of [1e-6, 1e-10]) {
    if (energy < whole * 40) break;
    uv = circle(sheet, exact);
    energy = total(uv);
  }
  if (energy === Infinity) return { uv, stretch: { mean: Infinity, worst: Infinity } };
  for (let step = 0; step < steps && !stop?.(); step++) {
    matrix.values.fill(0);
    b.fill(0);
    for (let t = 0; t < count; t++) {
      const [ja, jb, jc, jd] = changeOf(sheet, gradient, uv, t);
      // Two turns and two sizes: J = U S V'.
      const [e, f] = [(ja + jd) / 2, (ja - jd) / 2];
      const [g, h] = [(jc + jb) / 2, (jc - jb) / 2];
      const [q, r] = [Math.hypot(e, h), Math.hypot(f, g)];
      const [s1, s2] = [q + r, Math.max(q - r, 1e-12)];
      const [a1, a2] = [Math.atan2(g, f), Math.atan2(h, e)];
      const turn = (a2 + a1) / 2;
      const [cu, su] = [Math.cos(turn), Math.sin(turn)];
      // The nearest turn without any stretch.
      const [cr, sr] = [Math.cos(a2), Math.sin(a2)];
      const weight = (s: number) => (Math.abs(s - 1) < 1e-6 ? 4 : (s - 1 / (s * s * s)) / (s - 1));
      // Bounded, or a single squeezed triangle would drown all others.
      const [w1, w2] = [Math.min(weight(s1), 1e8), Math.min(weight(s2), 1e8)];
      // W'W in the axes of the drawing.
      const m00 = cu * cu * w1 + su * su * w2;
      const m01 = cu * su * (w1 - w2);
      const m11 = su * su * w1 + cu * cu * w2;
      const k = area[t]!;
      for (let i = 0; i < 3; i++) {
        const [gx, gy] = [gradient[t * 6 + i * 2]!, gradient[t * 6 + i * 2 + 1]!];
        for (let j = 0; j < 3; j++) {
          const dotted = (gx * gradient[t * 6 + j * 2]! + gy * gradient[t * 6 + j * 2 + 1]!) * k;
          const at = matrix.slot[t * 9 + i * 3 + j]! * 4;
          matrix.values[at]! += dotted * m00;
          matrix.values[at + 1]! += dotted * m01;
          matrix.values[at + 2]! += dotted * m01;
          matrix.values[at + 3]! += dotted * m11;
        }
        const [rx, ry] = [cr * gx - sr * gy, sr * gx + cr * gy];
        const p = triangles[t * 3 + i]! * 2;
        b[p]! += k * (m00 * rx + m01 * ry);
        b[p + 1]! += k * (m01 * rx + m11 * ry);
      }
    }
    // A sheet can slide freely; a light hold where it is makes the answer one.
    for (let i = 0; i < matrix.size; i++) {
      const at = matrix.starts[i]! * 4;
      const hold = 1e-9 * (matrix.values[at]! + matrix.values[at + 3]!) + 1e-30;
      matrix.values[at]! += hold;
      matrix.values[at + 3]! += hold;
      b[i * 2]! += hold * uv[i * 2]!;
      b[i * 2 + 1]! += hold * uv[i * 2 + 1]!;
    }
    const to = uv.slice();
    matrix.solve(b, to, tolerance, 400);
    const way = to.map((v, i) => v - uv[i]!);
    let k = Math.min(1, 0.9 * furthest(triangles, uv, way));
    let next = uv;
    let better = energy;
    for (let tries = 0; tries < 30; tries++) {
      const at = uv.map((v, i) => v + way[i]! * k);
      const now = total(at);
      if (now < energy) {
        next = at;
        better = now;
        break;
      }
      k /= 2;
    }
    const gain = (energy - better) / whole;
    uv = next;
    energy = better;
    const over = energy / whole - enough;
    if (gain < 1e-5 || (enough > 0 && (over <= 0 || gain < over / 8))) break;
  }
  return { uv, stretch: stretchOf(sheet, uv) };
}

/** How far along `way` until the first triangle has no area left. */
function furthest(triangles: Uint32Array, uv: Float64Array, way: Float64Array): number {
  let most = Infinity;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t]! * 2, triangles[t + 1]! * 2, triangles[t + 2]! * 2];
    const [x1, y1] = [uv[b]! - uv[a]!, uv[b + 1]! - uv[a + 1]!];
    const [x2, y2] = [uv[c]! - uv[a]!, uv[c + 1]! - uv[a + 1]!];
    const [p1, q1] = [way[b]! - way[a]!, way[b + 1]! - way[a + 1]!];
    const [p2, q2] = [way[c]! - way[a]!, way[c + 1]! - way[a + 1]!];
    // The area is a parabola in the distance; its first root ahead is the limit.
    const A = p1 * q2 - q1 * p2;
    const B = x1 * q2 + p1 * y2 - y1 * p2 - q1 * x2;
    const C = x1 * y2 - y1 * x2;
    let root = Infinity;
    if (Math.abs(A) < 1e-300) {
      if (B < 0) root = -C / B;
    } else {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        // Without taking two nearly equal numbers from one another.
        const q = -(B + (B < 0 ? -1 : 1) * Math.sqrt(disc)) / 2;
        for (const r of [q / A, C / q]) if (r > 0 && r < root) root = r;
      }
    }
    most = Math.min(most, root);
  }
  return most;
}

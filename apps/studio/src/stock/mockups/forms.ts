/** Bodies that carry a design: cases, bottles, bags and cloth, worked out as surfaces. */
import { buildMesh, type Mesh } from "@rune/mesh";

export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];
interface Face {
  points: number[];
  material: number;
  uv?: number[];
  smooth: boolean;
}
const TAU = Math.PI * 2;
const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Collects pieces of surface and makes one mesh of them. */
export class Form {
  private readonly points: number[] = [];
  private readonly faces: Face[] = [];

  private add(p: P3): number {
    this.points.push(p[0], p[1], p[2]);
    return this.points.length / 3 - 1;
  }

  /**
   * A net over `at(u, v)`, both from 0 to 1. Seen from outside, u runs to the right and v up.
   * `round` joins the last column to the first. `uv` tells which part of the design lies on it.
   */
  net(
    nu: number,
    nv: number,
    at: (u: number, v: number) => P3,
    o: { material?: number; round?: boolean; flip?: boolean; uv?: [P2, P2] } = {},
  ): this {
    const columns = o.round ? nu : nu + 1;
    const rows: number[][] = [];
    for (let j = 0; j <= nv; j++)
      rows.push(Array.from({ length: columns }, (_, i) => this.add(at(i / nu, j / nv))));
    const [[u0, v0], [u1, v1]] = o.uv ?? [
      [0, 0],
      [1, 1],
    ];
    const U = (i: number) => u0 + ((u1 - u0) * i) / nu;
    const V = (j: number) => v0 + ((v1 - v0) * j) / nv;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const n = (i + 1) % columns;
        const [a, b] = [rows[j] as number[], rows[j + 1] as number[]];
        const points = [a[i], a[n], b[n], b[i]] as number[];
        const uv = [U(i), V(j), U(i + 1), V(j), U(i + 1), V(j + 1), U(i), V(j + 1)];
        this.faces.push({
          points: o.flip ? points.reverse() : points,
          uv: o.flip ? [6, 7, 4, 5, 2, 3, 0, 1].map((k) => uv[k] as number) : uv,
          material: o.material ?? 0,
          smooth: true,
        });
      }
    return this;
  }

  /** A flat lid over a ring of points that runs anticlockwise seen from outside. */
  lid(ring: readonly P3[], material = 0, uv?: readonly P2[]): this {
    this.faces.push({
      points: ring.map((p) => this.add(p)),
      material,
      ...(uv && { uv: uv.flat() as number[] }),
      smooth: false,
    });
    return this;
  }

  /**
   * A plate with round corners, its front towards the viewer and the design on the whole of it.
   * Materials: 0 the front, 1 the rim and the back.
   */
  slab(w: number, h: number, depth: number, corner: number, edge = 0, around = 10): this {
    const ring = (inset: number, z: number) =>
      outline(w - inset * 2, h - inset * 2, Math.max(0.001, corner - inset), around).map(
        ([x, y]): P3 => [x, y, z],
      );
    const steps = edge > 0 ? 4 : 0;
    const rings: P3[][] = [];
    for (let i = 0; i <= steps; i++) {
      const a = steps ? (i / steps) * (Math.PI / 2) : 0;
      rings.push(ring(edge * (1 - Math.sin(a)), -depth / 2 + edge * (1 - Math.cos(a))));
    }
    for (let i = steps; i >= 0; i--) {
      const a = steps ? (i / steps) * (Math.PI / 2) : 0;
      rings.push(ring(edge * (1 - Math.sin(a)), depth / 2 - edge * (1 - Math.cos(a))));
    }
    const n = (rings[0] as P3[]).length;
    this.net(
      n,
      rings.length - 1,
      (u, v) => (rings[Math.round(v * (rings.length - 1))] as P3[])[Math.round(u * n) % n] as P3,
      { material: 1, round: true },
    );
    const front = rings.at(-1) as P3[];
    const [fw, fh] = [w - edge * 2, h - edge * 2];
    this.lid(
      front,
      0,
      front.map(([x, y]) => [x / fw + 0.5, y / fh + 0.5]),
    );
    return this.lid([...(rings[0] as P3[])].reverse(), 1);
  }

  /** A body turned on a wheel: `[radius, height]` from the bottom to the top. */
  turned(profile: readonly P2[], material = 0, around = 72): this {
    return this.net(
      around,
      profile.length - 1,
      (u, v) => {
        const [r, y] = profile[Math.round(v * (profile.length - 1))] as P2;
        const a = u * TAU;
        return [Math.sin(a) * Math.max(r, 1e-4), y, Math.cos(a) * Math.max(r, 1e-4)];
      },
      { material, round: true },
    );
  }

  /** What is glued around a turned body, its middle at the front. `radius(v)` from bottom to top. */
  wrap(
    y0: number,
    y1: number,
    radius: (v: number) => number,
    degrees: number,
    material = 0,
    rows = 1,
  ): this {
    const a = (degrees / 180) * Math.PI;
    const full = degrees >= 360;
    return this.net(
      96,
      rows,
      (u, v) => {
        const at = (u - 0.5) * a;
        return [Math.sin(at) * radius(v), y0 + (y1 - y0) * v, Math.cos(at) * radius(v)];
      },
      { material, round: full },
    );
  }

  /** A cord or a strap along a line; `across` and `thick` are its two half widths. */
  cord(line: readonly P3[], across: number, thick = across, material = 0, up: P3 = [0, 0, 1]) {
    const n = line.length;
    const frames = line.map((p, i) => {
      const a = line[Math.max(0, i - 1)] as P3;
      const b = line[Math.min(n - 1, i + 1)] as P3;
      const t = unit(sub(b, a));
      const side = unit(cross(t, up));
      return { p, side, over: cross(t, side) };
    });
    const at = (u: number, v: number): P3 => {
      const f = frames[Math.round(v * (n - 1))] as (typeof frames)[number];
      const a = u * TAU;
      const [x, y] = [Math.cos(a) * across, Math.sin(a) * thick];
      return [0, 1, 2].map(
        (k) => (f.p[k] as number) + (f.side[k] as number) * x + (f.over[k] as number) * y,
      ) as unknown as P3;
    };
    this.net(12, n - 1, at, { material, round: true });
    const ring = (v: number) => Array.from({ length: 12 }, (_, i) => at(i / 12, v));
    this.lid(ring(0).reverse(), material);
    return this.lid(ring(1), material);
  }

  mesh(): Mesh {
    return buildMesh(this.points, this.faces).mesh;
  }
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: P3): P3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** A rectangle with round corners around 0,0, anticlockwise from the middle of the right side. */
export function outline(w: number, h: number, r: number, around = 10): P2[] {
  const k = Math.min(r, w / 2, h / 2);
  const out: P2[] = [];
  const corners: [number, number, number][] = [
    [w / 2 - k, h / 2 - k, 0],
    [-w / 2 + k, h / 2 - k, 1],
    [-w / 2 + k, -h / 2 + k, 2],
    [w / 2 - k, -h / 2 + k, 3],
  ];
  for (const [x, y, q] of corners)
    for (let i = 0; i <= around; i++) {
      const a = ((q + i / around) * Math.PI) / 2;
      out.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
    }
  return out;
}
/** A smooth line through points, in `n` steps. */
export function through(points: readonly P3[], n: number): P3[] {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))] as P3;
  return Array.from({ length: n + 1 }, (_, s) => {
    const x = (s / n) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(x));
    const t = x - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [0, 1, 2].map((k) => {
      const [p, q, r, z] = [a[k], b[k], c[k], d[k]] as [number, number, number, number];
      return (
        0.5 *
        (2 * q +
          (r - p) * t +
          (2 * p - 5 * q + 4 * r - z) * t * t +
          (3 * q - p - 3 * r + z) * t ** 3)
      );
    }) as unknown as P3;
  });
}

export interface Crease {
  /** Where it begins and ends, how wide and how high it is. */
  from: P2;
  to: P2;
  wide: number;
  high: number;
}
/** Height of cloth or paper at a place: every crease is a soft ridge that thins out at its ends. */
export function creased(list: readonly Crease[]) {
  return (x: number, y: number): number => {
    let z = 0;
    for (const c of list) {
      const [dx, dy] = [c.to[0] - c.from[0], c.to[1] - c.from[1]];
      const long = Math.hypot(dx, dy) || 1;
      const [px, py] = [x - c.from[0], y - c.from[1]];
      const along = (px * dx + py * dy) / long / long;
      const off = (px * dy - py * dx) / long;
      const ends = Math.exp(-(Math.max(0, -along, along - 1) ** 2) * 18);
      const taper = Math.sin(Math.PI * Math.min(1, Math.max(0, along * 0.86 + 0.07))) ** 0.7;
      z += c.high * Math.exp(-((off / c.wide) ** 2)) * ends * taper;
    }
    return z;
  };
}
/** The same numbers every time, between a and b. */
export function dice(seed: number) {
  let s = seed >>> 0;
  return (a = 0, b = 1) => {
    s = mod(s * 1664525 + 1013904223, 4294967296);
    return a + ((b - a) * s) / 4294967296;
  };
}

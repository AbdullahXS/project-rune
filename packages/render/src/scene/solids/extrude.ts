import type { Vec2 } from "@rune/document";
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from "three";
import { area, CORNER, contains, type Ring } from "./outline.ts";

export interface ExtrudeOptions {
  depth: number;
  bevel?: { size: number; profile: "round" | "chamfer"; segments: number };
  /** Length that one repeat of a texture covers. */
  unit: number;
  /**
   * Places of textures as seen from the front, on both ends or also around the edges: for pictures
   * that lie over the whole.
   */
  flat?: "ends" | "all";
}

/** Geometry groups in this order. The back is part of the front's group. */
export const FACES = ["front", "side", "bevel"] as const;

interface Corner {
  p: Vec2;
  /** Outward normals of the edges before and after; the same on a smooth curve. */
  before: Vec2;
  after: Vec2;
  /** Moves inward by one while keeping its distance to both edges. */
  inward: Vec2;
  /** How far the bevel may go here: to the size asked for, or to where the opposite edge's meets. */
  inset: number;
  edges: (readonly [Vec2, Vec2])[];
}

const unit = (x: number, y: number): Vec2 => {
  const size = Math.hypot(x, y) || 1;
  return [x / size, y / size];
};
/** To the right of the way: outward, as areas run anticlockwise and holes clockwise. */
const outward = (a: Vec2, b: Vec2): Vec2 => unit(b[1] - a[1], a[0] - b[0]);

function cornersOf(ring: Ring): Corner[] {
  const n = ring.length;
  return ring.map((p, i) => {
    const last = ring[(i + n - 1) % n] as Vec2;
    const next = ring[(i + 1) % n] as Vec2;
    const edges = [[last, p] as const, [p, next] as const];
    const before = outward(last, p);
    const after = outward(p, next);
    const cos = before[0] * after[0] + before[1] * after[1];
    // Needle points would shoot far away; past this they are cut short.
    const k = -1 / Math.max(1 + cos, 0.08);
    const inward: Vec2 = [(before[0] + after[0]) * k, (before[1] + after[1]) * k];
    if (cos < CORNER) return { p, before, after, inward, inset: 0, edges };
    const smooth = unit(before[0] + after[0], before[1] + after[1]);
    return { p, before: smooth, after: smooth, inward, inset: 0, edges };
  });
}

/** Edges by place, so each point only looks at those near it. */
class EdgeGrid {
  private readonly cells = new Map<number, number[]>();
  /** x and y of both ends, four numbers per edge. */
  private readonly edges: number[] = [];
  /** The question an edge was last looked at for: long edges lie in many cells. */
  private readonly seen: Uint32Array;
  private question = 0;
  private readonly cell: number;

  constructor(rings: Ring[], reach: number) {
    let longest = 0;
    for (const ring of rings) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length] as Vec2;
        this.edges.push(...a, ...b);
        longest = Math.max(longest, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
      });
    }
    this.seen = new Uint32Array(this.edges.length / 4);
    this.cell = Math.max(reach, longest / 32, 1e-3);
    for (let i = 0; i < this.seen.length; i++) {
      const [ax, ay, bx, by] = this.edges.slice(i * 4, i * 4 + 4) as [
        number,
        number,
        number,
        number,
      ];
      const [x0, x1] = [this.row(Math.min(ax, bx)), this.row(Math.max(ax, bx))];
      const [y0, y1] = [this.row(Math.min(ay, by)), this.row(Math.max(ay, by))];
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const list = this.cells.get(x * 1e7 + y);
          if (list) list.push(i);
          else this.cells.set(x * 1e7 + y, [i]);
        }
      }
    }
  }

  private row(v: number): number {
    return Math.floor(v / this.cell);
  }

  /** Whether no edge is nearer to the point than `distance`. */
  clear([x, y]: Vec2, distance: number): boolean {
    const { edges, seen } = this;
    const question = ++this.question;
    const limit = distance * distance;
    if (distance <= 0) return true;
    for (let cx = this.row(x - distance); cx <= this.row(x + distance); cx++) {
      for (let cy = this.row(y - distance); cy <= this.row(y + distance); cy++) {
        for (const i of this.cells.get(cx * 1e7 + cy) ?? []) {
          if (seen[i] === question) continue;
          seen[i] = question;
          const ax = edges[i * 4] as number;
          const ay = edges[i * 4 + 1] as number;
          const dx = (edges[i * 4 + 2] as number) - ax;
          const dy = (edges[i * 4 + 3] as number) - ay;
          const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
          const k = Math.min(1, Math.max(0, t));
          const ex = x - ax - dx * k;
          const ey = y - ay - dy * k;
          if (ex * ex + ey * ey < limit) return false;
        }
      }
    }
    return true;
  }
}

const distanceTo = ([x, y]: Vec2, [a, b]: readonly [Vec2, Vec2]): number => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1);
  const k = Math.min(1, Math.max(0, t));
  return Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k);
};

/** Whether the point, moved in by `d`, is still nearer to its own edges than to any other. */
function fits(grid: EdgeGrid, { p, inward, edges }: Corner, d: number): boolean {
  const at: Vec2 = [p[0] + inward[0] * d, p[1] + inward[1] * d];
  const own = Math.min(...edges.map((edge) => distanceTo(at, edge)));
  // The little tolerance is for curves, whose pieces are not exactly equal.
  return grid.clear(at, own * 0.985 - 1e-4);
}

/**
 * Sets how far each point may move inward. A point stops where it would come closer to another edge
 * than to its own, so thin strokes end in a ridge like chiselled letters and never fold over.
 */
function limitInsets(corners: Corner[], grid: EdgeGrid, size: number) {
  for (const corner of corners) {
    if (fits(grid, corner, size)) {
      corner.inset = size;
      continue;
    }
    let [low, high] = [0, size];
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      if (fits(grid, corner, mid)) low = mid;
      else high = mid;
    }
    // Short of the ridge, so the two sides of a thin stroke never touch.
    corner.inset = low * 0.96;
  }
}

/**
 * Long edges get points where the bevel's limit changes along them. Such a point slides towards the
 * same place on the moved edge, so it never overtakes the corners.
 */
function refine(corners: Corner[], grid: EdgeGrid, size: number): Corner[] {
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length] as Corner;
    const length = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    const edges = [[a.p, b.p] as const];
    const count = Math.min(64, Math.ceil(length / (size * 0.5)));
    const points = Array.from({ length: Math.max(0, count - 1) }, (_, k): Corner => {
      const t = (k + 1) / count;
      const between = (u: Vec2, v: Vec2): Vec2 => [
        u[0] + (v[0] - u[0]) * t,
        u[1] + (v[1] - u[1]) * t,
      ];
      const [x, y] = between(a.after, b.before);
      const normal = unit(x, y);
      const inward = between(a.inward, b.inward);
      return { p: between(a.p, b.p), before: normal, after: normal, inward, inset: 0, edges };
    });
    return points.some((c) => !fits(grid, c, size)) ? [a, ...points] : [a];
  });
}

/** Areas with the holes that belong to them. */
function nest(rings: Ring[]): { outer: number; holes: number[] }[] {
  const areas = rings.map(area);
  const outers = rings
    .map((_, i) => i)
    .filter((i) => (areas[i] as number) > 0)
    // Smallest first, so a hole goes to the innermost area around it.
    .sort((i, j) => (areas[i] as number) - (areas[j] as number));
  const out = new Map(outers.map((i) => [i, { outer: i, holes: [] as number[] }]));
  rings.forEach((ring, i) => {
    if ((areas[i] as number) >= 0) return;
    const home = outers.find((o) => contains(rings[o] as Ring, ring[0] as Vec2));
    if (home !== undefined) out.get(home)?.holes.push(i);
  });
  return [...out.values()];
}

/**
 * Triangles of an area. The triangulator leaves out points on a straight line; here they are put
 * back, or the cap would have cracks along the bevel, where such points differ in height.
 */
function fill(loops: Vector2[][]): [number, number, number][] {
  const [contour = [], ...holes] = loops;
  const next: number[] = [];
  let start = 0;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) next.push(start + ((i + 1) % loop.length));
    start += loop.length;
  }
  const triangles = ShapeUtils.triangulateShape(contour, holes) as [number, number, number][];
  const edges = new Set<number>();
  for (const [a, b, c] of triangles)
    edges
      .add(a * start + b)
      .add(b * start + c)
      .add(c * start + a);
  const loose = (a: number, b: number) => next[a] !== b && !edges.has(b * start + a);
  return triangles.flatMap((triangle) => {
    let pieces = [triangle];
    for (let e = 0; e < 3; e++) {
      const [a, b] = [triangle[e], triangle[(e + 1) % 3]] as [number, number];
      if (!loose(a, b)) continue;
      const skipped: number[] = [];
      for (let i = next[a] as number; i !== b && i !== a; i = next[i] as number) skipped.push(i);
      if (next[skipped.at(-1) ?? a] !== b) continue;
      pieces = pieces.flatMap((piece) => {
        const at = piece.findIndex((v, i) => v === a && piece[(i + 1) % 3] === b);
        if (at < 0) return [piece];
        const tip = piece[(at + 2) % 3] as number;
        const way = [a, ...skipped, b];
        return way.slice(1).map((v, i): [number, number, number] => [way[i] as number, v, tip]);
      });
    }
    return pieces;
  });
}

/**
 * Where strokes are thinner than two bevels the moved outline nearly closes, and the triangulator
 * may then fill the space beside it. The outline before moving has the same points in the same
 * order and is never narrow, so its triangles are used instead.
 */
function fillInside(moved: Vector2[][], before: () => Vector2[][]): [number, number, number][] {
  const direct = fill(moved);
  const points = moved.flat();
  const covered = direct.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [points[a], points[b], points[c]] as [Vector2, Vector2, Vector2];
    return sum + Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / 2;
  }, 0);
  const wanted = moved.reduce((sum, loop) => sum + ShapeUtils.area(loop), 0);
  if (covered <= wanted * 1.001 + 1e-3) return direct;
  const outline = before();
  return shorten(fill(outline), outline.flat());
}

/**
 * Swaps the shared side of two triangles wherever the other diagonal suits their points better
 * (Delaunay). Long triangles would cut across the curve of a stroke and show as flat slabs.
 */
function shorten(
  triangles: [number, number, number][],
  points: Vector2[],
): [number, number, number][] {
  const n = points.length;
  const at = new Map<number, number>();
  const note = (t: number) => {
    const [a, b, c] = triangles[t] as [number, number, number];
    at.set(a * n + b, t)
      .set(b * n + c, t)
      .set(c * n + a, t);
  };
  triangles.forEach((_, t) => {
    note(t);
  });
  const turn = (a: number, b: number, c: number) => {
    const [p, q, r] = [points[a], points[b], points[c]] as [Vector2, Vector2, Vector2];
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  };
  const cosine = (tip: number, a: number, b: number) => {
    const [o, p, q] = [points[tip], points[a], points[b]] as [Vector2, Vector2, Vector2];
    const dot = (p.x - o.x) * (q.x - o.x) + (p.y - o.y) * (q.y - o.y);
    return dot / (o.distanceTo(p) * o.distanceTo(q) || 1);
  };
  const waiting = [...at.keys()];
  // Swapping always ends; the count only guards against rounding.
  for (let left = triangles.length * 50; waiting.length && left > 0; left--) {
    const key = waiting.pop() as number;
    const [a, b] = [Math.floor(key / n), key % n];
    const [t, u] = [at.get(key), at.get(b * n + a)];
    if (t === undefined || u === undefined) continue;
    const c = (triangles[t] as number[]).find((v) => v !== a && v !== b) as number;
    const d = (triangles[u] as number[]).find((v) => v !== a && v !== b) as number;
    // The angles facing the side add up to more than half a turn: the other diagonal is better.
    const [p, q] = [cosine(c, a, b), cosine(d, a, b)];
    if (Math.acos(clamp(p)) + Math.acos(clamp(q)) <= Math.PI + 1e-6) continue;
    if (turn(c, a, d) <= 1e-9 || turn(d, b, c) <= 1e-9) continue;
    at.delete(key);
    at.delete(b * n + a);
    triangles[t] = [c, a, d];
    triangles[u] = [d, b, c];
    note(t);
    note(u);
    waiting.push(c * n + a, a * n + d, d * n + b, b * n + c);
  }
  return triangles;
}
const clamp = (v: number) => Math.min(1, Math.max(-1, v));

class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly index: [number[], number[], number[]] = [[], [], []];

  vertex(x: number, y: number, z: number, n: readonly number[], u: number, v: number): number {
    this.position.push(x, y, z);
    this.normal.push(n[0] as number, n[1] as number, n[2] as number);
    this.uv.push(u, v);
    return this.position.length / 3 - 1;
  }
  triangle(face: 0 | 1 | 2, a: number, b: number, c: number) {
    this.index[face].push(a, b, c);
  }
  done(): BufferGeometry {
    const geometry = new BufferGeometry();
    const attribute = (data: number[], size: number) =>
      new BufferAttribute(new Float32Array(data), size);
    geometry.setAttribute("position", attribute(this.position, 3));
    geometry.setAttribute("normal", attribute(this.normal, 3));
    geometry.setAttribute("uv", attribute(this.uv, 2));
    geometry.setIndex(this.index.flat());
    let start = 0;
    this.index.forEach((list, face) => {
      if (list.length) geometry.addGroup(start, list.length, face);
      start += list.length;
    });
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** One row of the profile from the wall to the front: how far in, how high, and its direction. */
interface Row {
  inset: number;
  z: number;
  out: number;
  up: number;
}

/** The bevel's rows for a point that may go in by `inset`. Most points share the full one. */
function profiles(bevel: NonNullable<ExtrudeOptions["bevel"]>, height: number) {
  const known = new Map<number, Row[]>();
  return (inset: number): Row[] => {
    let rows = known.get(inset);
    if (!rows) {
      rows = profile(bevel, height, inset);
      known.set(inset, rows);
    }
    return rows;
  };
}

function profile(
  bevel: NonNullable<ExtrudeOptions["bevel"]>,
  height: number,
  inset: number,
): Row[] {
  const { size, segments } = bevel;
  if (bevel.profile === "chamfer") {
    const [out, up] = unit(height, size);
    return [0, 1].map((k) => ({ inset: inset * k, z: (inset / size) * height * k, out, up }));
  }
  const end = Math.acos(1 - Math.min(1, inset / size));
  return Array.from({ length: segments + 1 }, (_, i) => {
    const a = (end * i) / segments;
    const [out, up] = unit(Math.cos(a) / size, Math.sin(a) / height);
    return { inset: size * (1 - Math.cos(a)), z: height * Math.sin(a), out, up };
  });
}

/**
 * A solid from an area, the middle of its depth at z = 0. The bevel cuts into the area, so letters
 * keep their weight. Depth 0 gives a flat sheet with two sides.
 */
export function extrude(rings: Ring[], options: ExtrudeOptions): BufferGeometry {
  const depth = Math.max(0, options.depth);
  const half = depth / 2;
  const given = options.bevel;
  // A bevel higher than half the depth would pass through the back's.
  const height = Math.min(given?.size ?? 0, half);
  const bevel = given && given.size > 1e-3 && height > 1e-3 ? given : undefined;
  const k = 1 / options.unit;
  const build = new Builder();
  const rows = bevel ? profiles(bevel, height) : undefined;

  let all = rings.map(cornersOf);
  if (bevel) {
    const grid = new EdgeGrid(rings, bevel.size);
    all = all.map((corners) => refine(corners, grid, bevel.size));
    for (const corners of all) limitInsets(corners, grid, bevel.size);
  }

  if (depth > 0)
    for (const corners of all) walls(build, corners, half, height, rows, k, options.flat === "all");
  for (const { outer, holes } of nest(rings)) {
    const loops = [outer, ...holes].map((i) => all[i] as Corner[]);
    const flat = loops.map((loop) =>
      loop.map((c) => new Vector2(c.p[0] + c.inward[0] * c.inset, c.p[1] + c.inward[1] * c.inset)),
    );
    const outline = () => loops.map((loop) => loop.map((c) => new Vector2(...c.p)));
    const triangles = bevel ? fillInside(flat, outline) : fill(flat);
    const corners = loops.flat();
    for (const side of depth > 0 || !bevel ? [1, -1] : [1]) {
      const ids = flat.flat().map(({ x, y }, i) => {
        const inset = (corners[i] as Corner).inset;
        const low = rows ? height - (rows(inset).at(-1) as Row).z : 0;
        return build.vertex(
          x,
          y,
          side * (half - low),
          [0, 0, side],
          x * k * (options.flat ? 1 : side),
          y * k,
        );
      });
      for (const [a, b, c] of triangles) {
        const [i, j, l] = [ids[a], ids[b], ids[c]] as [number, number, number];
        if (side > 0) build.triangle(0, i, j, l);
        else build.triangle(0, i, l, j);
      }
    }
  }
  return build.done();
}

/** The wall around one outline and, with a bevel, the rounded or cut edges on both sides. */
function walls(
  build: Builder,
  corners: Corner[],
  half: number,
  height: number,
  bevel: ((inset: number) => Row[]) | undefined,
  k: number,
  flat: boolean,
) {
  const n = corners.length;
  let along = 0;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % n] as Corner;
    const length = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    const ends = [
      { c: a, n: a.after, u: along * k },
      { c: b, n: b.before, u: (along + length) * k },
    ] as const;
    along += length;
    const column = (e: (typeof ends)[number], rows: Row[], side: number) =>
      rows.map((r) => {
        const x = e.c.p[0] + e.c.inward[0] * r.inset;
        const y = e.c.p[1] + e.c.inward[1] * r.inset;
        const z = side * (half - height + r.z);
        const normal = [e.n[0] * r.out, e.n[1] * r.out, side * r.up];
        return build.vertex(x, y, z, normal, flat ? x * k : e.u, (flat ? y : z) * k);
      });
    const strip = (face: 1 | 2, left: number[], right: number[], flip: boolean) => {
      for (let j = 1; j < left.length; j++) {
        const quad = [left[j - 1], right[j - 1], right[j], left[j]] as [
          number,
          number,
          number,
          number,
        ];
        const [p, q, r, s] = flip ? [quad[1], quad[0], quad[3], quad[2]] : quad;
        build.triangle(face, p, q, r);
        build.triangle(face, p, r, s);
      }
    };
    const flatWall: Row[] = [{ inset: 0, z: 0, out: 1, up: 0 }];
    if (half - height > 1e-6) {
      const [left, right] = ends.map((e) => [
        ...column(e, flatWall, -1),
        ...column(e, flatWall, 1),
      ]) as [number[], number[]];
      strip(1, left, right, false);
    }
    if (!bevel) return;
    for (const side of [1, -1]) {
      const [left, right] = ends.map((e) => column(e, bevel(e.c.inset), side)) as [
        number[],
        number[],
      ];
      strip(2, left, right, side < 0);
    }
  });
}

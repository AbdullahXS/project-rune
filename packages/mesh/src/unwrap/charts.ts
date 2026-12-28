import { type Mesh, SEAM } from "../mesh.ts";
import { faceArea, faceNormals, triangulate } from "../surface.ts";
import { dot, type V3 } from "../vec.ts";
import type { Sheet } from "./flatten.ts";

/** Pieces of a surface that are laid flat one by one, and the cuts between them. */

/** Asked for again with every piece that is tried. */
const known = new WeakMap<Mesh, Float64Array>();
export function normalsOf(mesh: Mesh): Float64Array {
  let normals = known.get(mesh);
  if (!normals) {
    normals = faceNormals(mesh);
    known.set(mesh, normals);
  }
  return normals;
}
const normalOf = (n: Float64Array, f: number): V3 => [n[f * 3]!, n[f * 3 + 1]!, n[f * 3 + 2]!];

/** Faces joined over edges that are not cut. */
export function partsOf(
  mesh: Mesh,
  cut: ReadonlySet<number>,
  among?: readonly number[],
): number[][] {
  const allowed = among && new Set(among);
  const seen = new Uint8Array(mesh.faceCount);
  const out: number[][] = [];
  for (const f of among ?? Array.from({ length: mesh.faceCount }, (_, i) => i)) {
    if (seen[f]) continue;
    seen[f] = 1;
    const part = [f];
    for (const at of part) {
      for (let h = mesh.starts[at]!; h < mesh.starts[at + 1]!; h++) {
        const t = mesh.twin[h]!;
        if (t < 0 || cut.has(mesh.edge(h))) continue;
        const g = mesh.faceOf[t]!;
        if (seen[g] || (allowed && !allowed.has(g))) continue;
        seen[g] = 1;
        part.push(g);
      }
    }
    out.push(part);
  }
  return out;
}

export const markedSeams = (mesh: Mesh): Set<number> =>
  new Set(mesh.edges().filter((h) => mesh.marks[h]! & SEAM));

/** What a part becomes when its cuts are opened: every point may be there several times. */
export interface Opened {
  sheet: Sheet;
  /** The point of the sheet at each corner, by half-edge. */
  corner: Map<number, number>;
  /** Border loops, and whether the sheet can be laid flat: one border and no handle. */
  loops: number;
  disc: boolean;
}

export function open(mesh: Mesh, faces: readonly number[], cut: ReadonlySet<number>): Opened {
  const own = new Set(faces);
  const joined = (h: number) => {
    const t = mesh.twin[h]!;
    return t >= 0 && own.has(mesh.faceOf[t]!) && !cut.has(mesh.edge(h));
  };
  const corner = new Map<number, number>();
  const points: number[] = [];
  for (const f of faces) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      if (corner.has(h)) continue;
      const id = points.length / 3;
      points.push(...mesh.point(mesh.from(h)));
      // Around the point both ways until a cut.
      corner.set(h, id);
      for (let at = h; ; ) {
        const back = mesh.prev(at);
        if (!joined(back)) break;
        at = mesh.twin[back]!;
        if (corner.has(at)) break;
        corner.set(at, id);
      }
      for (let at = h; joined(at); ) {
        at = mesh.next(mesh.twin[at]!);
        if (corner.has(at)) break;
        corner.set(at, id);
      }
    }
  }
  const triangles: number[] = [];
  const normals = normalsOf(mesh);
  const after = new Map<number, number>();
  let edges = 0;
  for (const f of faces) {
    const from = mesh.starts[f]!;
    const loop = mesh.loop(f).map((p) => mesh.point(p));
    for (const t of triangulate(loop, normalOf(normals, f))) {
      triangles.push(...t.map((i) => corner.get(from + i)!));
    }
    for (let h = from; h < mesh.starts[f + 1]!; h++) {
      if (joined(h)) edges += 0.5;
      else {
        edges++;
        after.set(corner.get(h)!, corner.get(mesh.next(h))!);
      }
    }
  }
  const loops: number[][] = [];
  const seen = new Set<number>();
  for (const p of after.keys()) {
    if (seen.has(p)) continue;
    const loop: number[] = [];
    for (let at: number | undefined = p; at !== undefined && !seen.has(at); at = after.get(at)) {
      seen.add(at);
      loop.push(at);
    }
    loops.push(loop);
  }
  const euler = points.length / 3 - edges + faces.length;
  return {
    sheet: {
      points: Float64Array.from(points),
      triangles: Uint32Array.from(triangles),
      border: loops[0] ?? [],
    },
    corner,
    loops: loops.length,
    disc: loops.length === 1 && euler === 1,
  };
}

/**
 * Cuts that turn a part with holes or handles into one that can be laid flat. All faces are first
 * joined into a tree over the edges where a cut would hurt most; the edges left over are cuts, and
 * those that lead nowhere are taken back.
 */
export function openingCuts(
  mesh: Mesh,
  faces: readonly number[],
  cut: ReadonlySet<number>,
): Set<number> {
  const own = new Set(faces);
  const normals = normalsOf(mesh);
  const inner: { h: number; keep: number }[] = [];
  const degree = new Map<number, Set<number>>();
  const border = new Set<number>();
  for (const f of faces) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const t = mesh.twin[h]!;
      const joined = t >= 0 && own.has(mesh.faceOf[t]!) && !cut.has(mesh.edge(h));
      if (!joined) {
        border.add(mesh.from(h));
        border.add(mesh.to(h));
      } else if (mesh.edge(h) === h) {
        const [a, b] = [mesh.point(mesh.from(h)), mesh.point(mesh.to(h))];
        const turn = 1 - dot(normalOf(normals, f), normalOf(normals, mesh.faceOf[t]!));
        const long = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        // A cut hides best in a sharp edge, and a short one is better than a long one.
        inner.push({ h, keep: long / (0.05 + turn) });
      }
    }
  }
  inner.sort((a, b) => b.keep - a.keep || a.h - b.h);
  const parent = new Map(faces.map((f) => [f, f]));
  const root = (f: number): number => {
    let at = f;
    while (parent.get(at) !== at) {
      parent.set(at, parent.get(parent.get(at)!)!);
      at = parent.get(at)!;
    }
    return at;
  };
  const left = new Set<number>();
  for (const { h } of inner) {
    const [a, b] = [root(mesh.faceOf[h]!), root(mesh.faceOf[mesh.twin[h]!]!)];
    if (a !== b) parent.set(a, b);
    else {
      left.add(h);
      for (const p of [mesh.from(h), mesh.to(h)]) {
        const at = degree.get(p);
        if (at) at.add(h);
        else degree.set(p, new Set([h]));
      }
    }
  }
  const ends = [...degree].filter(([p, at]) => at.size === 1 && !border.has(p)).map(([p]) => p);
  while (ends.length) {
    const p = ends.pop()!;
    const [h] = degree.get(p) ?? [];
    if (h === undefined) continue;
    const q = mesh.from(h) === p ? mesh.to(h) : mesh.from(h);
    left.delete(h);
    degree.get(p)!.delete(h);
    const other = degree.get(q)!;
    other.delete(h);
    if (other.size === 1 && !border.has(q)) ends.push(q);
  }
  return left;
}

/** Smallest first. */
class Queue {
  private readonly keys: number[] = [];
  private readonly items: number[] = [];
  push(key: number, item: number) {
    let i = this.keys.length;
    for (; i > 0; ) {
      const up = (i - 1) >> 1;
      if (this.keys[up]! <= key) break;
      this.keys[i] = this.keys[up]!;
      this.items[i] = this.items[up]!;
      i = up;
    }
    this.keys[i] = key;
    this.items[i] = item;
  }
  pop(): number | undefined {
    const top = this.items[0];
    const key = this.keys.pop();
    const item = this.items.pop();
    const size = this.keys.length;
    if (key === undefined || item === undefined || !size) return top;
    let i = 0;
    for (;;) {
      let down = i * 2 + 1;
      if (down >= size) break;
      if (down + 1 < size && this.keys[down + 1]! < this.keys[down]!) down++;
      if (this.keys[down]! >= key) break;
      this.keys[i] = this.keys[down]!;
      this.items[i] = this.items[down]!;
      i = down;
    }
    this.keys[i] = key;
    this.items[i] = item;
    return top;
  }
}

/**
 * Parts that are nearly flat, from the shape alone: each grows from a face over the neighbours that
 * look most the same way, while they are within `spread` degrees of its mean direction. All then
 * grow once more side by side from their middles, which gives them even outlines (after Cohen-
 * Steiner et al. 2004, "Variational Shape Approximation").
 */
export function flatParts(
  mesh: Mesh,
  faces: readonly number[],
  cut: ReadonlySet<number>,
  spread = 50,
): number[][] {
  const normals = normalsOf(mesh);
  const limit = Math.cos((spread * Math.PI) / 180);
  const own = new Set(faces);
  const home = new Map<number, number>();
  const area = new Map(faces.map((f) => [f, faceArea(mesh, f)]));
  let parts: { sum: V3; faces: number[] }[] = [];
  const way = (id: number): V3 => {
    const s = parts[id]!.sum;
    const size = Math.hypot(...s) || 1;
    return [s[0] / size, s[1] / size, s[2] / size];
  };
  const near = (f: number, visit: (g: number) => void) => {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const t = mesh.twin[h]!;
      if (t < 0 || cut.has(mesh.edge(h))) continue;
      const g = mesh.faceOf[t]!;
      if (own.has(g) && !home.has(g)) visit(g);
    }
  };
  // Entries are a face and the part that asks for it, in one number.
  const queue = new Queue();
  const ask = (id: number, f: number, fixed?: V3) => {
    const to = fixed ?? way(id);
    near(f, (g) => {
      const same = dot(normalOf(normals, g), to);
      if (same >= limit) queue.push(1 - same, id * mesh.faceCount + g);
    });
  };
  const take = (id: number, f: number) => {
    const n = normalOf(normals, f);
    const w = area.get(f)!;
    const part = parts[id]!;
    home.set(f, id);
    part.faces.push(f);
    part.sum = [part.sum[0] + n[0] * w, part.sum[1] + n[1] * w, part.sum[2] + n[2] * w];
  };
  const grow = (fixed?: readonly V3[]) => {
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      const f = next % mesh.faceCount;
      const id = Math.floor(next / mesh.faceCount);
      if (home.has(f) || dot(normalOf(normals, f), fixed?.[id] ?? way(id)) < limit) continue;
      take(id, f);
      ask(id, f, fixed?.[id]);
    }
  };
  const rest = () => {
    for (const f of largest) {
      if (home.has(f)) continue;
      const id = parts.push({ sum: [0, 0, 0], faces: [] }) - 1;
      take(id, f);
      ask(id, f);
      grow();
    }
  };
  // Large faces lead: small ones beside them belong to them.
  const largest = [...faces].sort((a, b) => area.get(b)! - area.get(a)! || a - b);
  rest();
  for (let round = 0; round < 3 && parts.length > 1; round++) {
    const ways = parts.map((_, id) => way(id));
    const seeds = parts.map(({ faces: list }, id) =>
      list.reduce((best, f) =>
        dot(normalOf(normals, f), ways[id]!) > dot(normalOf(normals, best), ways[id]!) + 1e-9
          ? f
          : best,
      ),
    );
    home.clear();
    parts = seeds.map(() => ({ sum: [0, 0, 0] as V3, faces: [] }));
    seeds.forEach((f, id) => {
      take(id, f);
    });
    seeds.forEach((f, id) => {
      ask(id, f, ways[id]);
    });
    grow(ways);
    rest();
  }
  return parts.map((p) => p.faces);
}

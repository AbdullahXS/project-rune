import { type Mesh, MeshError, SEAM } from "../mesh.ts";
import { area } from "../surface.ts";
import {
  flatParts,
  markedSeams,
  normalsOf,
  type Opened,
  open,
  openingCuts,
  partsOf,
} from "./charts.ts";
import { flatten } from "./flatten.ts";
import { overlaps, type PackOptions, pack, upright } from "./pack.ts";

/** Lays a mesh flat for textures: finds cuts, flattens each piece, and packs the pieces. */

export interface UnwrapOptions extends PackOptions {
  /** Cut only where seams are marked, and where a piece could not be laid flat without. */
  marked?: boolean;
  /** 0 to 1 while it works. */
  onProgress?: (done: number) => void;
}
export interface Unwrapped {
  mesh: Mesh;
  pieces: number;
  /** Mean change of lengths over the surface, in per cent. 0 is none. */
  stretch: number;
  /** Share of the square that is used. */
  filled: number;
}

interface Laid {
  faces: number[];
  opened: Opened;
  uv: Float64Array;
  mean: number;
  area: number;
}

const LIMIT = 400_000;
/** As flat as people expect: 4 is no change at all, 4.2 about 11 % in one direction. */
const GOOD = 4.12;
/** Over a sharp edge a cut does not show, so nothing is stretched to avoid one. */
const EXACT = 4.001;
const SHARP_TURN = Math.cos((40 * Math.PI) / 180);
/** A piece must fill this much of the box around it, or it wastes the picture. */
const FULL = 0.42;

/** From the measure of flattening to a change of length people can picture. */
export const asPercent = (mean: number) => Math.sqrt(Math.max(0, mean - 4)) * 50;

export function unwrap(mesh: Mesh, options: UnwrapOptions = {}): Unwrapped {
  if (!mesh.faceCount) throw new MeshError("The mesh has no faces.");
  if (mesh.cornerCount > LIMIT * 4) {
    throw new MeshError("The mesh is too fine to be laid flat. Lower its number of faces first.");
  }
  const { stop, onProgress } = options;
  const cut = options.marked ? markedSeams(mesh) : new Set<number>();
  const laid: Laid[] = [];
  const parts = partsOf(mesh, cut);
  const total = mesh.faceCount;
  let done = 0;
  for (const part of parts) {
    if (options.marked) laid.push(...layMarked(mesh, part, cut, stop));
    else laid.push(...layFreely(mesh, part, cut, stop));
    done += part.length;
    onProgress?.((done / total) * 0.9);
    if (stop?.()) throw new DOMException("Stopped", "AbortError");
  }
  const { uv, filled } = pack(
    laid.map(({ uv, opened }) => ({ uv, triangles: opened.sheet.triangles })),
    options,
  );
  const out = new Float32Array(mesh.cornerCount * 2);
  const marks = mesh.marks.slice();
  const home = new Int32Array(mesh.faceCount);
  laid.forEach(({ faces, opened }, i) => {
    for (const f of faces) home[f] = i;
    for (const [h, p] of opened.corner) {
      out[h * 2] = uv[i]![p * 2]!;
      out[h * 2 + 1] = uv[i]![p * 2 + 1]!;
    }
  });
  // What was cut is marked, so that it can be seen, changed, and done again the same way.
  for (let h = 0; h < mesh.cornerCount; h++) {
    const t = mesh.twin[h]!;
    if (t < 0) continue;
    const f = laid[home[mesh.faceOf[h]!]!]!.opened.corner;
    const apart = f.get(h) !== f.get(mesh.next(t)) || f.get(mesh.next(h)) !== f.get(t);
    marks[h] =
      home[mesh.faceOf[h]!] !== home[mesh.faceOf[t]!] || apart
        ? marks[h]! | SEAM
        : marks[h]! & ~SEAM;
  }
  const whole = laid.reduce((s, l) => s + l.area, 0) || 1;
  const mean = laid.reduce((s, l) => s + l.mean * l.area, 0) / whole;
  onProgress?.(1);
  return {
    mesh: mesh.with({ uv: out, marks }),
    pieces: laid.length,
    stretch: asPercent(mean),
    filled,
  };
}

const compact = ({ uv, area }: Laid, widest: number) => {
  const { width, height } = upright(uv);
  return width <= widest && area >= FULL * width * height;
};

const sizeOf = (opened: Opened) => {
  const { points, triangles } = opened.sheet;
  let sum = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const at = (k: number, i: number) => points[triangles[t + k]! * 3 + i]!;
    const [u, v] = [0, 1].map((k) => [0, 1, 2].map((i) => at(k + 1, i) - at(0, i))) as [
      number[],
      number[],
    ];
    sum +=
      Math.hypot(
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ) / 2;
  }
  return sum;
};

/** One piece laid flat, with more cuts where it is closed or has holes. */
function lay(
  mesh: Mesh,
  faces: number[],
  cut: ReadonlySet<number>,
  /** For a try: stops as soon as the piece is this flat, or will not become so. */
  enough: number,
  stop?: () => boolean,
): Laid | null {
  let opened = open(mesh, faces, cut);
  if (!opened.disc) {
    const more = openingCuts(mesh, faces, cut);
    opened = open(mesh, faces, new Set([...cut, ...more]));
    if (!opened.disc) return null;
  }
  const { uv, stretch } = flatten(opened.sheet, {
    ...(enough > 0 && { steps: 12, tolerance: 1e-2, enough }),
    ...(stop && { stop }),
  });
  if (!Number.isFinite(stretch.mean)) return null;
  return { faces, opened, uv, mean: stretch.mean, area: sizeOf(opened) };
}

/** Two halves: faces nearer to one of two far ends, walking from face to face. */
function halves(mesh: Mesh, faces: number[], cut: ReadonlySet<number>): number[][] {
  const own = new Set(faces);
  const walk = (starts: number[]) => {
    const from = new Map(starts.map((f, i) => [f, i]));
    const queue = [...starts];
    for (const f of queue) {
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        const t = mesh.twin[h]!;
        if (t < 0 || cut.has(mesh.edge(h))) continue;
        const g = mesh.faceOf[t]!;
        if (!own.has(g) || from.has(g)) continue;
        from.set(g, from.get(f)!);
        queue.push(g);
      }
    }
    return { from, last: queue.at(-1)! };
  };
  const a = walk([faces[0]!]).last;
  const b = walk([a]).last;
  if (a === b) return [faces];
  const { from } = walk([a, b]);
  return [0, 1].map((i) => faces.filter((f) => from.get(f) === i)).filter((l) => l.length);
}

/** A piece on its own is always possible in the end: a single face is flat. */
function split(
  mesh: Mesh,
  faces: number[],
  cut: ReadonlySet<number>,
  stop?: () => boolean,
): Laid[] {
  const made = lay(mesh, faces, cut, 0, stop);
  if (
    made &&
    (faces.length === 1 || !overlaps({ uv: made.uv, triangles: made.opened.sheet.triangles }))
  ) {
    return [made];
  }
  if (faces.length === 1) throw new MeshError("A face of the mesh has no shape.");
  const parts = halves(mesh, faces, cut).flatMap((half) => partsOf(mesh, cut, half));
  if (parts.length < 2) return faces.flatMap((f) => split(mesh, [f], cut, stop));
  return parts.flatMap((p) => split(mesh, p, cut, stop));
}

const layMarked = split;

/** Nearly flat pieces first; then neighbours are joined again as long as that costs little. */
function layFreely(
  mesh: Mesh,
  part: number[],
  cut: ReadonlySet<number>,
  stop?: () => boolean,
): Laid[] {
  const pieces = flatParts(mesh, part, cut).flatMap((faces) => split(mesh, faces, cut, stop));
  // Trying costs a flattening each time, so the whole is bounded by the size of the mesh.
  let budget = Math.max(200_000, mesh.faceCount * 12);
  const live = new Map(pieces.map((p, i) => [i, p]));
  const home = new Map<number, number>();
  for (const [i, p] of live) for (const f of p.faces) home.set(f, i);
  const widest = 1.3 * Math.sqrt(area(mesh));
  const normals = normalsOf(mesh);
  const refused = new Set<string>();
  let nextId = pieces.length;
  while (live.size > 1 && budget > 0 && !stop?.()) {
    const borders = new Map<
      string,
      { a: number; b: number; long: number; worth: number; flat: number }
    >();
    for (const [i, p] of live) {
      for (const f of p.faces) {
        for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
          const t = mesh.twin[h]!;
          if (t < 0 || t < h || cut.has(mesh.edge(h))) continue;
          const j = home.get(mesh.faceOf[t]!)!;
          if (j === i) continue;
          const [a, b] = i < j ? [i, j] : [j, i];
          const key = `${a},${b}`;
          if (refused.has(key)) continue;
          const [p0, p1] = [mesh.point(mesh.from(h)), mesh.point(mesh.to(h))];
          const long = Math.hypot(p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]);
          // Joining over a gentle bend is worth more than over a sharp edge.
          let turn = 0;
          for (let k = 0; k < 3; k++) {
            turn += normals[f * 3 + k]! * normals[mesh.faceOf[t]! * 3 + k]!;
          }
          const at = borders.get(key) ?? { a, b, long: 0, worth: 0, flat: 0 };
          at.long += long;
          at.flat += long * turn;
          at.worth += long * (1.2 + turn);
          borders.set(key, at);
        }
      }
    }
    const best = [...borders.entries()].sort(
      (x, y) => y[1].worth - x[1].worth || (x[0] < y[0] ? -1 : 1),
    );
    let joined = false;
    // Every border that holds for the pieces as they are now, longest first.
    for (const [key, { a, b, flat, long }] of best) {
      const [p, q] = [live.get(a), live.get(b)];
      if (!p || !q) continue;
      const faces = [...p.faces, ...q.faces];
      budget -= faces.length;
      if (budget <= 0) break;
      const limit = flat / long >= SHARP_TURN ? GOOD : EXACT;
      const made = lay(mesh, faces, cut, limit, stop);
      const fits =
        made &&
        made.mean <= limit &&
        compact(made, widest) &&
        !overlaps({ uv: made.uv, triangles: made.opened.sheet.triangles });
      if (!fits) {
        refused.add(key);
        continue;
      }
      live.delete(a);
      live.delete(b);
      const id = nextId++;
      live.set(id, made);
      for (const f of faces) home.set(f, id);
      joined = true;
    }
    if (!joined) break;
  }
  return [...live.values()].map((p) =>
    p.mean > 4.0001 ? (lay(mesh, p.faces, cut, 0, stop) ?? p) : p,
  );
}

/** Pieces of the layout as it is stored: corners that share a place over a joined edge. */
export function layoutPieces(mesh: Mesh): { faces: number[][]; home: Int32Array } {
  const { uv } = mesh;
  const home = new Int32Array(mesh.faceCount).fill(-1);
  const faces: number[][] = [];
  if (!uv) return { faces, home };
  const same = (a: number, b: number) =>
    Math.abs(uv[a * 2]! - uv[b * 2]!) < 1e-6 && Math.abs(uv[a * 2 + 1]! - uv[b * 2 + 1]!) < 1e-6;
  for (let f = 0; f < mesh.faceCount; f++) {
    if (home[f]! >= 0) continue;
    home[f] = faces.length;
    const part = [f];
    for (const at of part) {
      for (let h = mesh.starts[at]!; h < mesh.starts[at + 1]!; h++) {
        const t = mesh.twin[h]!;
        if (t < 0) continue;
        const g = mesh.faceOf[t]!;
        if (home[g]! >= 0 || !same(h, mesh.next(t)) || !same(mesh.next(h), t)) continue;
        home[g] = faces.length;
        part.push(g);
      }
    }
    faces.push(part);
  }
  return { faces, home };
}

/** Moves, turns and scales pieces of the layout around their common middle. */
export function movePieces(
  mesh: Mesh,
  faces: Iterable<number>,
  {
    by = [0, 0],
    turn = 0,
    scale = 1,
  }: { by?: readonly [number, number]; turn?: number; scale?: number },
): Mesh {
  if (!mesh.uv) return mesh;
  const uv = mesh.uv.slice();
  const corners = [...faces].flatMap((f) =>
    Array.from({ length: mesh.sides(f) }, (_, i) => mesh.starts[f]! + i),
  );
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const h of corners) {
    x0 = Math.min(x0, uv[h * 2]!);
    x1 = Math.max(x1, uv[h * 2]!);
    y0 = Math.min(y0, uv[h * 2 + 1]!);
    y1 = Math.max(y1, uv[h * 2 + 1]!);
  }
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const a = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(a) * scale, Math.sin(a) * scale];
  for (const h of corners) {
    const [x, y] = [uv[h * 2]! - cx, uv[h * 2 + 1]! - cy];
    uv[h * 2] = cx + by[0] + x * c - y * s;
    uv[h * 2 + 1] = cy + by[1] + x * s + y * c;
  }
  return mesh.with({ uv });
}

/** Packs the layout again without laying anything flat anew. */
export function repack(mesh: Mesh, options: PackOptions = {}): { mesh: Mesh; filled: number } {
  if (!mesh.uv) throw new MeshError("Unwrap the mesh first.");
  const { faces } = layoutPieces(mesh);
  const pieces = faces.map((part) => {
    const corners = part.flatMap((f) =>
      Array.from({ length: mesh.sides(f) }, (_, i) => mesh.starts[f]! + i),
    );
    const uv = Float64Array.from(corners.flatMap((h) => [mesh.uv![h * 2]!, mesh.uv![h * 2 + 1]!]));
    const triangles: number[] = [];
    let base = 0;
    for (const f of part) {
      // Only the outline matters here, and a fan covers it.
      for (let i = 2; i < mesh.sides(f); i++) triangles.push(base, base + i - 1, base + i);
      base += mesh.sides(f);
    }
    return { corners, uv, triangles };
  });
  const { uv: placed, filled } = pack(pieces, options);
  const uv = mesh.uv.slice();
  pieces.forEach(({ corners }, i) => {
    corners.forEach((h, k) => {
      uv[h * 2] = placed[i]![k * 2]!;
      uv[h * 2 + 1] = placed[i]![k * 2 + 1]!;
    });
  });
  return { mesh: mesh.with({ uv }), filled };
}

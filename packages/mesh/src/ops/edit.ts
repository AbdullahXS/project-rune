import { Draft, faceOf, type Mesh, MeshError, SEAM, SHARP } from "../mesh.ts";
import { edgesOf, facesOf, type Picked, pointsOf } from "../select.ts";
import { faceNormals, pointNormals } from "../surface.ts";
import { add, distance, type M4, place, type V3 } from "../vec.ts";

/** Edits that keep the links between faces: moving, marking and turning. */

/**
 * How much each point follows when the picked ones move: 1 for those, less with distance up to
 * `reach`, 0 beyond.
 */
export function followers(mesh: Mesh, picked: Picked, reach = 0): Map<number, number> {
  const points = pointsOf(mesh, picked);
  const out = new Map(points.map((p) => [p, 1]));
  if (!(reach > 0) || !points.length) return out;
  // Nearest picked point, over a grid of cells as wide as the reach.
  const grid = new Map<string, V3[]>();
  const cell = (p: V3) => p.map((v) => Math.floor(v / reach)) as V3;
  for (const p of points) {
    const at = mesh.point(p);
    const key = cell(at).join();
    const list = grid.get(key);
    if (list) list.push(at);
    else grid.set(key, [at]);
  }
  for (let p = 0; p < mesh.pointCount; p++) {
    if (out.has(p)) continue;
    const at = mesh.point(p);
    const [x, y, z] = cell(at);
    let near = reach;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (let k = -1; k <= 1; k++) {
          for (const q of grid.get(`${x + i},${y + j},${z + k}`) ?? []) {
            near = Math.min(near, distance(at, q));
          }
        }
      }
    }
    if (near >= reach) continue;
    const t = 1 - near / reach;
    out.set(p, t * t * (3 - 2 * t));
  }
  return out;
}

/** Moves, turns or scales by a matrix. Followers go part of the way. */
export function transform(mesh: Mesh, follow: ReadonlyMap<number, number>, matrix: M4): Mesh {
  const points = mesh.points.slice();
  for (const [p, share] of follow) {
    const from = mesh.point(p);
    const to = place(matrix, from);
    for (let k = 0; k < 3; k++) points[p * 3 + k] = from[k]! + (to[k]! - from[k]!) * share;
  }
  return mesh.withPoints(points);
}
/** Moves each point along its own direction: thicker or thinner. */
export function inflate(mesh: Mesh, follow: ReadonlyMap<number, number>, by: number): Mesh {
  const normals = pointNormals(mesh);
  const points = mesh.points.slice();
  for (const [p, share] of follow) {
    const n: V3 = [normals[p * 3]!, normals[p * 3 + 1]!, normals[p * 3 + 2]!];
    points.set(add(mesh.point(p), n, by * share), p * 3);
  }
  return mesh.withPoints(points);
}

/** The middle of what is picked. */
export function middleOf(mesh: Mesh, picked: Picked): V3 {
  const points = pointsOf(mesh, picked);
  let sum: V3 = [0, 0, 0];
  for (const p of points) sum = add(sum, mesh.point(p), 1 / points.length);
  return sum;
}

export function mark(mesh: Mesh, picked: Picked, kind: "seam" | "sharp", on: boolean): Mesh {
  const edges = edgesOf(mesh, picked);
  if (!edges.length) throw new MeshError("Pick an edge first.");
  const bit = kind === "seam" ? SEAM : SHARP;
  const marks = mesh.marks.slice();
  for (const e of edges) {
    for (const h of [e, mesh.twin[e]!]) {
      if (h >= 0) marks[h] = on ? marks[h]! | bit : marks[h]! & ~bit;
    }
  }
  return mesh.with({ marks });
}

export function shade(mesh: Mesh, faces: readonly number[], smooth: boolean): Mesh {
  const next = mesh.smooth.slice();
  for (const f of faces) next[f] = smooth ? 1 : 0;
  return mesh.with({ smooth: next });
}
export function paint(mesh: Mesh, faces: readonly number[], material: number): Mesh {
  const next = mesh.material.slice();
  for (const f of faces) next[f] = material;
  return mesh.with({ material: next });
}

/** Turns faces inside out. Whole parts only, or their neighbours would disagree. */
export function flip(mesh: Mesh, picked: Picked): { mesh: Mesh; picked: Picked } {
  const faces = new Set(facesOf(mesh, picked));
  const queue = [...faces];
  for (const f of queue) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const t = mesh.twin[h]!;
      if (t < 0 || faces.has(mesh.faceOf[t]!)) continue;
      faces.add(mesh.faceOf[t]!);
      queue.push(mesh.faceOf[t]!);
    }
  }
  if (!faces.size) throw new MeshError("Pick a face first.");
  const draft = new Draft(mesh);
  for (const f of faces) draft.faces[f] = reversed(faceOf(mesh, f));
  const built = draft.build();
  return {
    mesh: built.mesh,
    picked: { mode: "face", ids: [...faces].map((f) => built.face[f]!).sort((a, b) => a - b) },
  };
}
export function reversed(face: ReturnType<typeof faceOf>) {
  const n = face.points.length;
  const back = Array.from({ length: n }, (_, i) => n - 1 - i);
  return {
    ...face,
    points: back.map((i) => face.points[i]!),
    // The mark belongs to the edge after a corner; backwards that is the edge before it.
    marks: face.marks && back.map((i) => face.marks![(i + n - 1) % n]!),
    uv: face.uv && back.flatMap((i) => [face.uv![i * 2]!, face.uv![i * 2 + 1]!]),
  };
}

/** Edges where the surface turns by more than `degrees`. */
export function edgesOver(mesh: Mesh, degrees: number): number[] {
  const n = faceNormals(mesh);
  const limit = Math.cos((degrees * Math.PI) / 180);
  return mesh.edges().filter((h) => {
    const t = mesh.twin[h]!;
    if (t < 0) return false;
    const [f, g] = [mesh.faceOf[h]! * 3, mesh.faceOf[t]! * 3];
    return n[f]! * n[g]! + n[f + 1]! * n[g + 1]! + n[f + 2]! * n[g + 2]! < limit;
  });
}

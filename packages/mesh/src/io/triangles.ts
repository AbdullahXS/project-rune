import { buildMesh, Draft, type FaceDraft, type Mesh } from "../mesh.ts";
import { reversed } from "../ops/edit.ts";
import { dissolveEdges, nearPoints } from "../ops/join.ts";
import { faceNormals } from "../surface.ts";
import { cross, dot, length, sub, unit, type V3 } from "../vec.ts";

export interface Soup {
  positions: ArrayLike<number>;
  /** Left out: every three places are a triangle. */
  index?: ArrayLike<number> | null;
  uvs?: ArrayLike<number> | null;
  material?: (triangle: number) => number;
  /** Tells round surfaces from flat ones. */
  normals?: ArrayLike<number> | null;
}

/**
 * Loose triangles, as graphics chips and most files have them, back to a mesh to work on: places
 * that agree become one point, flat neighbours one face, and pairs of triangles faces with four
 * sides, the squarest first.
 */
export function fromTriangles(soup: Soup, { quads = true } = {}): Mesh {
  const { positions, index, uvs, normals, material = () => 0 } = soup;
  const count = positions.length / 3;
  let size = 0;
  for (let i = 0; i < positions.length; i++) size = Math.max(size, Math.abs(positions[i]!));
  const into = joinEqual(positions, count, Math.max(size, 1e-9) * 1e-6);
  const faces: FaceDraft[] = [];
  const triangles = Math.floor((index?.length ?? count) / 3);
  for (let t = 0; t < triangles; t++) {
    const v = [0, 1, 2].map((k) => (index ? index[t * 3 + k]! : t * 3 + k));
    faces.push({
      points: v.map((i) => into[i]!),
      uv: uvs ? v.flatMap((i) => [uvs[i * 2]!, uvs[i * 2 + 1]!]) : undefined,
      material: material(t),
      smooth: normals ? bent(positions, normals, v) : false,
    });
  }
  const mesh = buildMesh(positions, agree(faces)).mesh;
  return quads ? tidy(mesh) : mesh;
}

/** Whether the shading of a triangle differs from its own flat direction at a corner. */
function bent(positions: ArrayLike<number>, normals: ArrayLike<number>, v: number[]): boolean {
  const at = (list: ArrayLike<number>, i: number): V3 => [
    list[i * 3]!,
    list[i * 3 + 1]!,
    list[i * 3 + 2]!,
  ];
  const [a, b, c] = v.map((i) => at(positions, i)) as [V3, V3, V3];
  const flat = unit(cross(sub(b, a), sub(c, a)));
  return v.some((i) => dot(unit(at(normals, i)), flat) < 0.9999);
}

/** Equal places by rounding, neighbouring cells included. */
function joinEqual(positions: ArrayLike<number>, count: number, within: number): Int32Array {
  const places = Array.from(
    { length: count },
    (_, i): V3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!],
  );
  return nearPoints(places, within);
}

/** Turns faces so that neighbours run opposite ways along their edge. Most of a part decides. */
export function agree(faces: FaceDraft[]): FaceDraft[] {
  const sides = new Map<string, number[]>();
  faces.forEach((face, f) => {
    face.points.forEach((a, i) => {
      const b = face.points[(i + 1) % face.points.length]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = sides.get(key);
      const mark = a < b ? f + 1 : -f - 1;
      if (list) list.push(mark);
      else sides.set(key, [mark]);
    });
  });
  // Nothing to do for most files.
  let wrong = false;
  for (const list of sides.values()) {
    if (list.length === 2 && list[0]! > 0 === list[1]! > 0) wrong = true;
  }
  if (!wrong) return faces;
  const turned = new Int8Array(faces.length);
  for (let first = 0; first < faces.length; first++) {
    if (turned[first]) continue;
    turned[first] = 1;
    const part = [first];
    for (const f of part) {
      const { points } = faces[f]!;
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!;
        const list = sides.get(a < b ? `${a},${b}` : `${b},${a}`)!;
        if (list.length !== 2) return;
        const [mine, other] =
          Math.abs(list[0]!) - 1 === f ? [list[0]!, list[1]!] : [list[1]!, list[0]!];
        const g = Math.abs(other) - 1;
        if (turned[g]) return;
        turned[g] = mine > 0 === other > 0 ? -turned[f]! : turned[f]!;
        part.push(g);
      });
    }
    if (part.filter((f) => turned[f]! < 0).length * 2 > part.length) {
      for (const f of part) turned[f] = -turned[f]!;
    }
  }
  return faces.map((face, f) => (turned[f]! < 0 ? (reversed(face) as FaceDraft) : face));
}

const FLAT = Math.cos((0.1 * Math.PI) / 180);

export function tidy(mesh: Mesh): Mesh {
  const normals = faceNormals(mesh);
  const normal = (f: number): V3 => [normals[f * 3]!, normals[f * 3 + 1]!, normals[f * 3 + 2]!];
  const joins = (h: number) => {
    const t = mesh.twin[h]!;
    if (t < 0 || mesh.marks[h]) return false;
    const [f, g] = [mesh.faceOf[h]!, mesh.faceOf[t]!];
    if (mesh.material[f] !== mesh.material[g] || mesh.smooth[f] !== mesh.smooth[g]) return false;
    // The texture must run on across the edge.
    const { uv } = mesh;
    if (!uv) return true;
    const [h2, t2] = [mesh.next(h), mesh.next(t)];
    return [
      [h, t2],
      [h2, t],
    ].every(
      ([a, b]) =>
        Math.abs(uv[a! * 2]! - uv[b! * 2]!) < 1e-5 &&
        Math.abs(uv[a! * 2 + 1]! - uv[b! * 2 + 1]!) < 1e-5,
    );
  };
  const flat = new Set<number>();
  for (const h of mesh.edges()) {
    // A smooth body has flat places by chance; there only pairs are made.
    if (!joins(h) || mesh.smooth[mesh.faceOf[h]!]) continue;
    if (dot(normal(mesh.faceOf[h]!), normal(mesh.faceOf[mesh.twin[h]!]!)) > FLAT) flat.add(h);
  }
  return pairs(flat.size ? dissolveEdges(mesh, flat).mesh : mesh);
}

/** Joins triangles two by two into faces with four sides where that gives a good one. */
function pairs(mesh: Mesh): Mesh {
  const found: { h: number; score: number }[] = [];
  for (const h of mesh.edges()) {
    const t = mesh.twin[h]!;
    if (t < 0 || mesh.marks[h]) continue;
    const [f, g] = [mesh.faceOf[h]!, mesh.faceOf[t]!];
    if (mesh.sides(f) !== 3 || mesh.sides(g) !== 3) continue;
    if (mesh.material[f] !== mesh.material[g] || mesh.smooth[f] !== mesh.smooth[g]) continue;
    const loop = [mesh.to(h), mesh.to(mesh.next(h)), mesh.from(h), mesh.to(mesh.next(t))];
    const p = loop.map((i) => mesh.point(i));
    let worst = 1;
    let first: V3 | null = null;
    for (let i = 0; i < 4; i++) {
      const a = unit(sub(p[(i + 1) % 4]!, p[i]!));
      const b = unit(sub(p[(i + 3) % 4]!, p[i]!));
      const n = cross(a, b);
      // How far each corner is from a right angle, and the face from flat and from convex.
      worst = Math.min(worst, 1 - Math.abs(dot(a, b)));
      if (first && dot(first, unit(n)) < 0.7) worst = -1;
      first ??= unit(n);
    }
    if (mesh.uv) {
      const [a, b] = [mesh.next(h), mesh.next(t)];
      const uv = mesh.uv;
      const same = (x: number, y: number) =>
        Math.hypot(uv[x * 2]! - uv[y * 2]!, uv[x * 2 + 1]! - uv[y * 2 + 1]!) < 1e-5;
      if (!same(h, b) || !same(a, t)) continue;
    }
    const long = length(sub(p[0]!, p[2]!));
    if (worst > 0.3 && long > 0) found.push({ h, score: worst });
  }
  if (!found.length) return mesh;
  found.sort((a, b) => b.score - a.score || a.h - b.h);
  const used = new Uint8Array(mesh.faceCount);
  const draft = new Draft(mesh);
  for (const { h } of found) {
    const t = mesh.twin[h]!;
    const [f, g] = [mesh.faceOf[h]!, mesh.faceOf[t]!];
    if (used[f] || used[g]) continue;
    used[f] = 1;
    used[g] = 1;
    const loop = [mesh.next(h), mesh.prev(h), mesh.next(t), mesh.prev(t)];
    draft.faces[f] = {
      points: loop.map((e) => mesh.from(e)),
      marks: loop.map((e) => mesh.marks[e]!),
      uv: mesh.uv ? loop.flatMap((e) => [mesh.uv![e * 2]!, mesh.uv![e * 2 + 1]!]) : undefined,
      material: mesh.material[f]!,
      smooth: mesh.smooth[f] === 1,
    };
    draft.faces[g] = null;
  }
  return draft.build().mesh;
}

import type { Mesh } from "./mesh.ts";
import { across, cross, dot, length, sub, unit, type V3 } from "./vec.ts";

/** Normals and triangles of a mesh: what is needed to draw, measure and hit it. */

/** Newell's normal: right for bent and hollow faces too. Its length is twice the area. */
export function faceVector(mesh: Mesh, face: number): V3 {
  const { points, corners, starts } = mesh;
  const [from, to] = [starts[face]!, starts[face + 1]!];
  const o = corners[from]! * 3;
  let [x, y, z] = [0, 0, 0];
  // Relative to the first corner, so that small faces far away keep their direction.
  let a = corners[to - 1]! * 3;
  for (let h = from; h < to; h++) {
    const b = corners[h]! * 3;
    const [ax, ay, az] = [
      points[a]! - points[o]!,
      points[a + 1]! - points[o + 1]!,
      points[a + 2]! - points[o + 2]!,
    ];
    const [bx, by, bz] = [
      points[b]! - points[o]!,
      points[b + 1]! - points[o + 1]!,
      points[b + 2]! - points[o + 2]!,
    ];
    x += ay * bz - az * by;
    y += az * bx - ax * bz;
    z += ax * by - ay * bx;
    a = b;
  }
  return [x, y, z];
}
export const faceNormal = (mesh: Mesh, face: number): V3 => unit(faceVector(mesh, face));
export const faceArea = (mesh: Mesh, face: number) => length(faceVector(mesh, face)) / 2;

export function faceCentre(mesh: Mesh, face: number): V3 {
  const { points, corners, starts } = mesh;
  const [from, to] = [starts[face]!, starts[face + 1]!];
  const sum: V3 = [0, 0, 0];
  for (let h = from; h < to; h++) {
    for (let k = 0; k < 3; k++) sum[k]! += points[corners[h]! * 3 + k]!;
  }
  return sum.map((v) => v / (to - from)) as V3;
}

/** Normals of all faces, three numbers each. */
export function faceNormals(mesh: Mesh): Float64Array {
  const out = new Float64Array(mesh.faceCount * 3);
  for (let f = 0; f < mesh.faceCount; f++) out.set(faceNormal(mesh, f), f * 3);
  return out;
}

/** The angle of a face at one of its corners. */
export function cornerAngle(mesh: Mesh, h: number): number {
  const p = mesh.point(mesh.from(h));
  const a = sub(mesh.point(mesh.to(h)), p);
  const b = sub(mesh.point(mesh.from(mesh.prev(h))), p);
  return Math.atan2(length(cross(a, b)), dot(a, b));
}

/** Normals at the points, each face counting by its angle there, so that a cut face counts once. */
export function pointNormals(mesh: Mesh, faces = faceNormals(mesh)): Float64Array {
  const out = new Float64Array(mesh.pointCount * 3);
  for (let h = 0; h < mesh.cornerCount; h++) {
    const f = mesh.faceOf[h]! * 3;
    const p = mesh.corners[h]! * 3;
    const w = cornerAngle(mesh, h);
    out[p]! += faces[f]! * w;
    out[p + 1]! += faces[f + 1]! * w;
    out[p + 2]! += faces[f + 2]! * w;
  }
  for (let p = 0; p < out.length; p += 3) {
    const n = unit([out[p]!, out[p + 1]!, out[p + 2]!], [0, 0, 1]);
    out.set(n, p);
  }
  return out;
}

const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
  (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/**
 * Cuts a face into triangles, as places in its loop. Of a face with four sides the better diagonal
 * is taken; others lose their best ear first, which avoids slivers. Always gives `sides - 2`.
 */
export function triangulate(loop: readonly V3[], normal: V3): [number, number, number][] {
  const n = loop.length;
  if (n === 3) return [[0, 1, 2]];
  const u = across(normal);
  const v = cross(normal, u);
  const x = loop.map((p) => dot(p, u));
  const y = loop.map((p) => dot(p, v));
  const turn = (a: number, b: number, c: number) =>
    orient(x[a]!, y[a]!, x[b]!, y[b]!, x[c]!, y[c]!);
  const side = (a: number, b: number) => (x[a]! - x[b]!) ** 2 + (y[a]! - y[b]!) ** 2;
  /** Smallest angle of a triangle, as area over its longest side squared. */
  const quality = (a: number, b: number, c: number) =>
    turn(a, b, c) / (Math.max(side(a, b), side(b, c), side(c, a)) || 1);
  if (n === 4) {
    const one = Math.min(quality(0, 1, 2), quality(0, 2, 3));
    const two = Math.min(quality(1, 2, 3), quality(1, 3, 0));
    // Nearly equal: the shorter diagonal in space, so that both halves of a bent face agree.
    const flat = Math.abs(one - two) < 1e-9;
    const first = flat
      ? length(sub(loop[0]!, loop[2]!)) <= length(sub(loop[1]!, loop[3]!)) + 1e-12
      : one > two;
    return first
      ? [
          [0, 1, 2],
          [0, 2, 3],
        ]
      : [
          [1, 2, 3],
          [1, 3, 0],
        ];
  }
  const next = loop.map((_, i) => (i + 1) % n);
  const prev = loop.map((_, i) => (i + n - 1) % n);
  const convex = loop.every((_, i) => turn(prev[i]!, i, next[i]!) > 0);
  const inside = (p: number, a: number, b: number, c: number) =>
    turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0;
  const ear = (i: number): number => {
    const [a, c] = [prev[i]!, next[i]!];
    const q = quality(a, i, c);
    if (q <= 0) return q;
    if (convex) return q;
    for (let p = next[c]!; p !== a; p = next[p]!) {
      const same =
        (x[p] === x[a] && y[p] === y[a]) ||
        (x[p] === x[c] && y[p] === y[c]) ||
        (x[p] === x[i] && y[p] === y[i]);
      if (!same && inside(p, a, i, c)) return -1;
    }
    return q;
  };
  const scores = loop.map((_, i) => ear(i));
  const out: [number, number, number][] = [];
  let at = 0;
  for (let left = n; left > 3; left--) {
    let best = at;
    let i = next[at]!;
    // The best ear of all for small faces; of a stretch for very large ones.
    for (let k = 1; k < Math.min(left, 400); k++) {
      if (scores[i]! > scores[best]!) best = i;
      i = next[i]!;
    }
    const [a, c] = [prev[best]!, next[best]!];
    out.push([a, best, c]);
    next[a] = c;
    prev[c] = a;
    scores[a] = ear(a);
    scores[c] = ear(c);
    at = c;
  }
  out.push([prev[at]!, at, next[at]!]);
  return out;
}

export interface Triangles {
  /** Three half-edges per triangle: they lead to the point, the texture and the face. */
  corners: Uint32Array;
  /** The face of each triangle. */
  face: Uint32Array;
}

export function trianglesOf(mesh: Mesh): Triangles {
  let count = 0;
  for (let f = 0; f < mesh.faceCount; f++) count += mesh.sides(f) - 2;
  const corners = new Uint32Array(count * 3);
  const face = new Uint32Array(count);
  let t = 0;
  for (let f = 0; f < mesh.faceCount; f++) {
    const from = mesh.starts[f]!;
    const n = mesh.sides(f);
    const cuts: [number, number, number][] =
      n === 3
        ? [[0, 1, 2]]
        : triangulate(
            mesh.loop(f).map((p) => mesh.point(p)),
            faceNormal(mesh, f),
          );
    for (const [a, b, c] of cuts) {
      corners.set([from + a, from + b, from + c], t * 3);
      face[t++] = f;
    }
  }
  return { corners, face };
}

/** Signed volume of a closed mesh. */
export function volume(mesh: Mesh): number {
  let sum = 0;
  const { corners } = trianglesOf(mesh);
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => mesh.point(mesh.from(corners[i + k]!))) as [V3, V3, V3];
    sum += dot(a, cross(b, c)) / 6;
  }
  return sum;
}
export function area(mesh: Mesh): number {
  let sum = 0;
  for (let f = 0; f < mesh.faceCount; f++) sum += faceArea(mesh, f);
  return sum;
}
export function bounds(mesh: Mesh): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  mesh.points.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3]!, v);
    max[i % 3] = Math.max(max[i % 3]!, v);
  });
  return { min, max };
}

export interface Drawable {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  index: Uint32Array;
  /** Triangles in order of their material: `start` and `count` in the index. */
  groups: { material: number; start: number; count: number }[];
  /** The face of each triangle, in the order of the index. */
  face: Uint32Array;
}

/**
 * A mesh as a graphics chip takes it. A corner is shared by smooth faces that meet at less than
 * `angle` degrees with no sharp edge between them; elsewhere the shading breaks. A flat face takes
 * part beside a smooth one: faces count by their area, so it stays flat and the round one runs into
 * it without a line.
 */
export function drawable(mesh: Mesh, angle = 40): Drawable {
  const normals = faceNormals(mesh);
  const limit = Math.cos((Math.min(180, angle) * Math.PI) / 180) - 1e-9;
  const n = mesh.cornerCount;
  const corner = new Float64Array(n * 3);
  /** Corners of one point with one normal have the same number. */
  const group = new Int32Array(n).fill(-1);
  const soft = (h: number) => {
    const t = mesh.twin[h]!;
    if (t < 0 || mesh.marks[h]! & 2) return false;
    const [f, g] = [mesh.faceOf[h]!, mesh.faceOf[t]!];
    if (!mesh.smooth[f] && !mesh.smooth[g]) return false;
    const d =
      normals[f * 3]! * normals[g * 3]! +
      normals[f * 3 + 1]! * normals[g * 3 + 1]! +
      normals[f * 3 + 2]! * normals[g * 3 + 2]!;
    return d >= limit;
  };
  let groups = 0;
  for (let p = 0; p < mesh.pointCount; p++) {
    const fan = mesh.around(p);
    // Start behind a break, so that a run is never cut in two.
    let begin = fan.findIndex((h) => !soft(h));
    if (begin < 0) begin = 0;
    for (let i = 0; i < fan.length; ) {
      const run: number[] = [];
      do run.push(fan[(begin + i++) % fan.length]!);
      while (i < fan.length && soft(fan[(begin + i) % fan.length]!));
      let sum: V3 = [0, 0, 0];
      for (const h of run) {
        const f = mesh.faceOf[h]! * 3;
        // By angle and area: a large flat face beside a narrow bevel stays flat.
        const w = cornerAngle(mesh, h) * faceArea(mesh, f / 3);
        sum = [
          sum[0] + normals[f]! * w,
          sum[1] + normals[f + 1]! * w,
          sum[2] + normals[f + 2]! * w,
        ];
      }
      const f = mesh.faceOf[run[0]!]! * 3;
      const normal = unit(sum, [normals[f]!, normals[f + 1]!, normals[f + 2]!]);
      for (const h of run) {
        corner.set(normal, h * 3);
        group[h] = groups;
      }
      groups++;
    }
  }

  const { corners, face } = trianglesOf(mesh);
  const order = Array.from(face, (_, i) => i);
  const slot = (t: number) => mesh.material[face[t]!]!;
  if (mesh.material.some((m) => m !== mesh.material[0])) {
    order.sort((a, b) => slot(a) - slot(b) || a - b);
  }
  const uvAt = textureOf(mesh, normals);
  const vertex = new Map<string, number>();
  const shared = new Int32Array(n).fill(-1);
  const list: number[] = [];
  const index = new Uint32Array(corners.length);
  const outFace = new Uint32Array(face.length);
  const outGroups: Drawable["groups"] = [];
  order.forEach((t, i) => {
    outFace[i] = face[t]!;
    const material = slot(t);
    const last = outGroups.at(-1);
    if (last?.material === material) last.count += 3;
    else outGroups.push({ material, start: i * 3, count: 3 });
    for (let k = 0; k < 3; k++) {
      const h = corners[t * 3 + k]!;
      let id = shared[h]!;
      if (id < 0) {
        const key = `${group[h]},${uvAt[h * 2]},${uvAt[h * 2 + 1]}`;
        id = vertex.get(key) ?? -1;
        if (id < 0) {
          id = list.length;
          list.push(h);
          vertex.set(key, id);
        }
        shared[h] = id;
      }
      index[i * 3 + k] = id;
    }
  });
  const positions = new Float32Array(list.length * 3);
  const outNormals = new Float32Array(list.length * 3);
  const uvs = new Float32Array(list.length * 2);
  list.forEach((h, i) => {
    const p = mesh.from(h) * 3;
    for (let k = 0; k < 3; k++) {
      positions[i * 3 + k] = mesh.points[p + k]!;
      outNormals[i * 3 + k] = corner[h * 3 + k]!;
    }
    uvs[i * 2] = uvAt[h * 2]!;
    uvs[i * 2 + 1] = uvAt[h * 2 + 1]!;
  });
  return { positions, normals: outNormals, uvs, index, groups: outGroups, face: outFace };
}

/** The mesh's own layout, or each face seen straight on, over the box around the mesh. */
export function textureOf(mesh: Mesh, normals = faceNormals(mesh)): Float32Array {
  if (mesh.uv) return mesh.uv;
  const { min, max } = bounds(mesh);
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const out = new Float32Array(mesh.cornerCount * 2);
  for (let h = 0; h < mesh.cornerCount; h++) {
    const f = mesh.faceOf[h]! * 3;
    const [x, y, z] = mesh.point(mesh.from(h)).map((v, k) => (v - min[k]!) / size) as V3;
    const [nx, ny, nz] = [normals[f]!, normals[f + 1]!, normals[f + 2]!];
    const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
    let [u, v] = [nz < 0 ? 1 - x : x, y];
    if (ax >= ay && ax > az) [u, v] = [nx > 0 ? 1 - z : z, y];
    else if (ay > az) [u, v] = [x, ny > 0 ? 1 - z : z];
    out[h * 2] = u;
    out[h * 2 + 1] = v;
  }
  return out;
}

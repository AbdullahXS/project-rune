import type { Mesh } from "./mesh.ts";
import { trianglesOf } from "./surface.ts";
import type { V3 } from "./vec.ts";

/**
 * A tree of boxes around triangles: finds what a ray meets without trying them all. Built by the
 * surface area heuristic over 16 bins (Wald 2007), which gives trees nearly as good as trying
 * every split, in a fraction of the time.
 */
export interface Bvh {
  /** Six numbers per node: the least and the greatest corner. */
  boxes: Float32Array;
  /**
   * Two numbers per node. A leaf has its count of triangles in the second and the first of them
   * in the first; an inner node has 0 there and its right child in the first, the left one is
   * the next node.
   */
  links: Uint32Array;
  nodes: number;
  /** The triangles in the order of the leaves. */
  order: Uint32Array;
  /** Nine numbers per given triangle. */
  corners: Float32Array;
}

const BINS = 16;
const LEAF = 4;
/** Below this only halving goes on, so no file makes a tree a graphics chip cannot walk. */
const DEEP = 40;

export function buildBvh(corners: Float32Array): Bvh {
  const n = corners.length / 9;
  const low = new Float32Array(n * 3);
  const high = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [corners[t * 9 + k]!, corners[t * 9 + 3 + k]!, corners[t * 9 + 6 + k]!];
      low[t * 3 + k] = Math.min(a, b, c);
      high[t * 3 + k] = Math.max(a, b, c);
    }
  }
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  const boxes = new Float32Array(Math.max(1, 2 * n) * 6);
  const links = new Uint32Array(Math.max(1, 2 * n) * 2);
  let nodes = 0;
  const count = new Uint32Array(BINS);
  const bins = new Float64Array(BINS * 6);
  const right = new Float64Array(BINS);
  const middle = (t: number, k: number) => (low[t * 3 + k]! + high[t * 3 + k]!) / 2;

  // Its own stack: a hostile file could make the tree deeper than calls can go.
  const work: [from: number, to: number, parent: number, depth: number][] = [[0, n, -1, 0]];
  while (work.length) {
    const [from, to, parent, depth] = work.pop()!;
    const node = nodes++;
    if (parent >= 0) links[parent * 2] = node;
    const box = node * 6;
    boxes.fill(Infinity, box, box + 3);
    boxes.fill(-Infinity, box + 3, box + 6);
    const c0 = [Infinity, Infinity, Infinity];
    const c1 = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      const t = order[i]!;
      for (let k = 0; k < 3; k++) {
        boxes[box + k] = Math.min(boxes[box + k]!, low[t * 3 + k]!);
        boxes[box + 3 + k] = Math.max(boxes[box + 3 + k]!, high[t * 3 + k]!);
        const m = middle(t, k);
        c0[k] = Math.min(c0[k]!, m);
        c1[k] = Math.max(c1[k]!, m);
      }
    }
    let best = { cost: Infinity, axis: -1, bin: 0 };
    if (to - from > LEAF && depth < DEEP) {
      for (let k = 0; k < 3; k++) {
        const wide = c1[k]! - c0[k]!;
        if (!(wide > 0)) continue;
        count.fill(0);
        for (let b = 0; b < BINS; b++) {
          bins.fill(Infinity, b * 6, b * 6 + 3);
          bins.fill(-Infinity, b * 6 + 3, b * 6 + 6);
        }
        for (let i = from; i < to; i++) {
          const t = order[i]!;
          const b = Math.min(BINS - 1, Math.floor(((middle(t, k) - c0[k]!) / wide) * BINS));
          count[b]!++;
          for (let j = 0; j < 3; j++) {
            bins[b * 6 + j] = Math.min(bins[b * 6 + j]!, low[t * 3 + j]!);
            bins[b * 6 + 3 + j] = Math.max(bins[b * 6 + 3 + j]!, high[t * 3 + j]!);
          }
        }
        const sweep = (
          start: number,
          step: 1 | -1,
          each: (b: number, area: number, n: number) => void,
        ) => {
          const a: V3 = [Infinity, Infinity, Infinity];
          const z: V3 = [-Infinity, -Infinity, -Infinity];
          let many = 0;
          for (let b = start; b >= 0 && b < BINS; b += step) {
            many += count[b]!;
            for (let j = 0; j < 3; j++) {
              a[j] = Math.min(a[j]!, bins[b * 6 + j]!);
              z[j] = Math.max(z[j]!, bins[b * 6 + 3 + j]!);
            }
            const [x, y, w] = [z[0] - a[0], z[1] - a[1], z[2] - a[2]];
            each(b, many ? x * y + y * w + w * x : 0, many);
          }
        };
        sweep(BINS - 1, -1, (b, area, many) => {
          right[b] = area * many;
        });
        sweep(0, 1, (b, area, many) => {
          if (b === BINS - 1 || !many || many === to - from) return;
          const cost = area * many + right[b + 1]!;
          if (cost < best.cost) best = { cost, axis: k, bin: b };
        });
      }
    }
    if (best.axis < 0) {
      // Few enough, or all in one place: then the pile is halved until it is few enough.
      if (to - from <= LEAF) {
        links[node * 2] = from;
        links[node * 2 + 1] = to - from;
        continue;
      }
      const half = (from + to) >> 1;
      work.push([half, to, node, depth + 1], [from, half, -1, depth + 1]);
      continue;
    }
    const { axis, bin } = best;
    const wide = c1[axis]! - c0[axis]!;
    let [i, j] = [from, to - 1];
    while (i <= j) {
      const t = order[i]!;
      const b = Math.min(BINS - 1, Math.floor(((middle(t, axis) - c0[axis]!) / wide) * BINS));
      if (b <= bin) i++;
      else {
        order[i] = order[j]!;
        order[j] = t;
        j--;
      }
    }
    work.push([i, to, node, depth + 1], [from, i, -1, depth + 1]);
  }
  return {
    boxes: boxes.slice(0, nodes * 6),
    links: links.slice(0, nodes * 2),
    nodes,
    order,
    corners,
  };
}

export interface Hit {
  /** Which of the given triangles. */
  triangle: number;
  /** In lengths of the direction. */
  distance: number;
  /** Shares of the second and the third corner. */
  u: number;
  v: number;
}

/** The nearest triangle a ray meets, from either side. */
export function castRay(bvh: Bvh, from: V3, way: V3, most = Infinity): Hit | null {
  const { boxes, links, order, corners } = bvh;
  if (!order.length) return null;
  const inverse = way.map((v) => 1 / v);
  let hit: Hit | null = null;
  let far = most;
  const enter = (node: number) => {
    let [near, end] = [0, far];
    for (let k = 0; k < 3; k++) {
      const a = (boxes[node * 6 + k]! - from[k]!) * inverse[k]!;
      const b = (boxes[node * 6 + 3 + k]! - from[k]!) * inverse[k]!;
      // A ray in the plane of a side gives no number; it counts as inside.
      if (a < b) {
        if (a > near) near = a;
        if (b < end) end = b;
      } else {
        if (b > near) near = b;
        if (a < end) end = a;
      }
    }
    // Rounding must not let a ray slip between two boxes.
    return near <= end * 1.0000001 ? near : Infinity;
  };
  const stack: number[] = [0];
  while (stack.length) {
    const node = stack.pop()!;
    if (enter(node) === Infinity) continue;
    const many = links[node * 2 + 1]!;
    if (!many) {
      const [l, r] = [node + 1, links[node * 2]!];
      const [a, b] = [enter(l), enter(r)];
      // The nearer box first: it may save the other.
      if (a < b) {
        if (b < Infinity) stack.push(r);
        stack.push(l);
      } else {
        if (a < Infinity) stack.push(l);
        if (b < Infinity) stack.push(r);
      }
      continue;
    }
    const first = links[node * 2]!;
    for (let i = first; i < first + many; i++) {
      const t = order[i]!;
      const o = t * 9;
      const [ax, ay, az] = [corners[o]!, corners[o + 1]!, corners[o + 2]!];
      const [e1x, e1y, e1z] = [corners[o + 3]! - ax, corners[o + 4]! - ay, corners[o + 5]! - az];
      const [e2x, e2y, e2z] = [corners[o + 6]! - ax, corners[o + 7]! - ay, corners[o + 8]! - az];
      const px = way[1] * e2z - way[2] * e2y;
      const py = way[2] * e2x - way[0] * e2z;
      const pz = way[0] * e2y - way[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det === 0) continue;
      const [sx, sy, sz] = [from[0] - ax, from[1] - ay, from[2] - az];
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y;
      const qy = sz * e1x - sx * e1z;
      const qz = sx * e1y - sy * e1x;
      const v = (way[0] * qx + way[1] * qy + way[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const distance = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (distance <= 0 || distance >= far) continue;
      far = distance;
      hit = { triangle: t, distance, u, v };
    }
  }
  return hit;
}

export interface MeshTree {
  bvh: Bvh;
  /** The face of each triangle. */
  face: Uint32Array;
}
const trees = new WeakMap<Mesh, MeshTree>();
/** Kept with the mesh, as meshes never change. */
export function treeOf(mesh: Mesh): MeshTree {
  let tree = trees.get(mesh);
  if (!tree) {
    const { corners, face } = trianglesOf(mesh);
    const list = new Float32Array(corners.length * 3);
    corners.forEach((h, i) => {
      const p = mesh.from(h) * 3;
      for (let k = 0; k < 3; k++) list[i * 3 + k] = mesh.points[p + k]!;
    });
    tree = { bvh: buildBvh(list), face: Uint32Array.from(face) };
    trees.set(mesh, tree);
  }
  return tree;
}
/** The face a ray meets first, and how far away. */
export function faceAt(mesh: Mesh, from: V3, way: V3, most?: number) {
  const { bvh, face } = treeOf(mesh);
  const hit = castRay(bvh, from, way, most);
  return hit && { face: face[hit.triangle]!, distance: hit.distance };
}

import type { Mesh } from "../mesh.ts";
import { bounds } from "../surface.ts";
import { dot, type V3 } from "../vec.ts";
import { slice } from "./slice.ts";

export type Axis = "x" | "y" | "z";
const WAY: Record<Axis, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** The two directions across an axis. */
const SIDES: Record<Axis, [V3, V3]> = {
  x: [WAY.y, WAY.z],
  y: [WAY.z, WAY.x],
  z: [WAY.x, WAY.y],
};

/** The part of a body that is bent, as shares of its length. */
export type Range = readonly [number, number];

/** One cut for each of these degrees: a bend looks round without anyone adding edges first. */
const STEP = 6;
const MOST = 240;

function ready(mesh: Mesh, axis: Axis, degrees: number, [from, to]: Range) {
  const way = WAY[axis];
  const { min, max } = bounds(mesh);
  const [low, high] = [dot(min, way), dot(max, way)];
  const start = low + (high - low) * Math.min(from, to);
  const end = low + (high - low) * Math.max(from, to);
  const length = end - start;
  const count = Math.min(MOST, Math.ceil(Math.abs(degrees) / STEP));
  // Nothing to add where the surface is already fine enough.
  let longest = 0;
  for (let h = 0; h < mesh.cornerCount; h++) {
    const [a, b] = [mesh.from(h), mesh.to(h)];
    const k = "xyz".indexOf(axis);
    const [p, q] = [mesh.points[a * 3 + k]!, mesh.points[b * 3 + k]!];
    if (Math.max(p, q) > start && Math.min(p, q) < end)
      longest = Math.max(longest, Math.abs(q - p));
  }
  const cuts = Array.from(
    { length: count + 1 },
    (_, i) => start + (length * i) / Math.max(1, count),
  );
  const fine = longest <= (length / Math.max(1, count)) * 1.05;
  return {
    mesh: count && length > 0 && !fine ? slice(mesh, way, cuts) : mesh,
    way,
    start,
    end,
    length,
    middle: [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as V3,
  };
}

const mapPoints = (mesh: Mesh, change: (p: V3) => V3): Mesh => {
  const points = mesh.points.slice();
  for (let p = 0; p < mesh.pointCount; p++) points.set(change(mesh.point(p)), p * 3);
  return mesh.withPoints(points);
};
/** Shading of bent faces runs through; the angle still keeps real edges. */
const rounded = (mesh: Mesh) => mesh.with({ smooth: new Uint8Array(mesh.faceCount).fill(1) });

/**
 * Bends a body along `axis` around a circle, keeping its length in the middle. `direction` turns the
 * side it bends to. What lies outside the range stays straight.
 */
export function bend(
  source: Mesh,
  {
    axis,
    angle,
    direction = 0,
    range = [0, 1],
  }: { axis: Axis; angle: number; direction?: number; range?: Range },
): Mesh {
  if (Math.abs(angle) < 1e-6) return source;
  const { mesh, way, start, end, length, middle } = ready(source, axis, angle, range);
  if (!(length > 0)) return source;
  const [a, b] = SIDES[axis];
  const turn = (direction * Math.PI) / 180;
  const up = [0, 1, 2].map((k) => a[k]! * Math.cos(turn) + b[k]! * Math.sin(turn)) as V3;
  const over = [0, 1, 2].map((k) => b[k]! * Math.cos(turn) - a[k]! * Math.sin(turn)) as V3;
  const total = (angle * Math.PI) / 180;
  const radius = length / total;
  const centre = (start + end) / 2;
  const [lift, aside] = [dot(middle, up), dot(middle, over)];
  return rounded(
    mapPoints(mesh, (p) => {
      const s = dot(p, way);
      const u = dot(p, up) - lift;
      const w = dot(p, over) - aside;
      const inside = Math.min(end, Math.max(start, s));
      const phi = ((inside - centre) / length) * total;
      const beyond = s - inside;
      const along = centre + Math.sin(phi) * (radius - u) + Math.cos(phi) * beyond;
      const high = radius - Math.cos(phi) * (radius - u) + Math.sin(phi) * beyond + lift;
      return [0, 1, 2].map((k) => way[k]! * along + up[k]! * high + over[k]! * (w + aside)) as V3;
    }),
  );
}

/** Turns a body around its axis, more and more from one end of the range to the other. */
export function twist(
  source: Mesh,
  { axis, angle, range = [0, 1] }: { axis: Axis; angle: number; range?: Range },
): Mesh {
  if (Math.abs(angle) < 1e-6) return source;
  const { mesh, way, start, end, length, middle } = ready(source, axis, angle, range);
  if (!(length > 0)) return source;
  const [a, b] = SIDES[axis];
  const [ma, mb] = [dot(middle, a), dot(middle, b)];
  const total = (angle * Math.PI) / 180;
  return rounded(
    mapPoints(mesh, (p) => {
      const s = dot(p, way);
      const t = (Math.min(end, Math.max(start, s)) - (start + end) / 2) / length;
      const [c, d] = [Math.cos(t * total), Math.sin(t * total)];
      const [x, y] = [dot(p, a) - ma, dot(p, b) - mb];
      const [i, j] = [x * c - y * d + ma, x * d + y * c + mb];
      return [0, 1, 2].map((k) => way[k]! * s + a[k]! * i + b[k]! * j) as V3;
    }),
  );
}

/**
 * Evens out bumps. Every other pass pushes back (Taubin 1995), so the body does not shrink as it
 * does with plain averaging. Borders and sharp edges are evened out along themselves.
 */
export function relax(
  mesh: Mesh,
  { strength, repeat, keepSize = true }: { strength: number; repeat: number; keepSize?: boolean },
): Mesh {
  const n = mesh.pointCount;
  // Neighbours in one list: only along the line for points on a line, none for its corners.
  const starts = new Uint32Array(n + 1);
  const near: number[] = [];
  const line = (h: number) => mesh.twin[h]! < 0 || (mesh.marks[h]! & 2) !== 0;
  for (let p = 0; p < n; p++) {
    const fan = mesh.around(p);
    const all = new Set<number>();
    const lines = new Set<number>();
    for (const h of fan) {
      all.add(mesh.to(h));
      if (line(h)) lines.add(mesh.to(h));
      const back = mesh.prev(h);
      all.add(mesh.from(back));
      if (line(back)) lines.add(mesh.from(back));
    }
    if (lines.size === 2) near.push(...lines);
    else if (lines.size < 2) near.push(...all);
    starts[p + 1] = near.length;
  }
  const forward = Math.min(1, Math.max(0, strength)) * 0.6;
  // Lets through what is larger than about ten edges.
  const back = keepSize && forward > 0 ? 1 / (0.1 - 1 / forward) : 0;
  let points: Float64Array = mesh.points.slice();
  let spare = new Float64Array(points.length);
  const pass = (by: number) => {
    for (let p = 0; p < n; p++) {
      const [from, to] = [starts[p]!, starts[p + 1]!];
      for (let k = 0; k < 3; k++) {
        const v = points[p * 3 + k]!;
        let sum = 0;
        for (let i = from; i < to; i++) sum += points[near[i]! * 3 + k]!;
        spare[p * 3 + k] = to > from ? v + (sum / (to - from) - v) * by : v;
      }
    }
    [points, spare] = [spare, points as Float64Array<ArrayBuffer>];
  };
  for (let i = 0; i < Math.min(200, Math.round(repeat)); i++) {
    pass(forward);
    if (back) pass(back);
  }
  return mesh.withPoints(points);
}

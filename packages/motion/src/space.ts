import type { Animated, Keyframe, Vec3 } from "@rune/document";
import { sample } from "./interpolate.ts";
import { cubicAtLength, mix } from "./path.ts";

/** 4×4 matrix, column by column, as WebGL and three take it. */
export type Matrix4 = readonly number[];
export const IDENTITY4: Matrix4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** The result applies `n` first, then `m`. */
export function multiply4(m: Matrix4, n: Matrix4): Matrix4 {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (m[k * 4 + r] as number) * (n[c * 4 + k] as number);
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

export const apply4 = (m: Matrix4, [x, y, z]: Vec3): Vec3 =>
  [0, 1, 2].map(
    (r) =>
      (m[r] as number) * x +
      (m[4 + r] as number) * y +
      (m[8 + r] as number) * z +
      (m[12 + r] as number),
  ) as Vec3;

/** Scale, then turn around x, then y, then z, then move. Degrees. */
export function placeMatrix(position: Vec3, rotation: Vec3, scale: Vec3): Matrix4 {
  const [a, b, c] = rotation.map((d) => (d * Math.PI) / 180) as Vec3;
  const [sx, cx, sy, cy, sz, cz] = [a, b, c].flatMap((r) => [Math.sin(r), Math.cos(r)]) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [x, y, z] = scale;
  return [
    cz * cy * x,
    sz * cy * x,
    -sy * x,
    0,
    (cz * sy * sx - sz * cx) * y,
    (sz * sy * sx + cz * cx) * y,
    cy * sx * y,
    0,
    (cz * sy * cx + sz * sx) * z,
    (sz * sy * cx - cz * sx) * z,
    cy * cx * z,
    0,
    ...position,
    1,
  ];
}

const normal = (v: Vec3): Vec3 => {
  const size = Math.hypot(...v);
  return size > 1e-9 ? [v[0] / size, v[1] / size, v[2] / size] : [0, 0, 0];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Stands at `eye` with -z towards `target`, y up, then rolled around the view by `roll` degrees. */
export function lookAt(eye: Vec3, target: Vec3, roll = 0): Matrix4 {
  let z = normal([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  if (Math.hypot(...z) === 0) z = [0, 0, 1];
  // Straight up or down has no "up" of its own; -z keeps the picture from flipping.
  const up: Vec3 = Math.abs(z[1]) > 0.99999 ? [0, 0, z[1] > 0 ? -1 : 1] : [0, 1, 0];
  const x = normal(cross(up, z));
  const y = cross(z, x);
  const matrix = [...x, 0, ...y, 0, ...z, 0, ...eye, 1];
  return roll ? multiply4(matrix, placeMatrix([0, 0, 0], [0, 0, roll], [1, 1, 1])) : matrix;
}

const same = (v: Vec3) => v;
export const mixVec3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];
export const vec3At = (value: Animated<Vec3>, t: number): Vec3 =>
  sample(value, t, same, (a, b, k) => mixVec3(a.v, b.v, k));

type Key3 = Keyframe<Vec3> extends infer K ? Omit<K, "pathOut" | "pathIn"> : never;
/** A position in space; its keys may bend the path. */
export interface Position3 {
  v: Vec3;
  keys?: (Key3 & { pathOut?: Vec3 | undefined; pathIn?: Vec3 | undefined })[] | undefined;
}
const plus = (a: Vec3, b: Vec3 = [0, 0, 0]): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const position3At = (value: Position3, t: number): Vec3 =>
  sample(value as Animated<Vec3>, t, same, (from, to, k) => {
    const a = from as unknown as NonNullable<Position3["keys"]>[number];
    const b = to as unknown as NonNullable<Position3["keys"]>[number];
    return a.pathOut || b.pathIn
      ? cubicAtLength([a.v, plus(a.v, a.pathOut), plus(b.v, b.pathIn), b.v], k)
      : mixVec3(a.v, b.v, k);
  });

/** Undoes a matrix that moves, turns and scales. Null for one that flattens. */
export function invert4(m: Matrix4): Matrix4 | null {
  const [a, b, c] = [0, 1, 2].map((i) => m.slice(i * 4, i * 4 + 3) as Vec3) as [Vec3, Vec3, Vec3];
  const rows = [cross(b, c), cross(c, a), cross(a, b)];
  const det = a[0] * rows[0]![0] + a[1] * rows[0]![1] + a[2] * rows[0]![2];
  const size = Math.hypot(...a) * Math.hypot(...b) * Math.hypot(...c);
  if (!(Math.abs(det) > size * 1e-12) || size === 0) return null;
  const inverse = rows.map((r) => r.map((v) => v / det)) as [Vec3, Vec3, Vec3];
  const t = [m[12] as number, m[13] as number, m[14] as number];
  const back = inverse.map((r) => -(r[0] * t[0]! + r[1] * t[1]! + r[2] * t[2]!));
  return [
    ...[inverse[0][0], inverse[1][0], inverse[2][0], 0],
    ...[inverse[0][1], inverse[1][1], inverse[2][1], 0],
    ...[inverse[0][2], inverse[1][2], inverse[2][2], 0],
    ...[back[0]!, back[1]!, back[2]!, 1],
  ];
}

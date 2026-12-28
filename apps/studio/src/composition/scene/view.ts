import type { Scene, SceneObject, Vec2, Vec3 } from "@rune/document";
import {
  apply,
  type FrameLayer,
  IDENTITY4,
  invert,
  type Matrix,
  type Matrix4,
  objectMatrix,
  placeMatrix,
  projectPoint,
  type SceneFrame,
  SENSOR_WIDTH,
} from "@rune/motion";

/** Between the stage and a scene: where scene points show, and what a pointer points at. Pure. */

export interface SceneSight {
  frame: SceneFrame;
  /** The view's own pixels, around its middle, to composition pixels. */
  matrix: Matrix;
}
export interface Ray {
  from: Vec3;
  direction: Vec3;
}

export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (v: Vec3): Vec3 => {
  const size = Math.hypot(...v);
  return size > 1e-12 ? [v[0] / size, v[1] / size, v[2] / size] : [0, 0, 0];
};
export const column = (m: Matrix4, i: number): Vec3 => [
  m[i * 4] as number,
  m[i * 4 + 1] as number,
  m[i * 4 + 2] as number,
];
export const originOf = (m: Matrix4) => column(m, 3);

export const sightOf = (layer: FrameLayer | undefined): SceneSight | null =>
  layer?.content.type === "scene" ? { frame: layer.content.scene, matrix: layer.matrix } : null;

/** Composition pixels of a scene point, or null behind the camera. */
export function toComp({ frame, matrix }: SceneSight, point: Vec3): Vec2 | null {
  const p = projectPoint(frame, point);
  return p && apply(matrix, [p.x - frame.width / 2, p.y - frame.height / 2]);
}

/** The line from the camera through a composition point. */
export function rayAt({ frame, matrix }: SceneSight, point: Vec2): Ray | null {
  const back = invert(matrix);
  if (!back) return null;
  const [x, y] = apply(back, point);
  const { matrix: m, lens } = frame.camera;
  const k = SENSOR_WIDTH / (frame.width * lens);
  const right = column(m, 0);
  const up = column(m, 1);
  const behind = column(m, 2);
  return {
    from: originOf(m),
    direction: unit(add(add([-behind[0], -behind[1], -behind[2]], right, x * k), up, -y * k)),
  };
}

/** Composition pixels one unit covers at a point; 0 behind the camera. */
export function sizeAt({ frame, matrix }: SceneSight, point: Vec3): number {
  const p = projectPoint(frame, point);
  if (!p) return 0;
  const zoom = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
  return ((frame.width * frame.camera.lens) / SENSOR_WIDTH / p.depth) * zoom;
}

/** How far along `origin + s * axis` the ray passes nearest. Null when it runs along the axis. */
export function alongAxis(ray: Ray, origin: Vec3, axis: Vec3): number | null {
  const size = dot(axis, axis);
  const lean = dot(axis, ray.direction);
  const spare = size - lean * lean;
  if (spare < size * 1e-4) return null;
  const w = add(ray.from, origin, -1);
  return (dot(axis, w) - lean * dot(ray.direction, w)) / spare;
}

/**
 * Moves along an axis with the pointer's way across the screen, so it neither jumps nor turns back
 * where the axis runs away from the eye. A line stays a line in perspective, and a step `s` along
 * it shows as `s * pace / (1 + s * fall)`: solved for `s`. Null for an axis that is only a dot.
 */
export function slideOf(sight: SceneSight, origin: Vec3, axis: Vec3) {
  const here = projectPoint(sight.frame, origin);
  const root = toComp(sight, origin);
  if (!here || !root) return null;
  // Any other point of the line will do, as long as it is in front of the camera.
  const step = (0.1 * here.depth) / Math.max(1e-9, Math.hypot(...axis));
  const there = projectPoint(sight.frame, add(origin, axis, step));
  const tip = toComp(sight, add(origin, axis, step));
  if (!there || !tip) return null;
  const fall = (there.depth / here.depth - 1) / step;
  const k = (1 + step * fall) / step;
  const [px, py] = [(tip[0] - root[0]) * k, (tip[1] - root[1]) * k];
  const pace = Math.hypot(px, py);
  if (pace < 1e-9) return null;
  const way: Vec2 = [px / pace, py / pace];
  return {
    way,
    /** Composition pixels of one step, where the drag starts. */
    pace,
    /** 1 for an axis across the view, 0 for one that points at the eye. */
    open: pace / Math.max(1e-9, sizeAt(sight, origin) * Math.hypot(...axis)),
    /** How far along the axis a composition point is. */
    at(point: Vec2): number {
      const along = (point[0] - root[0]) * way[0] + (point[1] - root[1]) * way[1];
      return along / Math.max(pace - along * fall, pace * 0.05);
    },
  };
}

/** Where the ray meets a plane in front of the camera. */
export function onPlane(ray: Ray, origin: Vec3, normal: Vec3): Vec3 | null {
  const lean = dot(ray.direction, normal);
  if (Math.abs(lean) < 1e-4) return null;
  const t = dot(add(origin, ray.from, -1), normal) / lean;
  return t > 0 ? add(ray.from, ray.direction, t) : null;
}

/** A direction in the scene, written along the axes of a matrix. Null for a flattened one. */
export function intoSpace(m: Matrix4, v: Vec3): Vec3 | null {
  const [a, b, c] = [column(m, 0), column(m, 1), column(m, 2)];
  const volume = dot(a, cross(b, c));
  if (Math.abs(volume) < 1e-12) return null;
  return [dot(v, cross(b, c)) / volume, dot(a, cross(v, c)) / volume, dot(a, cross(b, v)) / volume];
}

export function parentOf(scene: Scene, o: SceneObject, t: number): Matrix4 {
  const parent = o.parentId ? scene.objects[o.parentId] : undefined;
  return parent ? objectMatrix(scene, parent, t) : IDENTITY4;
}

/**
 * The axes the three rotation values turn around. An object turns around x, then y, then z, so
 * each ring changes one value only and its keys stay readable.
 */
export function turnAxes(parent: Matrix4, rotation: Vec3): [Vec3, Vec3, Vec3] {
  const [, b, c] = rotation.map((d) => (d * Math.PI) / 180) as Vec3;
  const [px, py, pz] = [0, 1, 2].map((i) => unit(column(parent, i))) as [Vec3, Vec3, Vec3];
  const inParent = (v: Vec3) =>
    unit(add(add([v[0] * px[0], v[0] * px[1], v[0] * px[2]], py, v[1]), pz, v[2]));
  return [
    inParent([Math.cos(c) * Math.cos(b), Math.sin(c) * Math.cos(b), -Math.sin(b)]),
    inParent([-Math.sin(c), Math.cos(c), 0]),
    pz,
  ];
}

const DEG = 180 / Math.PI;

/** `v` turned around a direction of length 1. */
export function turnVector(v: Vec3, axis: Vec3, degrees: number): Vec3 {
  const [c, s] = [Math.cos(degrees / DEG), Math.sin(degrees / DEG)];
  return add(add(add([0, 0, 0], v, c), cross(axis, v), s), axis, dot(axis, v) * (1 - c));
}

/** Of all numbers for one and the same turn, those nearest to the ones it had. */
function nearest(angles: Vec3, to: Vec3): Vec3 {
  const wound = (v: Vec3) =>
    v.map((a, i) => a + 360 * Math.round(((to[i] as number) - a) / 360)) as Vec3;
  const far = (v: Vec3) => v.reduce((sum, a, i) => sum + Math.abs(a - (to[i] as number)), 0);
  const [a, b] = [wound(angles), wound([angles[0] + 180, 180 - angles[1], angles[2] + 180])];
  return far(b) < far(a) - 1e-6 ? b : a;
}

/** The rotation values, x then y then z, of three axes at right angles. */
export function anglesOf(x: Vec3, y: Vec3, z: Vec3, like: Vec3 = [0, 0, 0]): Vec3 {
  const turn = Math.asin(Math.max(-1, Math.min(1, -x[2])));
  // Turned a quarter around y, x and z turn around the same line: z keeps what it had.
  if (Math.abs(x[2]) > 0.999999) {
    const keep = like[2] / DEG;
    const both = Math.atan2(-z[1], y[1]);
    return nearest([(both + (x[2] < 0 ? keep : -keep)) * DEG, turn * DEG, like[2]], like);
  }
  const angles = [Math.atan2(y[2], z[2]), turn, Math.atan2(x[1], x[0])];
  return nearest(angles.map((a) => a * DEG) as Vec3, like);
}

/** The rotation values after a turn around any direction of the scene. */
export function turnedBy(parent: Matrix4, rotation: Vec3, axis: Vec3, degrees: number): Vec3 {
  const own = placeMatrix([0, 0, 0], rotation, [1, 1, 1]);
  const around = [0, 1, 2].map((i) => unit(column(parent, i))) as [Vec3, Vec3, Vec3];
  const turned = [0, 1, 2].map((i) => {
    const v = column(own, i);
    const world = add(add(add([0, 0, 0], around[0], v[0]), around[1], v[1]), around[2], v[2]);
    const next = turnVector(world, axis, degrees);
    return around.map((a) => dot(a, next)) as Vec3;
  }) as [Vec3, Vec3, Vec3];
  return anglesOf(...turned, rotation);
}

/** Two directions across an axis, for drawing a ring and measuring angles on it. */
export function across(axis: Vec3): [Vec3, Vec3] {
  const spare: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(spare, axis));
  return [u, cross(axis, u)];
}

/** Degrees turned around `axis` between two rays, or null when the ring is seen from its edge. */
export function turnBetween(from: Ray, to: Ray, origin: Vec3, axis: Vec3): number | null {
  if (Math.abs(dot(from.direction, axis)) < 0.2) return null;
  const a = onPlane(from, origin, axis);
  const b = onPlane(to, origin, axis);
  if (!a || !b) return null;
  const [u, v] = across(axis);
  const angle = (p: Vec3) => {
    const d = add(p, origin, -1);
    return Math.atan2(dot(d, v), dot(d, u));
  };
  let turn = ((angle(b) - angle(a)) * 180) / Math.PI;
  if (turn > 180) turn -= 360;
  if (turn < -180) turn += 360;
  return turn;
}

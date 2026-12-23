/**
 * Lights as the shader needs them, where each render's shadow comes from, and the views their
 * shadow maps are drawn from.
 *
 * What the intensity means (a white matte surface facing the light shows 1.0 at full white):
 * - sun: 5 shows full white, whatever the distance.
 * - point, spot: 5 shows full white 1000 units away, falling with the square of the distance.
 * - area: the brightness of the panel itself, 1 is white. A larger panel gives more light.
 */
import { type FrameLight, lookAt, type Matrix4, multiply4 } from "@rune/motion";
import { toLinear } from "./tone.ts";
import { add, type Ball, column, dot, length, scale, sub, unit, type V3 } from "./volume.ts";

export const LIGHT_KIND = { sun: 0, point: 1, spot: 2, area: 3 } as const;
export const REFERENCE_DISTANCE = 1000;
const PER_UNIT = 0.2 * Math.PI;

export interface Light {
  kind: number;
  position: V3;
  direction: V3;
  color: V3;
  halfWidth: V3;
  halfHeight: V3;
  cosOuter: number;
  cosInner: number;
  /** Radius of the source; for a sun the tangent of its angular radius. */
  size: number;
  shadow: boolean;
}

export function describeLight(light: FrameLight): Light {
  const m = light.matrix;
  const gain = light.light === "area" ? 1 : PER_UNIT;
  const color = [0, 1, 2].map(
    (i) => toLinear(light.color[i]!) * light.color[3] * light.intensity * gain,
  ) as V3;
  const softness = Math.min(1, Math.max(0, light.softness));
  const [width, height] = light.size;
  const outer = Math.cos((Math.min(179, light.angle) * Math.PI) / 360);
  const inner = Math.cos((Math.min(179, light.angle) * (1 - softness) * Math.PI) / 360);
  let size = softness * 150;
  if (light.light === "sun") size = Math.tan(((0.25 + softness * 15) * Math.PI) / 180);
  if (light.light === "area") size = Math.sqrt((Math.abs(width * height) || 0) / Math.PI);
  return {
    kind: LIGHT_KIND[light.light],
    position: column(m, 3),
    direction: unit(scale(column(m, 2), -1), [0, 0, -1]),
    color,
    halfWidth: scale(column(m, 0), width / 2),
    halfHeight: scale(column(m, 1), height / 2),
    cosOuter: outer,
    cosInner: Math.max(inner, outer + 1e-4),
    size,
    shadow: light.castShadow && Math.max(...color) > 0,
  };
}

/** Whether two renders of a light would cast different shadows. */

/** Where this render's shadow comes from: a point of the source, or a direction towards a sun. */
export function shadowSource(light: Light, at: [number, number], disk: [number, number]): V3 {
  if (light.kind === LIGHT_KIND.area) {
    return add(
      light.position,
      add(scale(light.halfWidth, at[0] * 2 - 1), scale(light.halfHeight, at[1] * 2 - 1)),
    );
  }
  const d = light.direction;
  const side = unit(Math.abs(d[1]) < 0.99 ? [d[2], 0, -d[0]] : [1, 0, 0]);
  const up: V3 = [
    d[1] * side[2] - d[2] * side[1],
    d[2] * side[0] - d[0] * side[2],
    d[0] * side[1] - d[1] * side[0],
  ];
  const offset = add(scale(side, disk[0] * light.size), scale(up, disk[1] * light.size));
  if (light.kind === LIGHT_KIND.sun) return unit(add(scale(d, -1), offset));
  return add(light.position, offset);
}

export interface ShadowView {
  /** Scene space to clip space. */
  matrix: Matrix4;
  perspective: boolean;
  near: number;
  far: number;
  /** Width of the map in scene units; for a perspective view per unit of distance. */
  span: number;
}

/** What a shadow map must hold: what is seen, and how far anything that can block it reaches. */
export interface Reach {
  seen: Ball;
  all: Ball;
}

const view = (eye: V3, target: V3): Matrix4 => {
  const m = lookAt(eye, target);
  const [x, y, z] = [column(m, 0), column(m, 1), column(m, 2)];
  return [
    ...[x[0], y[0], z[0], 0],
    ...[x[1], y[1], z[1], 0],
    ...[x[2], y[2], z[2], 0],
    ...[-dot(x, eye), -dot(y, eye), -dot(z, eye), 1],
  ];
};

/** A parallel view along `-towards`. */
export function directionView(towards: V3, { seen, all }: Reach): ShadowView {
  const eye = add(seen.center, towards);
  const depth = length(sub(all.center, seen.center)) + all.radius + 1;
  const r = seen.radius * 1.02;
  const near = 1 - depth;
  const far = 1 + depth;
  const projection = [
    ...[1 / r, 0, 0, 0],
    ...[0, 1 / r, 0, 0],
    ...[0, 0, -2 / (far - near), 0],
    ...[0, 0, -(far + near) / (far - near), 1],
  ];
  return {
    matrix: multiply4(projection, view(eye, seen.center)),
    perspective: false,
    near,
    far,
    span: r * 2,
  };
}

function frustum(eye: V3, target: V3, tan: number, near: number, far: number): ShadowView {
  const projection = [
    ...[1 / tan, 0, 0, 0],
    ...[0, 1 / tan, 0, 0],
    ...[0, 0, -(far + near) / (far - near), -1],
    ...[0, 0, (-2 * far * near) / (far - near), 0],
  ];
  return {
    matrix: multiply4(projection, view(eye, target)),
    perspective: true,
    near,
    far,
    span: tan * 2,
  };
}

const AXES: V3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
/** A little past 90 degrees, so filtering at a cube's edge still finds its neighbour. */
const FACE_TAN = 1.04;

export const nearOf = (distance: number, all: Ball) =>
  Math.max(distance - all.radius, all.radius * 0.005, 0.5);

/** A point light among what it lights needs six views. Decided once a frame, from its middle. */
export const needsCube = (light: Light, { seen }: Reach) =>
  light.kind === LIGHT_KIND.point &&
  length(sub(seen.center, light.position)) <= seen.radius * 1.15 + light.size;

/** The views of one light from `source`: one fitted view, or the six faces of a cube. */
export function shadowViews(light: Light, source: V3, reach: Reach, cube: boolean): ShadowView[] {
  if (light.kind === LIGHT_KIND.sun) return [directionView(source, reach)];
  const { seen, all } = reach;
  const to = sub(seen.center, source);
  const distance = length(to);
  const reachAll = length(sub(all.center, source));
  const far = reachAll + all.radius + 1;
  const near = Math.min(nearOf(reachAll, all), far / 2);
  if (cube) return AXES.map((axis) => frustum(source, add(source, axis), FACE_TAN, near, far));
  const outside = distance > seen.radius * 1.15;
  const fit = outside ? Math.tan(Math.asin(seen.radius / distance)) : Infinity;
  // A spot lights nothing outside its cone; other lights get at most 150 degrees.
  const widest = light.kind === LIGHT_KIND.spot ? Math.tan(Math.acos(light.cosOuter)) * 1.05 : 3.7;
  const tan = Math.min(fit * 1.02, widest);
  // Aim at what is seen while that is inside the light's own cone, else along the light.
  const aim = outside && fit <= widest ? seen.center : add(source, light.direction);
  return [frustum(source, aim, tan, near, far)];
}

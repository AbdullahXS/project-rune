import type { Animated, Keyframe, Vec3 } from "@rune/document";
import {
  ease,
  keyIndexAt,
  numberAt,
  type Position3,
  position3At,
  positionAt,
  vec3At,
  vecAt,
} from "@rune/motion";
import type { Prop, PropKind } from "./properties.ts";

/** The value graph: what each curve is worth over time and where its handles sit. */

/** Kinds without a number to plot show how far each segment has got instead, 0 to 1. */
export const hasValues = (kind: PropKind) => kind !== "color" && kind !== "path";

const SIZES: Partial<Record<PropKind, number>> = { vec2: 2, position: 2, vec3: 3, position3: 3 };
export const dimensions = (kind: PropKind) => SIZES[kind] ?? 1;

export function curveAt(prop: Prop, anim: Animated<unknown>, t: number, dim: number): number {
  if (prop.kind === "number") return numberAt(anim as Animated<number>, t);
  if (prop.kind === "vec2") return vecAt(anim as Animated<[number, number]>, t)[dim] as number;
  if (prop.kind === "position") {
    return positionAt(anim as Animated<[number, number]>, t)[dim] as number;
  }
  if (prop.kind === "vec3") return vec3At(anim as Animated<Vec3>, t)[dim] as number;
  if (prop.kind === "position3") return position3At(anim as Position3, t)[dim] as number;
  const keys = anim.keys ?? [];
  const i = keyIndexAt(keys, t);
  const a = keys[i];
  const b = keys[i + 1];
  if (!a) return 0;
  if (!b) return i % 2;
  const progress = a.hold ? 0 : ease(a.out ?? [0, 0], b.in ?? [1, 1], (t - a.t) / (b.t - a.t));
  // Up one segment, down the next, so the curve stays continuous.
  return i % 2 === 0 ? progress : 1 - progress;
}

export const keyValue = (prop: Prop, key: Keyframe<unknown>, index: number, dim: number) =>
  !hasValues(prop.kind)
    ? index % 2
    : prop.kind === "number"
      ? (key.v as number)
      : ((key.v as number[])[dim] as number);

/** Lowest and highest value of the curves between two times, with a little air. */
export function valueRange(
  prop: Prop,
  anim: Animated<unknown>,
  from: number,
  to: number,
): [number, number] {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  const add = (v: number) => {
    low = Math.min(low, v);
    high = Math.max(high, v);
  };
  for (let d = 0; d < dimensions(prop.kind); d++) {
    for (const [i, k] of (anim.keys ?? []).entries()) add(keyValue(prop, k, i, d));
    for (let s = 0; s <= 200; s++) add(curveAt(prop, anim, from + ((to - from) * s) / 200, d));
  }
  if (!Number.isFinite(low)) [low, high] = [0, 1];
  const air = (high - low) * 0.15 || Math.max(Math.abs(high) * 0.2, 1 / (prop.scale ?? 1));
  return [low - air, high + air];
}

export type Handle = [number, number];

/** A dragged handle as the normalised pair of its segment. */
export function handleFrom(
  a: { t: number; v: number },
  b: { t: number; v: number },
  t: number,
  v: number,
  old: Handle,
): Handle {
  const x = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  // A flat segment has no height to measure against, so only the reach changes.
  const y = Math.abs(b.v - a.v) > 1e-9 ? (v - a.v) / (b.v - a.v) : old[1];
  return [Math.round(x * 1e4) / 1e4, Math.round(Math.min(10, Math.max(-10, y)) * 1e4) / 1e4];
}

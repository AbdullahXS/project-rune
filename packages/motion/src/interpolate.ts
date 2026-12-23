import type { Animated, BezierPath, Keyframe, Vec2 } from "@rune/document";
import { ease, type Handle } from "./easing.ts";
import { type Cubic, cubicAtLength, mix, mixPath, mixVec } from "./path.ts";

/** Red, green, blue and opacity, each 0–1, display-encoded and not premultiplied. */
export type Rgba = readonly [number, number, number, number];

const LINEAR_OUT: Handle = [0, 0];
const LINEAR_IN: Handle = [1, 1];

/** Index of the last key at or before `t`, or -1. */
export function keyIndexAt(keys: readonly { t: number }[], t: number): number {
  let lo = 0;
  let hi = keys.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((keys[mid] as { t: number }).t <= t) lo = mid + 1;
    else hi = mid - 1;
  }
  return hi;
}

export function sample<T, R>(
  value: Animated<T>,
  t: number,
  read: (v: T) => R,
  between: (a: Keyframe<T>, b: Keyframe<T>, progress: number) => R,
): R {
  const { keys } = value;
  const [first] = keys ?? [];
  if (!keys || !first) return read(value.v);
  if (t <= first.t) return read(first.v);
  const i = keyIndexAt(keys, t);
  const a = keys[i] as Keyframe<T>;
  const b = keys[i + 1];
  if (!b || a.hold || t === a.t) return read(a.v);
  return between(a, b, ease(a.out ?? LINEAR_OUT, b.in ?? LINEAR_IN, (t - a.t) / (b.t - a.t)));
}

const same = <T>(v: T) => v;
export const numberAt = (value: Animated<number>, t: number): number =>
  sample(value, t, same, (a, b, k) => mix(a.v, b.v, k));

export const vecAt = (value: Animated<Vec2>, t: number): Vec2 =>
  sample(value, t, same, (a, b, k) => mixVec(a.v, b.v, k));

/** The bent path between two position keys, or null when it is straight. */
export function pathBetween(a: Keyframe<Vec2>, b: Keyframe<Vec2>): Cubic | null {
  if (!a.pathOut && !b.pathIn) return null;
  const [ox, oy] = a.pathOut ?? [0, 0];
  const [ix, iy] = b.pathIn ?? [0, 0];
  return [a.v, [a.v[0] + ox, a.v[1] + oy], [b.v[0] + ix, b.v[1] + iy], b.v];
}

export const positionAt = (value: Animated<Vec2>, t: number): Vec2 =>
  sample(value, t, same, (a, b, k) => {
    const curve = pathBetween(a, b);
    return curve ? cubicAtLength(curve, k) : mixVec(a.v, b.v, k);
  });

export const pathAt = (value: Animated<BezierPath>, t: number): BezierPath =>
  sample(value, t, same, (a, b, k) => mixPath(a.v, b.v, k));

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toDisplay = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Mixed as light, so red to green passes through yellow instead of a muddy brown. */
export function mixColor(a: Rgba, b: Rgba, t: number): Rgba {
  const alpha = clamp(mix(a[3], b[3], t));
  if (alpha === 0) return [0, 0, 0, 0];
  const channel = (i: 0 | 1 | 2) =>
    toDisplay(clamp(mix(toLinear(a[i]) * a[3], toLinear(b[i]) * b[3], t) / alpha));
  return [channel(0), channel(1), channel(2), alpha];
}

export function parseHex(hex: string): Rgba {
  let h = hex.replace("#", "");
  if (h.length < 6) h = [...h].map((x) => x + x).join("");
  const at = (i: number) => Number.parseInt(h.slice(i, i + 2), 16) / 255;
  return [at(0), at(2), at(4), h.length >= 8 ? at(6) : 1];
}

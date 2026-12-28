import type { Animated, Keyframe, Vec3 } from "@rune/document";
import { cubicLength, easeSpeed, type Handle, keyIndexAt, pathBetween, setKey } from "@rune/motion";
import type { PropKind } from "../properties.ts";

/**
 * The speed of a property over time, and the easing that gives a wanted speed. A handle of a
 * segment reaches over a share of its time (the influence) at a steepness that is the speed there.
 */

export type Side = "in" | "out";
type Key = Keyframe<unknown> & { pathOut?: Vec3; pathIn?: Vec3 };
const START: Handle = [0, 0];
const END: Handle = [1, 1];
/** Influence given to a handle that had none. */
const THIRD = 1 / 3;

/**
 * What the value travels from one key to the next: signed for numbers, the way along the path for
 * places, and 1 for colours and shapes, whose speed is a share of the change.
 */
export function distance(kind: PropKind, a: Key, b: Key): number {
  if (kind === "number") return (b.v as number) - (a.v as number);
  if (kind === "position") {
    const bent = pathBetween(a as Keyframe<[number, number]>, b as Keyframe<[number, number]>);
    if (bent) return cubicLength(bent);
  }
  if (kind === "position3" && (a.pathOut || b.pathIn)) {
    const [p, q] = [a.v as Vec3, b.v as Vec3];
    const bend = (at: Vec3, by: Vec3 = [0, 0, 0]): Vec3 => [
      at[0] + by[0],
      at[1] + by[1],
      at[2] + by[2],
    ];
    return cubicLength<Vec3>([p, bend(p, a.pathOut), bend(q, b.pathIn), q]);
  }
  if (kind === "color" || kind === "path") return 1;
  const [p, q] = [a.v as Vec3, b.v as Vec3];
  return Math.hypot(...p.map((v, i) => (q[i] as number) - v));
}

/** Units a second at `t`; the side matters only on a key. */
export function speedAt(
  kind: PropKind,
  anim: Animated<unknown>,
  t: number,
  side: Side = "out",
): number {
  const keys = (anim.keys ?? []) as Key[];
  let i = keyIndexAt(keys, t);
  if (side === "in" && keys[i]?.t === t) i--;
  const a = keys[i];
  const b = keys[i + 1];
  if (!a || !b || a.hold) return 0;
  const span = b.t - a.t;
  return (easeSpeed(a.out ?? START, b.in ?? END, (t - a.t) / span) * distance(kind, a, b)) / span;
}

export interface Knob {
  speed: number;
  /** Share of the segment's time, 0 to 1. */
  influence: number;
}

/** Speed and influence on one side of key `i`; null where nothing moves on that side. */
export function knobAt(
  kind: PropKind,
  anim: Animated<unknown>,
  i: number,
  side: Side,
): Knob | null {
  const keys = (anim.keys ?? []) as Key[];
  const [a, b] = side === "out" ? [keys[i], keys[i + 1]] : [keys[i - 1], keys[i]];
  if (!a || !b || a.hold) return null;
  const influence = side === "out" ? (a.out ?? START)[0] : 1 - (b.in ?? END)[0];
  return { speed: speedAt(kind, anim, side === "out" ? a.t : b.t, side), influence };
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** The property with one side of key `i` changed. */
export function withKnob(
  kind: PropKind,
  anim: Animated<unknown>,
  i: number,
  side: Side,
  to: Partial<Knob>,
): Animated<unknown> {
  const now = knobAt(kind, anim, i, side);
  const keys = (anim.keys ?? []) as Key[];
  const key = keys[i];
  const [a, b] = side === "out" ? [key, keys[i + 1]] : [keys[i - 1], key];
  if (!now || !key || !a || !b) return anim;
  const x = Math.min(1, Math.max(0.001, to.influence ?? (now.influence || THIRD)));
  const way = distance(kind, a, b);
  const span = b.t - a.t;
  const old: Handle = side === "out" ? (a.out ?? START) : (b.in ?? END);
  // Where the value stays the same there is no speed to set.
  const rise =
    Math.abs(way) > 1e-9
      ? (((to.speed ?? now.speed) * span) / way) * x
      : side === "out"
        ? old[1]
        : 1 - old[1];
  const y = Math.min(10, Math.max(-10, side === "out" ? rise : 1 - rise));
  const handle: Handle = side === "out" ? [round(x), round(y)] : [round(1 - x), round(y)];
  return setKey(anim, key.t, key.v, { [side]: handle });
}

/** Both sides at one speed: the value flows through the key without a jerk. */
export function flowsThrough(kind: PropKind, anim: Animated<unknown>, i: number): boolean {
  const [a, b] = [knobAt(kind, anim, i, "in"), knobAt(kind, anim, i, "out")];
  if (!a || !b) return false;
  return Math.abs(a.speed - b.speed) <= 1e-3 * Math.max(1, Math.abs(a.speed), Math.abs(b.speed));
}

export function speedRange(kind: PropKind, anim: Animated<unknown>): [number, number] {
  const keys = anim.keys ?? [];
  const [from, to] = [keys[0]?.t ?? 0, keys.at(-1)?.t ?? 0];
  let [low, high] = [0, 0];
  const add = (v: number) => {
    low = Math.min(low, v);
    high = Math.max(high, v);
  };
  for (let s = 0; s <= 300; s++) add(speedAt(kind, anim, from + ((to - from) * s) / 300));
  keys.forEach((_, i) => {
    for (const side of ["in", "out"] as const) add(knobAt(kind, anim, i, side)?.speed ?? 0);
  });
  const air = (high - low) * 0.15 || 1;
  return [low < 0 ? low - air : 0, high > 0 ? high + air : 0];
}

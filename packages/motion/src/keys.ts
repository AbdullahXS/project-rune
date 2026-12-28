import type { Animated, Keyframe } from "@rune/document";
import type { Handle } from "./easing.ts";
import { keyIndexAt } from "./interpolate.ts";

/** Editing of animated values. Every function returns a new value; the input is never changed. */

/** Times closer than this are the same key. Far below one frame at any frame rate. */
export const SAME_TIME = 1e-4;

export const isAnimated = (value: Animated<unknown>) => (value.keys?.length ?? 0) > 0;

/** `t` on the frame grid. */
export const snapToFrame = (t: number, fps: number) =>
  Math.round((Math.round(t * fps) / fps) * 1e6) / 1e6;

/** The formula stays whatever happens to the keys below it. */
const build = <T>({ expr }: Animated<T>, v: T, keys: Keyframe<T>[]): Animated<T> => ({
  v,
  ...(keys.length > 0 && { keys }),
  ...(expr !== undefined && { expr }),
});

export const keyAt = <T>(value: Animated<T>, t: number): Keyframe<T> | undefined =>
  value.keys?.find((k) => Math.abs(k.t - t) < SAME_TIME);

/** Adds a key, or changes the one already at `t` while keeping its easing. */
export function setKey<T>(
  value: Animated<T>,
  t: number,
  v: T,
  extra: Partial<Keyframe<T>> = {},
): Animated<T> {
  const keys = [...(value.keys ?? [])];
  const at = keys.findIndex((k) => Math.abs(k.t - t) < SAME_TIME);
  if (at >= 0) {
    const old = keys[at] as Keyframe<T>;
    keys[at] = { ...old, ...extra, t: old.t, v };
  } else keys.splice(keyIndexAt(keys, t) + 1, 0, { ...extra, t, v });
  return build(value, value.v, keys);
}

/** What dragging a value does: a key at `t` when it is animated, a plain value otherwise. */
export const setValue = <T>(value: Animated<T>, t: number, v: T): Animated<T> =>
  isAnimated(value) ? setKey(value, t, v) : build(value, v, []);

/** Without its last key a value keeps what that key held. */
export function removeKeys<T>(value: Animated<T>, times: readonly number[]): Animated<T> {
  const gone = (k: Keyframe<T>) => times.some((t) => Math.abs(k.t - t) < SAME_TIME);
  const old = value.keys ?? [];
  const keys = old.filter((k) => !gone(k));
  return build(value, keys.length > 0 ? value.v : (old[0]?.v ?? value.v), keys);
}

/** Moves keys by `delta` seconds. A key that lands on one that stays replaces it. */
export function shiftKeys<T>(
  value: Animated<T>,
  times: readonly number[],
  delta: number,
): Animated<T> {
  return retimeKeys(value, times, (t) => t + delta);
}

/** Gives the chosen keys new times, for moving and for stretching. */
export function retimeKeys<T>(
  value: Animated<T>,
  times: readonly number[],
  to: (t: number) => number,
): Animated<T> {
  const chosen = (k: Keyframe<T>) => times.some((t) => Math.abs(k.t - t) < SAME_TIME);
  const moved: Keyframe<T>[] = [];
  for (const k of value.keys ?? []) {
    if (!chosen(k)) continue;
    const t = Math.round(to(k.t) * 1e6) / 1e6;
    if (!moved.some((m) => Math.abs(m.t - t) < SAME_TIME)) moved.push({ ...k, t });
  }
  const stay = (value.keys ?? []).filter(
    (k) => !chosen(k) && !moved.some((m) => Math.abs(m.t - k.t) < SAME_TIME),
  );
  return build(
    value,
    value.v,
    [...stay, ...moved].sort((a, b) => a.t - b.t),
  );
}

/** Sets the easing on both sides of the chosen keys, as "easy ease" does. */
export function easeKeys<T>(
  value: Animated<T>,
  times: readonly number[],
  easing: { out: Handle; in: Handle },
): Animated<T> {
  const chosen = (k: Keyframe<T>) => times.some((t) => Math.abs(k.t - t) < SAME_TIME);
  return build(
    value,
    value.v,
    (value.keys ?? []).map((k) => {
      if (!chosen(k)) return k;
      const { hold: _, ...rest } = k;
      return {
        ...rest,
        out: [easing.out[0], easing.out[1]],
        in: [easing.in[0], easing.in[1]],
      };
    }),
  );
}

export function holdKeys<T>(
  value: Animated<T>,
  times: readonly number[],
  hold: boolean,
): Animated<T> {
  return build(
    value,
    value.v,
    (value.keys ?? []).map((k) => {
      if (!times.some((t) => Math.abs(k.t - t) < SAME_TIME)) return k;
      const { hold: _, ...rest } = k;
      return hold ? { ...rest, hold } : rest;
    }),
  );
}

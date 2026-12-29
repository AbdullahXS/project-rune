import type { LayerOf } from "@rune/document";
import { numberAt } from "./expression/values.ts";
import { keyIndexAt } from "./interpolate.ts";

/** Which moment of its source a clip shows: at an even speed, or along a curve of its own. */

export type PlayingLayer = LayerOf<"video"> | LayerOf<"audio"> | LayerOf<"comp"> | LayerOf<"scene">;

/** The second of the source at composition time `t`, before any loop or end. */
export function sourceTime(layer: PlayingLayer, t: number): number {
  const { time, offset, speed } = layer.props;
  return time ? numberAt(time, t) : (t - layer.start) * speed + offset;
}

const STEP = 1e-4;
/** Source seconds per second: 0 stands still, below 0 runs backwards. */
export function sourceSpeed(layer: PlayingLayer, t: number): number {
  const { time, speed } = layer.props;
  if (!time) return speed;
  // Inside the stretch that begins at `t`: a key may turn the way round.
  const keys = time.keys ?? [];
  const next = keys[keyIndexAt(keys, t) + 1]?.t ?? Number.POSITIVE_INFINITY;
  const step = Math.min(STEP, Math.max(1e-7, (next - t) / 2));
  return (numberAt(time, t + step) - numberAt(time, t)) / step;
}

/** Lowest and highest second of the source between two composition times. */
export function sourceRange(layer: PlayingLayer, from: number, to: number): [number, number] {
  const ends = [sourceTime(layer, from), sourceTime(layer, to)];
  const { time } = layer.props;
  if (time?.keys) {
    // Handles may swing past the keys, so the way between them is looked at too.
    const steps = Math.min(4000, Math.max(50, Math.ceil((to - from) * 30)));
    for (let i = 1; i < steps; i++) ends.push(sourceTime(layer, from + ((to - from) * i) / steps));
    for (const { t } of time.keys) if (t > from && t < to) ends.push(sourceTime(layer, t));
  }
  return [Math.min(...ends), Math.max(...ends)];
}

/** Parts of [from, to) in which `place` lies in [low, high), found to a hundredth of a millisecond. */
export function spansInside(
  place: (t: number) => number,
  from: number,
  to: number,
  low: number,
  high: number,
  marks: readonly number[] = [],
): [number, number][] {
  if (to <= from) return [];
  const inside = (t: number) => {
    const p = place(t);
    return p >= low - 1e-9 && p < high - 1e-9;
  };
  const count = Math.min(100_000, Math.max(1, Math.ceil((to - from) * 100)));
  const times = [...marks.filter((t) => t > from && t < to), to];
  for (let i = 0; i < count; i++) times.push(from + ((to - from) * i) / count);
  times.sort((a, b) => a - b);
  const out: [number, number][] = [];
  let start = inside(from) ? from : null;
  for (let i = 1; i < times.length; i++) {
    const [a, b] = [times[i - 1] as number, times[i] as number];
    // The end itself is not played.
    const now = inside(b === to ? b - Math.min(1e-7, (b - a) / 2) : b);
    if (now === (start !== null)) continue;
    let [lo, hi] = [a, b];
    while (hi - lo > 1e-5) {
      const mid = (lo + hi) / 2;
      if (inside(mid) === now) hi = mid;
      else lo = mid;
    }
    if (now) start = hi;
    else {
      out.push([start as number, hi]);
      start = null;
    }
  }
  if (start !== null) out.push([start, to]);
  return out.filter(([a, b]) => b - a > 1e-5);
}

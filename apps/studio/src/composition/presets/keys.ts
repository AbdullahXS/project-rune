import type { Keyframe } from "@rune/document";
import { EASINGS, snapToFrame } from "@rune/motion";
import type { Span } from "./context.ts";
import type { Step } from "./types.ts";

/**
 * Steps of a preset as keys on the frame grid. Squeezed into fewer frames, moments that would
 * share a frame are dropped; the two ends stay, so a motion never stops short.
 */
export function placeKeys<V, R>(
  steps: readonly Step<V>[],
  span: Span,
  value: (v: V) => R,
  keep: "start" | "end",
): Keyframe<R>[] {
  const chosen = new Map<number, Step<V>>();
  for (const step of steps) {
    const frame = Math.round(step[0] * span.frames);
    const old = chosen.get(frame);
    // With no frame to move in, only the resting state is left.
    if (old && (span.frames === 0 ? keep === "start" : frame === 0)) continue;
    chosen.set(frame, step);
  }
  const ordered = [...chosen].sort((a, b) => a[0] - b[0]);
  return ordered.map(([frame, [, v, ease]], i) => {
    const before = ordered[i - 1]?.[1][2];
    const key: Keyframe<R> = {
      t: snapToFrame(span.start + frame / span.fps, span.fps),
      v: value(v),
    };
    if (ease === "hold") key.hold = true;
    else if (ease && i < ordered.length - 1) key.out = [...EASINGS[ease].out];
    if (before && before !== "hold") key.in = [...EASINGS[before].in];
    return key;
  });
}

/** One cycle after another from the span's start to the layer's end. */
export function cycles<V>(steps: readonly Step<V>[], span: Span, period: number) {
  const length = Math.max(1, Math.round(period * span.fps));
  const total = Math.round((span.last - span.start) * span.fps);
  const count = Math.min(Math.floor(2000 / Math.max(1, steps.length)), Math.ceil(total / length));
  const out: { steps: Step<V>[]; span: Span; index: number }[] = [];
  for (let index = 0; index < Math.max(1, count); index++) {
    const at = snapToFrame(span.start + (index * length) / span.fps, span.fps);
    out.push({ steps: [...steps], span: { ...span, start: at, frames: length }, index });
  }
  return out;
}

/** Keys of every cycle as one list; where two meet, the later cycle's first key stands. */
export function joinCycles<R>(lists: Keyframe<R>[][], end: number): Keyframe<R>[] {
  const out: Keyframe<R>[] = [];
  for (const list of lists) {
    for (const key of list) {
      const last = out.at(-1);
      if (last && key.t <= last.t + 1e-4) {
        out[out.length - 1] = { ...key, ...(last.in && { in: last.in }) };
      } else out.push(key);
    }
  }
  // Keys after the layer has gone are never seen; the first of them closes the last movement.
  const beyond = out.findIndex((k) => k.t >= end - 1e-4);
  return beyond < 0 ? out : out.slice(0, beyond + 1);
}

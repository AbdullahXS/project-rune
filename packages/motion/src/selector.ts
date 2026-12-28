import type { TextAnimator } from "@rune/document";
import { numberAt } from "./expression/values.ts";
import { noise, shuffled } from "./noise.ts";

/** A text selector at one moment. */
export interface FrameSelector {
  unit: "letter" | "word" | "line";
  start: number;
  end: number;
  offset: number;
  amount: number;
  shape: TextAnimator["selector"]["shape"];
  shuffle?: number;
  wiggle?: { phase: number; seed: number };
}

export const selectorAt = (s: TextAnimator["selector"], t: number): FrameSelector => ({
  unit: s.unit,
  start: numberAt(s.start, t),
  end: numberAt(s.end, t),
  offset: numberAt(s.offset, t),
  amount: numberAt(s.amount, t),
  shape: s.shape,
  ...(s.shuffle !== undefined && { shuffle: s.shuffle }),
  ...(s.wiggle && { wiggle: { phase: t * s.wiggle.speed, seed: s.wiggle.seed } }),
});

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** How strongly each of `count` units is changed: -1 to 1, 0 for units outside the range. */
export function unitWeights(selector: FrameSelector, count: number): number[] {
  const { shape, amount, offset, wiggle } = selector;
  const from = Math.min(selector.start, selector.end) + offset;
  const to = Math.max(selector.start, selector.end) + offset;
  const span = to - from;
  const weight = (i: number): number => {
    const a = i / count;
    const b = (i + 1) / count;
    if (shape === "square") {
      // The part of the unit inside the range, so units join in smoothly.
      return clamp((Math.min(b, to) - Math.max(a, from)) * count);
    }
    const x = span > 0 ? ((a + b) / 2 - from) / span : (a + b) / 2 < from ? 0 : 1;
    if (shape === "ramp-up") return clamp(x);
    if (shape === "ramp-down") return 1 - clamp(x);
    if (span <= 0 || x <= 0 || x >= 1) return 0;
    const d = Math.abs(x - 0.5) * 2;
    if (shape === "triangle") return 1 - d;
    if (shape === "round") return Math.sqrt(1 - d * d);
    return 0.5 + 0.5 * Math.cos(d * Math.PI);
  };
  const order = selector.shuffle === undefined ? null : shuffled(count, selector.shuffle);
  return Array.from({ length: count }, (_, i) => {
    const w = weight(order ? (order[i] as number) : i) * amount;
    return wiggle ? w * noise(wiggle.phase, i, wiggle.seed) : w;
  });
}

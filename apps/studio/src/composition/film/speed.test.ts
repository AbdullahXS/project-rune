import type { Animated } from "@rune/document";
import { numberAt } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { flowsThrough, knobAt, speedAt, withKnob } from "./speed.ts";

const keys = (list: object[]): Animated<unknown> => ({ v: 0, keys: list as never });
const eased = keys([
  { t: 0, v: 0, out: [0.33, 0] },
  { t: 1, v: 100, in: [0.67, 1], out: [0.2, 0.5] },
  { t: 3, v: 0, in: [0.6, 0.8] },
]);

describe("speed graph", () => {
  it("is the slope of the value", () => {
    for (const t of [0.1, 0.4, 0.8, 1.3, 2, 2.9]) {
      const h = 1e-5;
      const a = eased as Animated<number>;
      const slope = (numberAt(a, t + h) - numberAt(a, t - h)) / (2 * h);
      expect(speedAt("number", eased, t)).toBeCloseTo(slope, 1);
    }
    const straight = keys([
      { t: 0, v: 0 },
      { t: 2, v: 50 },
    ]);
    expect(speedAt("number", straight, 1)).toBe(25);
    expect(knobAt("number", straight, 0, "out")).toEqual({ speed: 25, influence: 0 });
  });

  it("gives a key the speed and influence asked for, falling values too", () => {
    for (const [i, side] of [
      [0, "out"],
      [1, "in"],
      [1, "out"],
      [2, "in"],
    ] as const) {
      const next = withKnob("number", eased, i, side, { speed: -40, influence: 0.4 });
      const knob = knobAt("number", next, i, side);
      expect(knob?.speed).toBeCloseTo(-40, 1);
      expect(knob?.influence).toBeCloseTo(0.4, 3);
      // The values at the keys do not change.
      for (const k of eased.keys ?? []) {
        expect(numberAt(next as Animated<number>, k.t)).toBe(k.v);
      }
    }
  });

  it("knows a key the value flows through", () => {
    expect(flowsThrough("number", eased, 1)).toBe(false);
    let smooth = withKnob("number", eased, 1, "in", { speed: 30, influence: 0.3 });
    smooth = withKnob("number", smooth, 1, "out", { speed: 30, influence: 0.3 });
    expect(flowsThrough("number", smooth, 1)).toBe(true);
  });

  it("measures places along their path and leaves a value that rests alone", () => {
    const move = keys([
      { t: 0, v: [0, 0] },
      { t: 2, v: [30, 40] },
    ]);
    expect(speedAt("position", move, 1)).toBe(25);
    const rests = keys([
      { t: 0, v: 5 },
      { t: 1, v: 5 },
    ]);
    const next = withKnob("number", rests, 0, "out", { speed: 80 });
    expect(speedAt("number", next, 0.5)).toBe(0);
  });
});

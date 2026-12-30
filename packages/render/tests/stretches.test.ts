import { expect, it } from "vitest";
import { keptFrames, runUp } from "../src/media/stretches.ts";

it("keeps what was not heard before", () => {
  expect(keptFrames(1000, 200, 1000)).toEqual({ from: 200, to: 1000, at: 200 });
});

it("knows that a decoder with fewer frames left out the beginning", () => {
  // The first stretch: 312 frames are missing, so what is there belongs 312 later.
  expect(keptFrames(1000, 0, 688)).toEqual({ from: 0, to: 688, at: 312 });
  expect(keptFrames(1000, 400, 688)).toEqual({ from: 88, to: 688, at: 400 });
});

it("drops what a decoder added to the end", () => {
  expect(keptFrames(1000, 200, 1100)).toEqual({ from: 200, to: 1000, at: 200 });
});

it("a stretch begins half a second early, and with six packets at least", () => {
  const packets = (count: number, each: number) =>
    Array.from({ length: count }, (_, i) => ({ timestamp: i * each }));
  // Opus, 20 ms: from the packet in which the half second begins.
  const opus = runUp(packets(200, 0.02), 4);
  expect(opus[0]?.timestamp).toBeCloseTo(3.5, 5);
  expect(opus).toHaveLength(25);
  // Long packets: six of them are more than half a second.
  expect(runUp(packets(40, 0.1), 4)).toHaveLength(6);
  // A sound shorter than that is taken whole.
  expect(runUp(packets(3, 0.02), 0.06)).toHaveLength(3);
});

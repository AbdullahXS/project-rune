import { expect, it } from "vitest";
import { keptFrames } from "../src/media/stretches.ts";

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

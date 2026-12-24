import { expect, test } from "vitest";
import { histogram } from "../src/index.ts";

test("the histogram counts each channel and leaves clear pixels out", () => {
  const h = histogram(
    new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 10, 255, 9, 9, 9, 0, 128, 128, 128, 1]),
  );
  expect(h.count).toBe(3);
  expect([h.red[255], h.red[128], h.red[9]]).toEqual([2, 1, 0]);
  expect([h.green[0], h.blue[10], h.blue[0]]).toEqual([2, 1, 1]);
  // 0.2126 of 255 is 54.2, with a little blue 54.9.
  expect([h.luma[54], h.luma[55], h.luma[128]]).toEqual([1, 1, 1]);
});

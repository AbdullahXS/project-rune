import { expect, test } from "vitest";
import { seesThrough } from "../src/footage/proxy.ts";

const picture = (alpha: number) => new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, alpha]);

test("a picture counts as transparent by its pixels, not by its rounding", () => {
  expect(seesThrough(picture(255))).toBe(false);
  expect(seesThrough(picture(252))).toBe(false);
  expect(seesThrough(picture(128))).toBe(true);
  expect(seesThrough(picture(0))).toBe(true);
  // Dark or missing colours alone say nothing.
  expect(seesThrough(new Uint8ClampedArray([0, 0, 0, 255]))).toBe(false);
});

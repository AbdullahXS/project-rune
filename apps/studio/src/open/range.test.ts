import { expect, it } from "vitest";
import { readRange, writeRange } from "./range.ts";

it("reads and writes page numbers", () => {
  expect(readRange("1-3, 7", 9)).toEqual([1, 2, 3, 7]);
  expect(readRange("5 – 6,5", 9)).toEqual([5, 6]);
  expect(readRange("", 9)).toEqual([]);
  for (const wrong of ["0", "10", "3-1", "a", "1-99999", "1--2"]) {
    expect(readRange(wrong, 9), wrong).toBeNull();
  }
  expect(writeRange([1, 2, 3, 7, 9, 10])).toBe("1-3, 7, 9-10");
  expect(writeRange([])).toBe("");
});

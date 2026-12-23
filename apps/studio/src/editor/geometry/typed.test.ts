import { describe, expect, it } from "vitest";
import { typedNumber, typedPair } from "./typed.ts";

describe("numbers typed while dragging", () => {
  it("reads values, sums and shares", () => {
    expect(typedNumber("240", 100)).toBe(240);
    expect(typedNumber("+20", 100)).toBe(120);
    expect(typedNumber("-20", 100)).toBe(-20);
    expect(typedNumber("50%", 300)).toBe(150);
    expect(typedNumber("*1,5", 100)).toBe(150);
    expect(typedNumber("/4", 100)).toBe(25);
  });
  it("ignores what is not finished yet", () => {
    for (const text of ["", "+", "/0", "4-", "x"]) expect(typedNumber(text, 10)).toBeNull();
  });
  it("splits a pair", () => {
    expect(typedPair("240x120", [1, 1])).toEqual([240, 120]);
    expect(typedPair("240", [1, 1])).toEqual([240, null]);
    expect(typedPair("x120", [1, 1])).toEqual([null, 120]);
  });
});

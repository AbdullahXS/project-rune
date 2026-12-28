import { describe, expect, it } from "vitest";
import { COUNT, closest, type Widths, widthOf, wrap } from "./lines.ts";

const even = (width: number): Widths => Array.from({ length: COUNT }, () => width);
const block = { text: "one two three four five six", width: 120, size: 20, spacing: 0 };

describe("lines", () => {
  it("adds up widths with letter spacing, and breaks at spaces and hard breaks", () => {
    expect(widthOf("abcd", even(500), 20, 1)).toBe(44);
    expect(wrap(block, even(500))).toEqual(["one two", "three four", "five six"]);
    expect(wrap({ ...block, text: "a\nb unbreakableword" }, even(500))).toEqual([
      "a",
      "b",
      "unbreakableword",
    ]);
  });

  it("orders substitutes by how few lines they move, then by width", () => {
    const list = closest([block], even(500), [
      { name: "wide", widths: even(640) },
      { name: "narrow", widths: even(350) },
      { name: "near", widths: even(505) },
      { name: "same", widths: even(500) },
    ]);
    expect(list.slice(0, 2).map((c) => c.name)).toEqual(["same", "near"]);
    expect(list[0]).toMatchObject({ moved: 0, stretch: 0 });
    expect(list[1]!.moved).toBe(0);
    expect(list[1]!.stretch).toBeCloseTo(0.01);
    expect(list[2]!.moved).toBeGreaterThan(0);
    expect(list[3]!.moved).toBeGreaterThanOrEqual(list[2]!.moved);
  });
});

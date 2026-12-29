import { describe, expect, it } from "vitest";
import { columnsFor, linesOf, moveBy, visible } from "./window-math.ts";

const sizes = { tile: 100, ratio: 0.75, foot: 40, gap: 10, line: 30, heading: 28 };
const many = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("window grid", () => {
  const groups = [
    { id: "a", label: "A", items: many(5) },
    { id: "none", label: "None", items: [] },
    { id: "b", label: "B", items: many(2), lines: true },
  ];
  const { lines, height, count } = linesOf(groups, columnsFor(320, sizes), 320, sizes);

  it("lays out tiles and lines", () => {
    expect(lines.map((l) => [l.group, l.top, l.height, l.items?.length ?? 0])).toEqual([
      ["a", 0, 28, 0],
      ["a", 28, 125, 3],
      ["a", 153, 125, 2],
      ["b", 278, 28, 0],
      ["b", 306, 30, 1],
      ["b", 336, 30, 1],
    ]);
    expect([height, count]).toEqual([366, 7]);
  });

  it("draws only what is seen", () => {
    expect(visible(lines, [160, 300]).map((l) => l.top)).toEqual([153, 278]);
    const long = linesOf([{ id: "x", items: many(6000) }], 6, 900, sizes);
    expect(long.lines.length).toBe(1000);
    expect(visible(long.lines, [50_000, 51_000]).length).toBeLessThan(9);
    expect(visible(lines, [-500, -100])).toEqual([]);
  });

  it("follows the arrow keys across groups", () => {
    expect(["ArrowRight", "ArrowDown", "End", "Home", "x"].map((k) => moveBy(lines, 1, k))).toEqual(
      [2, 4, 6, 0, null],
    );
    expect(moveBy(lines, 2, "ArrowDown")).toBe(4);
    expect(moveBy(lines, 4, "ArrowDown")).toBe(5);
    expect(moveBy(lines, 6, "ArrowDown")).toBe(6);
    expect(moveBy(lines, 5, "ArrowUp")).toBe(3);
  });
});

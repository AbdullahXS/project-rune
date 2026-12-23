import { describe, expect, it } from "vitest";
import { distances, gridFor } from "./measure.ts";

describe("distances", () => {
  const a = { x: 100, y: 100, w: 50, h: 50 };

  it("gives the gap between boxes that are apart", () => {
    expect(distances(a, { x: 200, y: 100, w: 20, h: 50 })).toEqual([
      { axis: "x", x: 150, y: 125, length: 50 },
    ]);
  });

  it("gives all four insets inside a container", () => {
    const lengths = distances(a, { x: 0, y: 0, w: 400, h: 300 }).map((d) => d.length);
    expect(lengths).toEqual([100, 250, 100, 150]);
  });

  it("chooses fewer columns for narrow frames", () => {
    expect([390, 800, 1440].map((w) => gridFor(w).columns)).toEqual([4, 8, 12]);
  });
});

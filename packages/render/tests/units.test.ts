import { visualIndices } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { pathSubpath } from "../src/geometry.ts";
import { linePieces, pathFrame, pathTable, separable, tokens } from "../src/units.ts";
import { wiggled } from "../src/wiggle.ts";

describe("splitting text", () => {
  it("counts words without their spaces and splits Chinese into words", () => {
    expect(tokens("two  words").map((t) => [t.text, t.space])).toEqual([
      ["two", false],
      ["  ", true],
      ["words", false],
    ]);
    expect(tokens("我们喜欢动画").filter((t) => !t.space).length).toBeGreaterThan(1);
  });

  it("keeps joined scripts whole, but not accents or emoji", () => {
    expect(separable("cafe\u0301")).toBe(true);
    expect(separable("👩‍👩‍👧")).toBe(true);
    expect(separable("1️⃣")).toBe(true);
    for (const word of ["مرحبا", "नमस्ते", "สวัสดี"]) expect(separable(word), word).toBe(false);
  });

  it("orders right-to-left words from the right", () => {
    const order = (line: string, base: "ltr" | "rtl") =>
      visualIndices(linePieces(line, base).map((p) => p.level));
    expect(order("مرحبا بالعالم", "rtl")).toEqual([2, 1, 0]);
    expect(order("hi مرحبا بالعالم yes", "ltr")).toEqual([0, 1, 4, 3, 2, 5, 6]);
  });
});

describe("paths", () => {
  const square = pathSubpath({
    closed: true,
    points: [{ p: [0, 0] }, { p: [100, 0] }, { p: [100, 100] }, { p: [0, 100] }],
  });

  it("gives point and direction along a path, wrapping when closed", () => {
    const table = pathTable(square);
    if (!table) throw new Error("no table");
    expect(table.length).toBeCloseTo(400, 3);
    const at = (s: number) => pathFrame(table, s);
    expect(at(50).point[0]).toBeCloseTo(50, 3);
    expect(at(150).angle).toBeCloseTo(Math.PI / 2, 6);
    expect(at(450).point[0]).toBeCloseTo(at(50).point[0], 6);
    expect(at(-50).point[1]).toBeCloseTo(50, 3);
  });

  it("bends a closed outline without opening it, and smoothly in between bend counts", () => {
    const bend = (detail: number, evolution = 0.4) =>
      wiggled(square, { size: 10, detail, evolution, seed: 3 }).segments;
    const all = bend(6.5);
    all.forEach((segment, i) => {
      const next = all[(i + 1) % all.length] as (typeof all)[number];
      expect(segment[3][0]).toBeCloseTo(next[0][0], 6);
      expect(segment[3][1]).toBeCloseTo(next[0][1], 6);
    });
    expect(bend(6.5)).toEqual(all);
    for (const segment of all) {
      for (const [x, y] of segment) expect(Number.isFinite(x + y)).toBe(true);
    }
    expect(bend(6.5, 0.9)).not.toEqual(all);
  });
});

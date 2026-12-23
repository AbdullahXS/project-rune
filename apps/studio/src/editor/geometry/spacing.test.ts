import { describe, expect, it } from "vitest";
import { rowOf, snapSpacing, spaced } from "./spacing.ts";

const box = (x: number, y = 0, w = 100, h = 100) => ({ x, y, w, h });

describe("equal spacing", () => {
  it("snaps between two neighbours and carries on a row", () => {
    const between = snapSpacing(box(147), [box(0), box(300)], "x", 6);
    expect(between?.delta).toBe(3);
    expect(between?.hints.map((h) => h.length)).toEqual([50, 50]);
    const next = snapSpacing(box(264), [box(0), box(130)], "x", 6);
    expect(next?.delta).toBe(-4);
    expect(next?.hints.map((h) => h.length)).toEqual([30, 30]);
  });
  it("leaves out boxes that are not beside it, and far ones", () => {
    expect(snapSpacing(box(147), [box(0, 500), box(300, 500)], "x", 6)).toBeNull();
    expect(snapSpacing(box(120), [box(0), box(300)], "x", 6)).toBeNull();
  });
  it("finds a row in any order and gives it one gap", () => {
    const rects = [box(300), box(0), box(120)];
    const row = rowOf(rects)!;
    expect(row.order).toEqual([1, 2, 0]);
    expect(row.gap).toBeNull();
    expect(spaced(rects, row, 10)).toEqual([220, 0, 110]);
    expect(rowOf([box(0), box(50)])).toBeNull();
  });
});

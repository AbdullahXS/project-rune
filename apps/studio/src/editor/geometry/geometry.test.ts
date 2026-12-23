import { describe, expect, it } from "vitest";
import { align, distribute } from "./align.ts";
import { insertionAt } from "./flow.ts";
import { intersects, rectFromPoints, union } from "./rect.ts";
import { resizeRect, rotation } from "./resize.ts";
import { snapRect, snapTargets } from "./snap.ts";
import { fitZoom, zoomScroll, zoomStep } from "./zoom.ts";

const r = (x: number, y: number, w = 10, h = 10) => ({ x, y, w, h });

describe("geometry", () => {
  it("builds, joins and intersects rects", () => {
    expect(rectFromPoints({ x: 10, y: 4 }, { x: 2, y: 8 })).toEqual(r(2, 4, 8, 4));
    expect(union([r(0, 0), r(20, 5)])).toEqual(r(0, 0, 30, 15));
    expect(intersects(r(0, 0), r(9, 9))).toBe(true);
    expect(intersects(r(0, 0), r(10, 0))).toBe(false);
  });

  it("snaps to siblings, page centre and guides", () => {
    const page = r(0, 0, 400, 400);
    const targets = snapTargets([r(100, 100, 50, 50)], page, { x: [333], y: [] });
    expect(snapRect(r(104, 300), targets)).toMatchObject({ dx: -4, dy: 0, lines: { x: [100] } });
    expect(snapRect(r(193, 197), targets)).toMatchObject({ dx: 2, dy: -2 });
    expect(snapRect(r(330, 20), targets).dx).toBe(-2);
    expect(snapRect(r(60, 60), targets)).toMatchObject({ dx: 0, dy: 0 });
  });

  it("resizes from any handle, keeping ratio or centre", () => {
    expect(resizeRect(r(10, 10, 100, 50), "se", 10, 10)).toEqual(r(10, 10, 110, 60));
    expect(resizeRect(r(10, 10, 100, 50), "nw", 10, 10)).toEqual(r(20, 20, 90, 40));
    expect(resizeRect(r(0, 0, 100, 50), "e", 100, 0, { keepRatio: true })).toEqual(
      r(0, 0, 200, 100),
    );
    expect(resizeRect(r(0, 0, 100, 50), "e", 10, 0, { fromCentre: true })).toEqual(
      r(-10, 0, 120, 50),
    );
    expect(resizeRect(r(0, 0, 10, 10), "e", -100, 0).w).toBe(1);
  });

  it("rotates around a centre with stepping", () => {
    const c = { x: 0, y: 0 };
    expect(rotation(c, { x: 10, y: 0 }, { x: 0, y: 10 })).toBe(90);
    expect(rotation(c, { x: 10, y: 0 }, { x: 10, y: 3 }, 0, 15)).toBe(15);
    expect(rotation(c, { x: 10, y: 0 }, { x: -10, y: 0.0001 }, 90)).toBe(-90);
  });

  it("aligns to the selection or the container, and distributes", () => {
    const box = r(0, 0, 100, 100);
    expect(align([r(5, 5), r(40, 9)], "left", box).map((d) => d.dx)).toEqual([0, -35]);
    expect(align([r(5, 5)], "centre", box)[0]).toEqual({ dx: 40, dy: 0 });
    expect(distribute([r(0, 0), r(15, 0), r(80, 0)], "x").map((d) => d.dx)).toEqual([0, 25, 0]);
  });

  it("finds the insertion point in rows and columns", () => {
    const col = [r(0, 0, 100, 10), r(0, 20, 100, 10)];
    expect(insertionAt({ x: 5, y: 3 }, col, r(0, 0, 100, 40), false).index).toBe(0);
    expect(insertionAt({ x: 5, y: 17 }, col, r(0, 0, 100, 40), false).index).toBe(1);
    expect(insertionAt({ x: 5, y: 39 }, col, r(0, 0, 100, 40), false).index).toBe(2);
    expect(insertionAt({ x: 24, y: 5 }, [r(0, 0), r(20, 0)], r(0, 0, 50, 10), true).index).toBe(1);
  });

  it("steps, fits and anchors zoom", () => {
    expect(zoomStep(1, 1)).toBe(1.25);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(fitZoom({ w: 1048, h: 648 }, { w: 2000, h: 2000 })).toBe(0.3);
    expect(zoomScroll(100, 50, 1, 2)).toBe(250);
  });
});

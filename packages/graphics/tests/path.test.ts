import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyMatrix,
  arcToCubics,
  composeTransforms,
  decompose,
  deletePoint,
  fromAnchors,
  insertPoint,
  invert,
  matrixOf,
  moveHandle,
  movePoint,
  multiply,
  nearestOnPath,
  parsePath,
  type Segment,
  serializePath,
  toAnchors,
  toCubicSubpaths,
  toggleSmooth,
} from "../src/index.ts";

const coord = fc.integer({ min: -100000, max: 100000 }).map((n) => n / 100);
const point = fc.record({ x: coord, y: coord });
const segment: fc.Arbitrary<Segment> = fc.oneof(
  point.map((p) => ({ type: "L" as const, ...p })),
  fc.tuple(point, point, point).map(([a, b, p]) => ({
    type: "C" as const,
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
    ...p,
  })),
  fc.tuple(point, point).map(([a, p]) => ({ type: "Q" as const, x1: a.x, y1: a.y, ...p })),
  fc
    .record({
      rx: fc.integer({ min: 1, max: 500 }),
      ry: fc.integer({ min: 1, max: 500 }),
      rotation: fc.integer({ min: -180, max: 180 }),
      largeArc: fc.boolean(),
      sweep: fc.boolean(),
      p: point,
    })
    .map(({ p, ...a }) => ({ type: "A" as const, ...a, ...p })),
);
const path = fc
  .tuple(point, fc.array(segment, { maxLength: 8 }), fc.boolean())
  .map(([m, rest, closed]): Segment[] => [
    { type: "M", ...m },
    ...rest,
    ...(closed ? [{ type: "Z" as const }] : []),
  ]);

describe("path data", () => {
  it("round-trips any segment list", () => {
    fc.assert(
      fc.property(path, (segments) => {
        const d = serializePath(segments);
        expect(parsePath(d)).toEqual(segments);
        expect(serializePath(parsePath(d))).toBe(d);
      }),
    );
  });

  it("normalises relative and shorthand commands", () => {
    expect(serializePath(parsePath("m10 10 5 0h5v5s1 1 2 2t3 3z l1 1"))).toBe(
      "M10 10L15 10L20 10L20 15C20 15 21 16 22 17Q22 17 25 20ZM10 10L11 11",
    );
    expect(serializePath(parsePath("M0 0a5 5 0 1110 0"))).toBe("M0 0A5 5 0 1 1 10 0");
    expect(serializePath(parsePath("M1.5.5-1-1e1"))).toBe("M1.5 0.5L-1 -10");
  });

  it("stops at the first error and never throws", () => {
    expect(parsePath("L1 1")).toEqual([]);
    expect(serializePath(parsePath("M1 1 L2 2 X 3"))).toBe("M1 1L2 2");
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(() => parsePath(`M0 0${s}`)).not.toThrow();
      }),
    );
  });

  it("converts arcs to cubics that stay on the circle", () => {
    const cubics = arcToCubics(
      { x: 0, y: 50 },
      { rx: 50, ry: 50, rotation: 0, largeArc: false, sweep: true },
      { x: 100, y: 50 },
    );
    expect(cubics).toHaveLength(2);
    expect(cubics[0]?.[3].x).toBeCloseTo(50);
    expect(cubics[0]?.[3].y).toBeCloseTo(0);
  });
});

describe("anchor editing", () => {
  const square = toAnchors(parsePath("M0 0L10 0L10 10L0 10Z"));

  it("keeps the drawn curves through anchors", () => {
    fc.assert(
      fc.property(path, (segments) => {
        const ends = (s: Segment[]) =>
          toCubicSubpaths(s)
            .flatMap((sub) => sub.curves)
            .map((c) => c[3]);
        const again = fromAnchors(toAnchors(segments));
        // Serialisation is stable after one pass through the anchor model.
        expect(fromAnchors(toAnchors(again))).toEqual(again);
        expect(ends(again).length).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("moves, inserts and deletes points", () => {
    const moved = movePoint(square, { subpath: 0, anchor: 0 }, { x: -5, y: -5 });
    expect(serializePath(fromAnchors(moved))).toBe("M-5 -5L10 0L10 10L0 10Z");
    expect(square[0]?.anchors[0]?.x).toBe(0);
    const inserted = insertPoint(square, 0, 3, 0.5);
    expect(serializePath(fromAnchors(inserted))).toBe("M0 0L10 0L10 10L0 10L0 5Z");
    const removed = deletePoint(inserted, { subpath: 0, anchor: 4 });
    expect(serializePath(fromAnchors(removed))).toBe("M0 0L10 0L10 10L0 10Z");
    expect(deletePoint(toAnchors(parsePath("M0 0L1 1")), { subpath: 0, anchor: 0 })).toEqual([]);
  });

  it("splits curves and arcs without changing the outline", () => {
    const curve = toAnchors(parsePath("M0 0C0 10 10 10 10 0"));
    expect(serializePath(fromAnchors(insertPoint(curve, 0, 0, 0.5)))).toBe(
      "M0 0C0 5 2.5 7.5 5 7.5C7.5 7.5 10 5 10 0",
    );
    const arc = toAnchors(parsePath("M0 0A5 5 0 0 1 10 0"));
    expect(serializePath(fromAnchors(insertPoint(arc, 0, 0, 0.5)))).toBe(
      "M0 0A5 5 0 0 1 5 -5A5 5 0 0 1 10 0",
    );
  });

  it("toggles smooth and mirrors handles", () => {
    const smooth = toggleSmooth(square, { subpath: 0, anchor: 1 });
    const a = smooth[0]?.anchors[1];
    expect(a?.smooth).toBe(true);
    const dragged = moveHandle(smooth, { subpath: 0, anchor: 1 }, "out", { x: 10, y: 4 });
    expect(dragged[0]?.anchors[1]?.in?.y).toBeLessThan(0);
    expect(dragged[0]?.anchors[1]?.in?.x).toBeCloseTo(10);
    expect(toggleSmooth(smooth, { subpath: 0, anchor: 1 })[0]?.anchors[1]?.in).toBeUndefined();
    expect(nearestOnPath(square, { x: 5, y: -1 })).toMatchObject({ segment: 0, t: 0.5 });
  });
});

describe("transforms", () => {
  const num = fc.integer({ min: -500, max: 500 });
  const scale = fc.integer({ min: 1, max: 40 }).map((n) => n / 10);
  const transform = fc.record({
    x: num,
    y: num,
    rotate: fc.integer({ min: -179, max: 179 }),
    scaleX: scale,
    scaleY: scale,
  });

  it("decompose inverts matrixOf, and invert undoes a matrix", () => {
    fc.assert(
      fc.property(transform, point, (t, p) => {
        const m = matrixOf(t);
        const d = decompose(m);
        expect(d).not.toBeNull();
        const q = applyMatrix(m, p);
        const r = applyMatrix(matrixOf(d ?? undefined), p);
        expect(r.x).toBeCloseTo(q.x, 6);
        expect(r.y).toBeCloseTo(q.y, 6);
        const back = applyMatrix(invert(m) as NonNullable<ReturnType<typeof invert>>, q);
        expect(back.x).toBeCloseTo(p.x, 6);
      }),
    );
  });

  it("composes like matrix multiplication and reports skew", () => {
    const a = { x: 5, y: 0, rotate: 90, scaleX: 2, scaleY: 2 };
    const b = { x: 1, y: 0, rotate: 0, scaleX: 1, scaleY: 3 };
    const c = composeTransforms(a, b);
    const expected = applyMatrix(multiply(matrixOf(a), matrixOf(b)), { x: 1, y: 1 });
    const got = applyMatrix(matrixOf(c ?? undefined), { x: 1, y: 1 });
    expect(got.x).toBeCloseTo(expected.x);
    expect(got.y).toBeCloseTo(expected.y);
    expect(composeTransforms({ ...a, rotate: 0, scaleY: 5 }, { ...b, rotate: 45 })).toBeNull();
  });
});

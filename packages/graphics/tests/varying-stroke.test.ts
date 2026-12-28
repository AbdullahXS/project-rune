import type { StrokeProfile, VectorAsset, VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import { outlineStroke } from "../src/boolean.ts";
import {
  bakeNode,
  cutProfile,
  drawnAt,
  flattenPath,
  frameAt,
  parsePath,
  placeOn,
  reachAlong,
  reverseProfile,
  strokePath,
  varyingOutline,
  vectorToSvg,
} from "../src/index.ts";

type Leaf = Exclude<VectorNode, { type: "group" }>;
const LENS: StrokeProfile = [
  { at: 0, left: 0, right: 0 },
  { at: 0.5, left: 1, right: 1 },
  { at: 1, left: 0, right: 0 },
];
const line = (more: object = {}): Leaf =>
  ({
    id: "v_line0001",
    type: "line",
    x1: 0,
    y1: 0,
    x2: 100,
    y2: 0,
    stroke: "#000000",
    strokeWidth: 20,
    strokeProfile: LENS,
    ...more,
  }) as Leaf;

/** Non-zero winding, as every output fills it. */
function covers(d: string, x: number, y: number) {
  let winding = 0;
  for (const { points } of flattenPath(parsePath(d), 24)) {
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]!;
      if (a.y > y === b.y > y) return;
      if (x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) winding += b.y > a.y ? 1 : -1;
    });
  }
  return winding !== 0;
}
/** How far the drawn area reaches from the line at `x`, upwards and downwards. */
const reach = (d: string, x: number) => {
  const go = (dir: number) => {
    let y = 0.01;
    while (y < 60 && covers(d, x, y * dir)) y += 0.05;
    return y;
  };
  return [go(-1), go(1)] as const;
};

describe("widths along a line", () => {
  it("passes through its points without overshooting", () => {
    const at = reachAlong(
      [
        { at: 0, left: 1, right: 1 },
        { at: 0.4, left: 1, right: 3 },
        { at: 0.6, left: 0, right: 3 },
        { at: 1, left: 0.5, right: 0 },
      ],
      "left",
    );
    expect([0, 0.4, 0.6, 1].map((t) => at(t).w)).toEqual([1, 1, 0, 0.5]);
    for (let t = 0; t <= 1; t += 0.01) {
      expect(at(t).w).toBeGreaterThanOrEqual(0);
      expect(at(t).w).toBeLessThanOrEqual(1.0001);
    }
  });

  it("reverses and cuts so that the widths stay where they were", () => {
    const one: StrokeProfile = [
      { at: 0, left: 1, right: 0 },
      { at: 0.25, left: 2, right: 1 },
      { at: 1, left: 0, right: 0 },
    ];
    expect(reverseProfile(one)[1]).toEqual({ at: 0.75, left: 1, right: 2 });
    const [a, b] = [cutProfile(one, 0, 0.5), cutProfile(one, 0.5, 1)];
    expect(a[1]).toEqual({ at: 0.5, left: 2, right: 1 });
    expect(a.at(-1)!.left).toBeCloseTo(b[0]!.left, 6);
  });
});

describe("lines of varying width", () => {
  it("are as wide as their points say, on each side", () => {
    const d = strokePath(line())!;
    expect(reach(d, 50)[0]).toBeCloseTo(10, 0);
    expect(reach(d, 25)[1]).toBeCloseTo(7.5, 0);
    expect(covers(d, 1, 3)).toBe(false);
    const sided = strokePath(
      line({
        strokeProfile: [
          { at: 0, left: 1, right: 0 },
          { at: 1, left: 1, right: 0 },
        ],
        strokeLinecap: "butt",
      }),
    )!;
    // Left of a line to the right is up.
    expect(covers(sided, 50, -8)).toBe(true);
    expect(covers(sided, 50, 1)).toBe(false);
  });

  it("follow a curve: nothing strays from the true width", () => {
    const segments = parsePath("M0 0C40 -60 60 60 100 0");
    const d = strokePath(line({ type: "path", d: "M0 0C40 -60 60 60 100 0", x1: undefined }))!;
    const width = reachAlong(LENS, "left");
    for (const at of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const f = frameAt(segments, at)!;
      const w = width(at).w * 10;
      for (const side of [1, -1]) {
        const p = (k: number) =>
          [f.point.x + f.normal.x * w * k * side, f.point.y + f.normal.y * w * k * side] as const;
        expect(covers(d, ...p(0.93)), `inside at ${at}`).toBe(true);
        expect(covers(d, ...p(1.07)), `outside at ${at}`).toBe(false);
      }
    }
  });

  it("keep caps, joins and dashes", () => {
    const wide: StrokeProfile = [
      { at: 0, left: 1, right: 1 },
      { at: 1, left: 0.5, right: 0.5 },
    ];
    const capped = (cap: string) => strokePath(line({ strokeProfile: wide, strokeLinecap: cap }))!;
    expect(["butt", "round", "square"].map((c) => covers(capped(c), -8, 1))).toEqual([
      false,
      true,
      true,
    ]);
    expect(["butt", "round", "square"].map((c) => covers(capped(c), -8, 9))).toEqual([
      false,
      false,
      true,
    ]);
    const corner = (join: string) =>
      strokePath(
        line({
          type: "path",
          d: "M0 0L50 0L50 50",
          strokeProfile: [{ at: 0, left: 1, right: 1 }],
          strokeLinejoin: join,
        }),
      )!;
    expect(["miter", "round", "bevel"].map((j) => covers(corner(j), 59, -9))).toEqual([
      true,
      false,
      false,
    ]);
    expect(["miter", "round", "bevel"].map((j) => covers(corner(j), 56, -6))).toEqual([
      true,
      true,
      false,
    ]);
    const dashed = strokePath(line({ strokeDash: [20, 20], strokeLinecap: "butt" }))!;
    expect([10, 30, 50, 70, 90].map((x) => covers(dashed, x, 1))).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
    expect(covers(dashed, 50, 9)).toBe(true);
    expect(covers(dashed, 10, 9)).toBe(false);
    const dots = strokePath(line({ strokeDash: [0, 25], strokeLinecap: "round" }))!;
    expect(reach(dots, 50)[1]).toBeCloseTo(10, 0);
    expect(covers(dots, 37, 1)).toBe(false);
  });

  it("closed outlines are a ring", () => {
    const d = strokePath(
      line({ type: "ellipse", cx: 50, cy: 50, rx: 40, ry: 40, strokeWidth: 10 }),
    )!;
    expect(covers(d, 50, 50)).toBe(false);
    // Starts on the left, thickest on the right.
    expect(covers(d, 94, 50.5)).toBe(true);
    expect(covers(d, 7, 50.5)).toBe(false);
  });

  it("find the nearest place and its side", () => {
    const p = placeOn(parsePath("M0 0L100 0M0 50L100 50"), { x: 30, y: 44 })!;
    expect(p).toMatchObject({ subpath: 1 });
    expect(p.at).toBeCloseTo(0.3, 6);
    expect(p.beside).toBeCloseTo(6, 6);
  });

  it("export as a filled outline, stretch with their box and can be turned into a shape", () => {
    const asset: VectorAsset = {
      id: "a_1",
      kind: "vector",
      name: "Line",
      viewBox: [0, 0, 100, 40],
      nodes: { v_line0001: line({ y1: 20, y2: 20 }) },
      rootIds: ["v_line0001"],
      origin: "drawn",
    };
    const svg = vectorToSvg(asset);
    expect(svg).toMatch(/stroke="none"[^>]*><\/line><path [^>]*fill="#000000"/);
    const wide = drawnAt(asset, 200, 40).nodes.v_line0001 as Leaf;
    expect(
      reach(
        strokePath(wide)!.replaceAll(/ (-?[\d.]+)/g, (_, y) => ` ${Number(y) - 20}`),
        100,
      )[0],
    ).toBeCloseTo(10, 0);
    const shape = outlineStroke(line())!;
    expect(covers(shape, 50, 9)).toBe(true);
  });

  it("swap sides when the shape is mirrored", () => {
    const one: StrokeProfile = [{ at: 0, left: 1, right: 0 }];
    const node = line({ type: "path", d: "M0 0L100 0", strokeProfile: one });
    const turned = bakeNode(node, [1, 0, 0, -1, 0, 0]);
    expect(turned.strokeProfile).toEqual([{ at: 0, left: 0, right: 1 }]);
  });

  it("stays bounded for absurd dashes", () => {
    const huge = varyingOutline(parsePath("M0 0L1000000 0"), {
      width: 1,
      dash: [0.001, 0.001],
      profile: LENS,
    });
    expect(huge.length).toBeLessThan(80000);
  });
});

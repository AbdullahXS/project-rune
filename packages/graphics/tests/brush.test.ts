import type { Brush, VectorAsset, VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  brushParts,
  flatPieces,
  flattenPath,
  listPaints,
  motifFrom,
  parsePath,
  replacePaint,
  vectorToSvg,
} from "../src/index.ts";

const line = (brush: Brush, more: object = {}): VectorNode =>
  ({
    id: "v_line0001",
    type: "path",
    d: "M0 0L100 0",
    stroke: "#112233",
    strokeWidth: 10,
    fill: "none",
    brush,
    ...more,
  }) as VectorNode;
const asset = (nodes: VectorNode[], rootIds = nodes.map((n) => n.id)): VectorAsset => ({
  id: "a_brush0001",
  kind: "vector",
  name: "Brush",
  viewBox: [0, 0, 100, 100],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootIds,
  origin: "drawn",
});
/** A flag: 20 × 10, red on its left half, blue on the upper right. */
const flag = motifFrom(
  asset([
    { id: "v_a", type: "rect", x: 5, y: 5, width: 10, height: 10, fill: "#ff0000" },
    { id: "v_b", type: "rect", x: 15, y: 5, width: 10, height: 5, fill: "#0000ff" },
  ]),
)!;
const dot = motifFrom(
  asset([{ id: "v_a", type: "ellipse", cx: 5, cy: 5, rx: 5, ry: 5, fill: "#ff0000" }]),
)!;
const extent = (d: string) => {
  const all = flattenPath(parsePath(d), 24).flatMap((l) => l.points);
  const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(
    (n) => Math.round(n * 10) / 10 + 0,
  );
};
const loops = (d: string) => flattenPath(parsePath(d), 24).length;
const scatter: Brush = {
  kind: "scatter",
  motif: dot,
  spacing: 1,
  turn: 0,
  follow: true,
  varySize: 0,
  varySpacing: 0,
  varyTurn: 0,
  spread: 0,
  seed: 1,
};

describe("brushes", () => {
  it("a flat pen is thin one way and wide the other", () => {
    const pen: Brush = { kind: "pen", angle: 0, flat: 0.1 };
    // Held level: a level line is as thin as the pen, an upright one as wide.
    expect(extent(brushParts(line(pen))![0]!.d)).toEqual([-5, -0.5, 105, 0.5]);
    const up = brushParts(line(pen, { d: "M0 0L0 100" }))![0]!;
    expect(extent(up.d)).toEqual([-5, -0.5, 5, 100.5]);
    const turned = brushParts(line({ ...pen, angle: 90 }))![0]!;
    expect(extent(turned.d)).toEqual([-0.5, -5, 100.5, 5]);
    const round = brushParts(
      line(pen, { type: "ellipse", d: undefined, cx: 50, cy: 50, rx: 40, ry: 40 }),
    )![0]!;
    expect(extent(round.d)).toEqual([5, 9.5, 95, 90.5]);
  });

  it("art runs once along the whole line and turns with it", () => {
    const art: Brush = { kind: "art", motif: flag };
    const [red, blue] = brushParts(line(art))!;
    expect(red).toMatchObject({ fill: "#ff0000" });
    expect(extent(red!.d)).toEqual([0, -5, 50, 5]);
    expect(extent(blue!.d)).toEqual([50, -5, 100, 0]);
    const down = brushParts(line(art, { d: "M0 0L0 100" }))!;
    expect(extent(down[1]!.d)).toEqual([0, 50, 5, 100]);
    const flipped = brushParts(line({ ...art, flipX: true, flipY: true }))!;
    expect(extent(flipped[1]!.d)).toEqual([0, 0, 50, 5]);
    // A corner in the middle: the outside is bridged, nothing flies off.
    const corner = brushParts(line({ kind: "art", motif: dot }, { d: "M0 0L50 0L50 50" }))!;
    const [x, y, right, bottom] = extent(corner[0]!.d) as [number, number, number, number];
    expect(x).toBeGreaterThanOrEqual(-0.1);
    expect(y).toBeGreaterThan(-6);
    expect(right).toBeLessThan(56);
    expect(bottom).toBeLessThan(50.1);
  });

  it("a pattern fits whole copies and follows a circle", () => {
    const pattern: Brush = { kind: "pattern", motif: dot, gap: 0 };
    const [part] = brushParts(line(pattern, { d: "M0 0L104 0" }))!;
    expect(loops(part!.d)).toBe(10);
    expect(extent(part!.d)).toEqual([0, -5, 104, 5]);
    const ring = brushParts(
      line(pattern, { type: "ellipse", d: undefined, cx: 0, cy: 0, rx: 50, ry: 50 }),
    )!;
    expect(loops(ring[0]!.d)).toBe(31);
    expect(extent(ring[0]!.d).every((v) => Math.abs(v) > 54 && Math.abs(v) < 55.6)).toBe(true);
  });

  it("scatters copies, the same way every time", () => {
    const [even] = brushParts(line(scatter))!;
    expect(loops(even!.d)).toBe(11);
    expect(extent(even!.d)).toEqual([-5, -5, 105, 5]);
    const wild: Brush = { ...scatter, varySize: 0.8, varySpacing: 1, varyTurn: 1, spread: 1 };
    const one = brushParts(line(wild))![0]!.d;
    expect(brushParts(line(wild))![0]!.d).toBe(one);
    expect(brushParts(line({ ...wild, seed: 2 }))![0]!.d).not.toBe(one);
    expect(extent(one)[1]).toBeLessThan(-6);
    // Two colours: every copy stays one thing, in order.
    const flags = brushParts(line({ ...scatter, motif: flag }))!;
    expect(flags).toHaveLength(22);
    expect(brushParts(line({ ...scatter, motif: flag, tint: true }))![0]!.fill).toBeUndefined();
  });

  it("follows the widths of the line", () => {
    const profile = [
      { at: 0, left: 0, right: 0 },
      { at: 1, left: 1, right: 1 },
    ];
    const [part] = brushParts(
      line({ kind: "pattern", motif: dot, gap: 0 }, { strokeProfile: profile }),
    )!;
    const sizes = flattenPath(parsePath(part!.d), 24).map(({ points }) => {
      const ys = points.map((p) => p.y);
      return Math.max(...ys) - Math.min(...ys);
    });
    expect(sizes[0]).toBeLessThan(1.1);
    expect(sizes.at(-1)).toBeGreaterThan(9);
  });

  it("stays bounded on an endless line", () => {
    const long = { d: "M0 0L1000000 0", strokeWidth: 1 };
    expect(brushParts(line({ ...scatter, motif: flag }, long))!.length).toBeLessThanOrEqual(2002);
    const many = brushParts(line({ kind: "pattern", motif: flag, gap: 0 }, long))!;
    expect(loops(many[0]!.d)).toBeLessThanOrEqual(1000);
  });

  it("is written to SVG, found by Recolour, and flat for motifs", () => {
    const a = asset([line({ kind: "art", motif: flag }, { opacity: 0.5 })]);
    const svg = vectorToSvg(a);
    expect(svg).toMatch(
      /<g opacity="0.5"><path [^>]*stroke="none"[^>]*><\/path><path [^>]*fill="#ff0000"/,
    );
    expect(listPaints(a).map((u) => u.paint)).toEqual(
      ["none", "#112233", "#ff0000", "#0000ff"].slice(1),
    );
    expect(vectorToSvg(replacePaint(a, "#ff0000", "#00ff00"))).toContain('fill="#00ff00"');
    expect(flatPieces(a).map((p) => [p.fill, p.opacity])).toEqual([
      ["#ff0000", 0.5],
      ["#0000ff", 0.5],
    ]);
  });

  it("takes strokes, dashes and groups into a motif", () => {
    const motif = motifFrom(
      asset(
        [
          {
            id: "v_l",
            type: "line",
            x1: 0,
            y1: 0,
            x2: 20,
            y2: 0,
            stroke: "#010203",
            strokeWidth: 4,
            strokeDash: [4, 6],
            strokeLinecap: "butt",
          },
          {
            id: "v_g",
            type: "group",
            children: ["v_l"],
            transform: { x: 10, y: 10, rotate: 90, scaleX: 1, scaleY: 1 },
          },
        ],
        ["v_g"],
      ),
    )!;
    expect(motif.width).toBeCloseTo(4, 3);
    expect(motif.height).toBeCloseTo(14, 1);
    expect(loops(motif.parts[0]!.d)).toBe(2);
    expect(motifFrom(asset([]))).toBeNull();
  });
});

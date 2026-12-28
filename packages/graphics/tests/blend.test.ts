import type { VectorAsset, VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  bounds,
  flatPieces,
  flattenPath,
  hitTest,
  isMixed,
  type Point,
  parsePath,
  settledPaint,
  shapeSegments,
  shownChildren,
  toCubicSubpaths,
  vectorToSvg,
} from "../src/index.ts";

type Group = Extract<VectorNode, { type: "group" }>;
const make = (shapes: object[], blend: object = { steps: 1 }, more: object = {}): VectorAsset => {
  const list = shapes.map((s, i) => ({ id: `v_key${i}0000`, ...s }) as VectorNode);
  const group = {
    id: "v_group000",
    type: "group",
    children: list.map((n) => n.id),
    blend,
    ...more,
  } as VectorNode;
  return {
    id: "a_blend0001",
    kind: "vector",
    name: "Blend",
    viewBox: [0, 0, 300, 100],
    nodes: Object.fromEntries([group, ...list].map((n) => [n.id, n])),
    rootIds: [group.id],
    origin: "generated",
  };
};
const shown = (a: VectorAsset) => shownChildren(a.nodes.v_group000 as Group, a);
const steps = (a: VectorAsset) =>
  shown(a).filter((n) => !a.nodes[n.id]) as Extract<VectorNode, { type: "path" }>[];
const points = (d: string) => flattenPath(parsePath(d), 32).flatMap((l) => l.points);
/** The farthest any point of one outline is from the other, both ways. */
function apart(a: string, b: string): number {
  const one = (from: Point[], to: Point[]) =>
    Math.max(
      ...from.map((p) =>
        Math.min(
          ...to.map((q, i) => {
            const r = to[(i + 1) % to.length] as Point;
            const [dx, dy] = [r.x - q.x, r.y - q.y];
            const l = dx * dx + dy * dy;
            const t = l ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / l)) : 0;
            return Math.hypot(p.x - q.x - dx * t, p.y - q.y - dy * t);
          }),
        ),
      ),
    );
  const [p, q] = [points(a), points(b)];
  return Math.max(one(p, q), one(q, p));
}
/** The common way: both outlines cut into equal shares of their length. */
function byShares(a: VectorNode, b: VectorNode, count = 64): string {
  const along = (n: VectorNode) => {
    const all = flattenPath(shapeSegments(n as never), 64).flatMap((l) => l.points);
    const loop = [...all, all[0] as Point];
    const sums = [0];
    for (let i = 1; i < loop.length; i++) {
      const [p, q] = [loop[i - 1] as Point, loop[i] as Point];
      sums.push((sums[i - 1] as number) + Math.hypot(q.x - p.x, q.y - p.y));
    }
    return Array.from({ length: count }, (_, k) => {
      const at = ((sums.at(-1) as number) * k) / count;
      const i = Math.max(
        1,
        sums.findIndex((s) => s >= at),
      );
      const [p, q] = [loop[i - 1] as Point, loop[i] as Point];
      const l = (sums[i] as number) - (sums[i - 1] as number);
      const t = l ? (at - (sums[i - 1] as number)) / l : 0;
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    });
  };
  const [p, q] = [along(a), along(b)];
  return `M${p.map((v, i) => `${(v.x + (q[i] as Point).x) / 2} ${(v.y + (q[i] as Point).y) / 2}`).join("L")}Z`;
}
const rounded = (x: number, w: number, h: number, r: number) => ({
  type: "rect",
  x: x - w / 2,
  y: 50 - h / 2,
  width: w,
  height: h,
  ...(r > 0 && { rx: r }),
  fill: "#000000",
});
const outline = (n: object) => {
  const all = toCubicSubpaths(shapeSegments(n as never));
  return all
    .map(
      ({ curves }) =>
        `M${curves[0]![0].x} ${curves[0]![0].y}${curves.map((c) => `C${c[1].x} ${c[1].y} ${c[2].x} ${c[2].y} ${c[3].x} ${c[3].y}`).join("")}Z`,
    )
    .join("");
};

describe("blends", () => {
  it("keeps corners as corners: far closer than equal shares of the length", () => {
    const cases: [string, object, object, object][] = [
      ["wide to tall", rounded(0, 160, 40, 0), rounded(0, 40, 160, 0), rounded(0, 100, 100, 0)],
      ["round to sharp", rounded(0, 100, 60, 20), rounded(0, 100, 60, 0), rounded(0, 100, 60, 10)],
      ["round, other size", rounded(0, 160, 40, 8), rounded(0, 80, 80, 0), rounded(0, 120, 60, 4)],
      ["pill to box", rounded(0, 120, 40, 20), rounded(0, 60, 60, 0), rounded(0, 90, 50, 10)],
    ];
    const report = cases.map(([name, a, b, ideal]) => {
      const [step] = steps(make([a, b]));
      return {
        name,
        ours: apart(step!.d, outline(ideal)),
        shares: apart(byShares(a as never, b as never), outline(ideal)),
      };
    });
    console.info(
      report.map((r) => `${r.name}: ${r.ours.toFixed(3)} / ${r.shares.toFixed(3)}`).join("\n"),
    );
    for (const { name, ours, shares } of report) {
      expect(ours, name).toBeLessThan(0.3);
      expect(shares, name).toBeGreaterThan(ours * 5);
    }
  });

  it("writes no more points than the shapes need", () => {
    const [box] = steps(make([rounded(0, 100, 40, 0), rounded(200, 50, 50, 0)]));
    expect(box!.d.match(/[LC]/g)).toHaveLength(4);
    const [mixed] = steps(
      make([rounded(0, 60, 60, 0), { type: "ellipse", cx: 200, cy: 50, rx: 30, ry: 30 }]),
    );
    expect(mixed!.d.match(/[LC]/g)!.length).toBeLessThanOrEqual(8);
  });

  it("places steps evenly, bottom first, with paint and line in between", () => {
    const a = make(
      [
        {
          ...rounded(0, 20, 20, 0),
          fill: "#000000",
          opacity: 1,
          stroke: "#FF0000",
          strokeWidth: 4,
        },
        { ...rounded(100, 40, 40, 0), fill: "#FFFFFF", opacity: 0.5 },
      ],
      { steps: 3 },
    );
    expect(shown(a).map((n) => n.id)).toEqual([
      "v_key00000",
      "v_group000_0_1",
      "v_group000_0_2",
      "v_group000_0_3",
      "v_key10000",
    ]);
    const [, middle] = steps(a);
    expect(bounds(middle!, a)).toMatchObject({ x: 35, y: 35, width: 30, height: 30 });
    expect(middle).toMatchObject({
      fill: "#808080",
      opacity: 0.75,
      stroke: "#FF0000",
      strokeWidth: 2,
    });
    expect(bounds(a.nodes.v_group000!, a)).toMatchObject({ x: -10, width: 130 });
    expect(hitTest(a, { x: 50, y: 50 })).toBe("v_key00000");
    expect(flatPieces(a).length).toBeGreaterThan(5);
  });

  it("mixes brand colours when they are known, and by the browser otherwise", () => {
    const a = make([
      { ...rounded(0, 20, 20, 0), fill: { token: "color.accent" } },
      { ...rounded(100, 20, 20, 0), fill: "#000000" },
    ]);
    expect(vectorToSvg(a)).toContain("color-mix(in srgb,var(--color-accent) 50%,#000000)");
    const known = vectorToSvg(a, { resolveColor: () => "#FF0000" });
    expect(known).toContain('fill="#800000"');
    expect(known).not.toContain("color-mix");
    const { fill } = steps(a)[0]!;
    expect(isMixed(fill)).toBe(true);
    expect(settledPaint(fill!, () => "#FF0000")).toBe("#800000");
    expect(settledPaint(fill!)).toBe("#000000");
  });

  it("mixes gradients stop by stop, also with a plain colour", () => {
    const fillGradient = {
      type: "linear",
      angle: 90,
      stops: [
        { color: "#000000", at: 0 },
        { color: "#FFFFFF", at: 100 },
      ],
    };
    const a = make([{ ...rounded(0, 20, 20, 0), fillGradient }, rounded(100, 20, 20, 0)]);
    expect(steps(a)[0]!.fillGradient).toEqual({
      ...fillGradient,
      stops: [
        { color: "#000000", at: 0 },
        { color: "#808080", at: 100 },
      ],
    });
  });

  it("follows a line, wherever the shapes are moved", () => {
    const spine = "M0 50C0 -10 100 -10 100 50";
    const ends = [rounded(0, 20, 20, 0), rounded(100, 20, 20, 0)];
    const centre = (a: VectorAsset) => {
      const b = bounds(steps(a)[0]!, a)!;
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const [x, y] = centre(make(ends, { steps: 1, spine })) as [number, number];
    expect(x).toBeCloseTo(50, 0);
    expect(y).toBeCloseTo(5, 1);
    const moved = make(
      [ends[0]!, { ...ends[1], transform: { x: 40, y: 20, rotate: 0, scaleX: 1, scaleY: 1 } }],
      { steps: 1, spine },
    );
    const [mx, my] = centre(moved) as [number, number];
    expect(mx).toBeCloseTo(70, 0);
    expect(my).toBeCloseTo(15, 1);
  });

  it("holes close up, open lines stay open, detail is bounded", () => {
    const ring = {
      type: "path",
      d: "M0 0L40 0L40 40L0 40ZM10 10L10 30L30 30L30 10Z",
      fill: "#000000",
    };
    const [step] = steps(make([ring, rounded(120, 40, 40, 0)]));
    const loops = flattenPath(parsePath(step!.d), 4).map(({ points }) => {
      const xs = points.map((p) => p.x);
      return Math.round(Math.max(...xs) - Math.min(...xs));
    });
    expect(loops).toEqual([40, 10]);
    const lines = make([
      { type: "line", x1: 0, y1: 0, x2: 0, y2: 50, stroke: "#000000" },
      { type: "path", d: "M100 0C120 20 80 30 100 50", fill: "none", stroke: "#000000" },
    ]);
    expect(steps(lines)[0]!.d).not.toMatch(/z/i);
    const zigzag = (x: number, n: number) => ({
      type: "path",
      d: `M${x} 0${Array.from({ length: n }, (_, i) => `L${x + (i % 2) * 9} ${i / 20}`).join("")}Z`,
      fill: "#000000",
    });
    const heavy = steps(make([zigzag(0, 3000), zigzag(90, 2500)], { steps: 100 }));
    expect(heavy.length).toBeLessThanOrEqual(11);
    expect(heavy.length).toBeGreaterThan(0);
  });
});

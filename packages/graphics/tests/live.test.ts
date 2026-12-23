import { sequentialIds, type VectorAsset, type VectorNode } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  combineShapes,
  divideShapes,
  offsetShape,
  outlineStroke,
  refreshCombined,
} from "../src/boolean.ts";
import {
  assetBounds,
  bendSegment,
  dashSegments,
  fitAsset,
  fitCurve,
  flattenPath,
  hitTest,
  liveOf,
  livePath,
  maskPolygon,
  newLive,
  parsePath,
  pointMode,
  pointOnPath,
  roundPoints,
  serializePath,
  setPointMode,
  shapeSegments,
  simplifyPath,
  steadied,
  strokeOutline,
  toAnchors,
  vectorToSvg,
  withLive,
} from "../src/index.ts";

type Leaf = Exclude<VectorNode, { type: "group" }>;
const box = { x: 0, y: 0, width: 100, height: 100 };

const asset = (nodes: VectorNode[], roots = nodes.map((n) => n.id)): VectorAsset => ({
  id: "a_test0001",
  kind: "vector",
  name: "Test",
  viewBox: [0, 0, 100, 100],
  nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  rootIds: roots,
  origin: "generated",
});
const rect = (id: string, x: number, y: number, size: number, fill = "#ff0000"): VectorNode => ({
  id,
  type: "rect",
  x,
  y,
  width: size,
  height: size,
  fill,
});

/** Signed area of all loops together, so holes take away. */
const area = (d: string) =>
  flattenPath(parsePath(d), 64).reduce(
    (sum, { points }) =>
      sum +
      points.reduce((a, p, i) => {
        const q = points[(i + 1) % points.length]!;
        return a + (p.x * q.y - q.x * p.y) / 2;
      }, 0),
    0,
  );
const extent = (d: string) =>
  assetBounds(asset([{ id: "v_probe001", type: "path", d, fill: "#000000" }]))!;

describe("shapes that keep their numbers", () => {
  it("draws every kind inside its box", () => {
    for (const kind of ["rect", "ellipse", "polygon", "star", "arrow", "bubble"] as const) {
      const b = extent(livePath(newLive(kind, box)));
      expect(b.x, kind).toBeGreaterThanOrEqual(-0.01);
      expect(b.y, kind).toBeGreaterThanOrEqual(-0.01);
      expect(b.x + b.width, kind).toBeLessThanOrEqual(100.01);
      expect(b.y + b.height, kind).toBeLessThanOrEqual(100.01);
    }
  });

  it("gives rectangles their own corners, round, cut or scooped", () => {
    const round = livePath({ kind: "rect", ...box, corners: [20, 0, 0, 0] });
    expect(area(round)).toBeCloseTo(10000 - 400 * (1 - Math.PI / 4), 0);
    const cut = livePath({ kind: "rect", ...box, corners: [20, 20, 20, 20], corner: "cut" });
    expect(area(cut)).toBeCloseTo(10000 - 4 * 200, 3);
    const scoop = livePath({ kind: "rect", ...box, corners: [20, 20, 20, 20], corner: "scoop" });
    expect(area(scoop)).toBeCloseTo(10000 - 400 * Math.PI, -1);
    // Corners that do not fit shrink together instead of overlapping.
    expect(extent(livePath({ kind: "rect", ...box, corners: [90, 90, 90, 90] })).width).toBe(100);
  });

  it("cuts pies and rings", () => {
    const full = Math.PI * 2500;
    const pie = livePath({ kind: "ellipse", ...box, start: 0, sweep: 90, inner: 0 });
    expect(area(pie)).toBeCloseTo(full / 4, 0);
    const ring = livePath({ kind: "ellipse", ...box, start: 0, sweep: 360, inner: 0.5 });
    expect(area(ring)).toBeCloseTo(full * 0.75, -1);
    const gauge = livePath({ kind: "ellipse", ...box, start: -90, sweep: 180, inner: 0.5 });
    expect(area(gauge)).toBeCloseTo((full * 0.75) / 2, -1);
  });

  it("softens stars without leaving their outline", () => {
    const sharp = livePath({ kind: "star", ...box, points: 5, depth: 0.5, round: 0 });
    const soft = livePath({ kind: "star", ...box, points: 5, depth: 0.5, round: 1 });
    expect(soft).toContain("A");
    expect(extent(soft).height).toBeLessThan(extent(sharp).height);
  });

  it("reads plain rectangles and ellipses and keeps them plain while possible", () => {
    const node = rect("v_rect0001", 10, 10, 40);
    const live = liveOf(node)!;
    expect(live).toMatchObject({ kind: "rect", corners: [0, 0, 0, 0] });
    if (live.kind !== "rect") return;
    expect(withLive(node, { ...live, corners: [8, 8, 8, 8] })).toMatchObject({
      type: "rect",
      rx: 8,
    });
    const own = withLive(node, { ...live, corners: [8, 0, 0, 0] });
    expect(own).toMatchObject({ type: "path", fill: "#ff0000", live: { corners: [8, 0, 0, 0] } });
    expect(liveOf(own)).toEqual({ ...live, corners: [8, 0, 0, 0] });
  });

  it("fits a frame without changing corner radii", () => {
    const fitted = fitAsset(
      asset([{ ...rect("v_rect0001", 0, 0, 100), rx: 10 } as VectorNode]),
      300,
      50,
    );
    expect(fitted.nodes.v_rect0001).toMatchObject({ width: 300, height: 50, rx: 10 });
    expect(fitted.viewBox).toEqual([0, 0, 300, 50]);
  });
});

describe("path tools", () => {
  const square = toAnchors(parsePath("M0 0L100 0L100 100L0 100Z"));

  it("rounds single corners and limits the radius to the sides", () => {
    const one = roundPoints(square, [{ subpath: 0, anchor: 0 }], 20);
    expect(one[0]!.anchors).toHaveLength(5);
    const all = [0, 1, 2, 3].map((anchor) => ({ subpath: 0, anchor }));
    const circle = roundPoints(square, all, 500);
    const d = serializePath(parsePath(vectorPath(circle)));
    expect(Math.abs(area(d))).toBeCloseTo(Math.PI * 2500, -1.5);
  });

  it("changes how handles behave", () => {
    const refs = [{ subpath: 0, anchor: 1 }];
    const smooth = setPointMode(square, refs, "mirrored");
    expect(pointMode(smooth[0]!.anchors[1]!)).toBe("mirrored");
    expect(pointMode(setPointMode(smooth, refs, "corner")[0]!.anchors[1]!)).toBe("corner");
  });

  it("bends a side so that it passes through the pointer", () => {
    const ref = { subpath: 0, segment: 0, t: 0.4 };
    const from = pointOnPath(square, ref)!;
    const bent = pointOnPath(bendSegment(square, ref, { x: 5, y: -30 }), ref)!;
    expect(bent.x).toBeCloseTo(from.x + 5, 1);
    expect(bent.y).toBeCloseTo(from.y - 30, 1);
  });

  it("fits a hand-drawn circle with few points", () => {
    const drawn = Array.from({ length: 180 }, (_, i) => {
      const a = (i / 180) * Math.PI * 2;
      return { x: 50 + 50 * Math.cos(a), y: 50 + 50 * Math.sin(a) };
    });
    const path = fitCurve(drawn, 0.5, true);
    expect(path.closed).toBe(true);
    expect(path.anchors.length).toBeLessThan(10);
    for (const p of flattenPath(parsePath(vectorPath([path])))[0]!.points) {
      expect(Math.abs(Math.hypot(p.x - 50, p.y - 50) - 50)).toBeLessThan(1);
    }
    // A right angle stays one.
    const corner = fitCurve(
      Array.from({ length: 41 }, (_, i) => ({ x: Math.min(i, 20), y: Math.max(0, i - 20) })),
      0.2,
    );
    expect(corner.anchors.some((a) => Math.hypot(a.x - 20, a.y) < 0.5 && !a.smooth)).toBe(true);
  });

  it("takes the shake out of a drawn line and leaves its corners", () => {
    const shaky = Array.from({ length: 81 }, (_, i) => ({
      x: Math.min(i, 40) * 2,
      y: Math.max(0, i - 40) * 2,
    })).map((p, i) => (i % 2 ? { x: p.x + 0.3, y: p.y + 0.3 } : p));
    const calm = steadied(shaky, 8);
    const off = (points: typeof shaky) =>
      points.slice(6, 34).reduce((sum, p, i, all) => sum + Math.abs(p.y - (all[i - 1] ?? p).y), 0);
    expect(off(calm)).toBeLessThan(off(shaky) / 4);
    expect(calm[0]).toEqual(shaky[0]);
    expect(calm.at(-1)).toEqual(shaky.at(-1));
    expect(Math.min(...calm.map((p) => Math.hypot(p.x - 80, p.y)))).toBeLessThan(0.6);
    expect(fitCurve(calm, 0.6).anchors.length).toBeLessThan(6);
  });

  it("simplifies a path with too many points", () => {
    const many = toAnchors(
      parsePath(
        `M0 0${Array.from({ length: 50 }, (_, i) => `L${i * 2 + 2} ${Math.sin(i / 5) * 10}`).join("")}`,
      ),
    );
    expect(simplifyPath(many, 1)[0]!.anchors.length).toBeLessThan(15);
    // Stronger is never more careful, and gentle bends do not turn into corners.
    const counts = [0.3, 1, 3, 8].map((e) => simplifyPath(many, e)[0]!.anchors.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts.at(-1)).toBeLessThan(counts[0]!);
  });

  it("outlines strokes with caps, dashes and tapers", () => {
    const line = parsePath("M0 0L100 0");
    const d = (o: Parameters<typeof strokeOutline>[1]) =>
      area(serializePath(strokeOutline(line, o)));
    expect(d({ width: 10, cap: "butt" })).toBeCloseTo(1000, 3);
    expect(d({ width: 10, cap: "square" })).toBeCloseTo(1100, 3);
    expect(d({ width: 10, cap: "round" })).toBeCloseTo(1000 + Math.PI * 25, 0);
    expect(d({ width: 10, cap: "butt", taper: { start: 0, end: 0 } })).toBeLessThan(800);
    const dashes = dashSegments(line, [10, 10]);
    expect(dashes.filter((s) => s.type === "M")).toHaveLength(5);
    const circle: Leaf = {
      id: "v_circle01",
      type: "ellipse",
      cx: 50,
      cy: 50,
      rx: 40,
      ry: 40,
      stroke: "#000000",
      strokeWidth: 10,
    };
    // An even-odd ring: outer minus inner circle.
    const ring = outlineStroke(circle)!;
    expect(extent(ring).width).toBeCloseTo(90, 0);
    const inside = asset([
      { id: "v_ring0001", type: "path", d: ring, fill: "#000000", fillRule: "evenodd" },
    ]);
    expect(hitTest(inside, { x: 50, y: 50 }, 0)).toBeNull();
    expect(hitTest(inside, { x: 50, y: 10 }, 0)).toBe("v_ring0001");
  });

  it("offsets outwards and inwards", () => {
    const node = rect("v_rect0001", 20, 20, 60) as Leaf;
    const out = offsetShape(node, 10, "miter");
    const inn = offsetShape(node, -10, "miter");
    expect(out.ok && extent(out.d).width).toBeCloseTo(80, 1);
    expect(inn.ok && extent(inn.d).width).toBeCloseTo(40, 1);
    expect(offsetShape(node, -40).ok).toBe(false);
    const star = withLive(node, { ...newLive("star", box), round: 0.4 } as never) as Leaf;
    const grown = offsetShape(star, 6);
    expect(grown.ok && extent(grown.d).height).toBeGreaterThan(
      extent((star as { d: string }).d).height + 9,
    );
  });

  it("turns a drawing into a mask of at most 64 points", () => {
    const mask = maskPolygon(
      [shapeSegments({ id: "v_circle01", type: "ellipse", cx: 50, cy: 50, rx: 50, ry: 50 })],
      box,
    )!;
    expect(mask.length).toBeLessThanOrEqual(64);
    for (const [x, y] of mask) expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(50, 0);
  });
});

const vectorPath = (subpaths: ReturnType<typeof toAnchors>) =>
  subpaths
    .map(({ anchors, closed }) => {
      const to = (a: (typeof anchors)[0], b: (typeof anchors)[0]) =>
        `C${[a.out ?? a, b.in ?? b, b].map((p) => `${p.x} ${p.y}`).join(" ")}`;
      const list = anchors.slice(1).map((b, i) => to(anchors[i]!, b));
      if (closed) list.push(`${to(anchors.at(-1)!, anchors[0]!)}Z`);
      return `M${anchors[0]!.x} ${anchors[0]!.y}${list.join("")}`;
    })
    .join("");

describe("combining and repeating", () => {
  const two = asset([rect("v_one00001", 0, 0, 40), rect("v_two00001", 20, 20, 40, "#0000ff")]);

  it("combines shapes that stay in the group and follows them when they move", () => {
    const made = combineShapes(two, two.rootIds, "subtract", sequentialIds());
    if (!made.ok) throw new Error(made.reason);
    const group = made.asset.nodes[made.id]!;
    expect(group).toMatchObject({ type: "group", fill: "#ff0000", combine: { kind: "subtract" } });
    expect(vectorToSvg(made.asset).match(/<path/g)).toHaveLength(1);
    expect(hitTest(made.asset, { x: 30, y: 30 })).toBeNull();
    expect(hitTest(made.asset, { x: 10, y: 10 })).toBe(made.id);
    const moved = {
      ...made.asset,
      nodes: {
        ...made.asset.nodes,
        v_two00001: { ...rect("v_two00001", 0, 0, 20), id: "v_two00001" },
      },
    };
    const next = refreshCombined(moved, made.asset);
    expect(hitTest(next, { x: 30, y: 30 })).toBe(made.id);
    expect(hitTest(next, { x: 10, y: 10 }, 0)).toBeNull();
    // Nothing changed: the very same value comes back.
    expect(refreshCombined(next, next)).toBe(next);
  });

  it("divides overlapping shapes into pieces with the paint on top", () => {
    const made = divideShapes(two, two.rootIds, sequentialIds());
    if (!made.ok) throw new Error(made.reason);
    expect(made.ids).toHaveLength(3);
    const at = (x: number, y: number) =>
      made.asset.nodes[hitTest(made.asset, { x, y }, 0) ?? ""]?.fill;
    expect([at(10, 10), at(30, 30), at(50, 50)]).toEqual(["#ff0000", "#0000ff", "#0000ff"]);
  });

  it("repeats around a centre and in a grid", () => {
    const petal = rect("v_petal001", 45, 0, 10);
    const group = (repeat: object) =>
      asset(
        [petal, { id: "v_group001", type: "group", children: [petal.id], repeat } as VectorNode],
        ["v_group001"],
      );
    const ring = group({ kind: "radial", count: 4, radius: 45, sweep: 360, turn: true, fade: 0.2 });
    const b = assetBounds(ring)!;
    expect([b.x, b.y, b.width, b.height].map((v) => Math.round(v) + 0)).toEqual([0, 0, 100, 100]);
    expect(vectorToSvg(ring).match(/<rect/g)).toHaveLength(4);
    expect(hitTest(ring, { x: 5, y: 50 })).toBe("v_petal001");
    const grid = group({ kind: "grid", columns: 3, rows: 2, gapX: 5, gapY: 5 });
    expect(assetBounds(grid)).toMatchObject({ width: 40, height: 25 });
  });

  it("draws line ends and tapers as filled outlines", () => {
    const line: VectorNode = {
      id: "v_line0001",
      type: "line",
      x1: 10,
      y1: 50,
      x2: 90,
      y2: 50,
      stroke: { token: "color.accent" },
      strokeWidth: 2,
      strokeEnd: "triangle",
      opacity: 0.5,
    };
    const svg = vectorToSvg(asset([line]));
    expect(svg).toMatch(
      /<g opacity="0.5"><line [^>]*><\/line><path [^>]*style="fill:var\(--color-accent\)"/,
    );
    const tapered = vectorToSvg(
      asset([{ ...line, strokeTaper: { start: 1, end: 0 } } as VectorNode]),
    );
    expect(tapered).toContain('stroke="none"');
  });
});

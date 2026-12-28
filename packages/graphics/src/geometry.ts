import type { VectorAsset, VectorNode } from "@rune/document";
import { cubicPoint } from "./anchors.ts";
import { shownChildren } from "./blend.ts";
import {
  applyMatrix,
  IDENTITY,
  invert,
  type Matrix,
  matrixOf,
  multiply,
  type Point,
  rotation,
  scaling,
  translation,
} from "./matrix.ts";
import { type Cubic, parsePath, type Segment, serializePath, toCubicSubpaths } from "./path.ts";
import { widestOf } from "./stroke-profile.ts";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Leaf = Exclude<VectorNode, { type: "group" }>;

/** Outline of a primitive as path segments, in the node's own coordinates. */
export function shapeSegments(node: Leaf): Segment[] {
  switch (node.type) {
    case "path":
      return parsePath(node.d);
    case "line":
      return [
        { type: "M", x: node.x1, y: node.y1 },
        { type: "L", x: node.x2, y: node.y2 },
      ];
    case "ellipse": {
      const { cx, cy, rx, ry } = node;
      const arc = { type: "A", rx, ry, rotation: 0, largeArc: false, sweep: true } as const;
      return [
        { type: "M", x: cx - rx, y: cy },
        { ...arc, x: cx + rx, y: cy },
        { ...arc, x: cx - rx, y: cy },
        { type: "Z" },
      ];
    }
    case "rect": {
      const { x, y, width: w, height: h } = node;
      const r = Math.min(node.rx ?? 0, w / 2, h / 2);
      if (r <= 0) {
        return [
          { type: "M", x, y },
          { type: "L", x: x + w, y },
          { type: "L", x: x + w, y: y + h },
          { type: "L", x, y: y + h },
          { type: "Z" },
        ];
      }
      const arc = (px: number, py: number): Segment => ({
        type: "A",
        rx: r,
        ry: r,
        rotation: 0,
        largeArc: false,
        sweep: true,
        x: px,
        y: py,
      });
      return [
        { type: "M", x: x + r, y },
        { type: "L", x: x + w - r, y },
        arc(x + w, y + r),
        { type: "L", x: x + w, y: y + h - r },
        arc(x + w - r, y + h),
        { type: "L", x: x + r, y: y + h },
        arc(x, y + h - r),
        { type: "L", x, y: y + r },
        arc(x + r, y),
        { type: "Z" },
      ];
    }
  }
}

/** Convert a primitive to a path node, keeping id, paint and transform. */
export function toPathNode(node: Leaf): Extract<VectorNode, { type: "path" }> {
  if (node.type === "path") return node;
  const out: Record<string, unknown> = {};
  for (const key of [
    "id",
    "name",
    "hidden",
    "fill",
    "fillGradient",
    "stroke",
    "strokeWidth",
    "strokeLinecap",
    "strokeLinejoin",
    "fillRule",
    "opacity",
    "strokeDash",
    "strokeStart",
    "strokeEnd",
    "strokeEndSize",
    "strokeTaper",
    "strokeProfile",
    "brush",
    "transform",
  ] as const) {
    if (node[key] !== undefined) out[key] = node[key];
  }
  out.type = "path";
  out.d = serializePath(shapeSegments(node));
  return out as Extract<VectorNode, { type: "path" }>;
}

function extrema(a: number, b: number, c: number, d: number): number[] {
  // Roots of the derivative of a 1D cubic Bézier.
  const i = -a + 3 * b - 3 * c + d;
  const j = 2 * (a - 2 * b + c);
  const k = b - a;
  let roots: number[] = [];
  if (Math.abs(i) < 1e-12) {
    if (Math.abs(j) > 1e-12) roots = [-k / j];
  } else {
    const disc = j * j - 4 * i * k;
    if (disc >= 0) {
      roots = [(-j + Math.sqrt(disc)) / (2 * i), (-j - Math.sqrt(disc)) / (2 * i)];
    }
  }
  return roots.filter((t) => t > 0 && t < 1);
}

export function unionRects(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

function cubicBounds(curve: Cubic): Rect {
  const [a, b, c, d] = curve;
  const ts = [0, 1, ...extrema(a.x, b.x, c.x, d.x), ...extrema(a.y, b.y, c.y, d.y)];
  const points = ts.map((t) => cubicPoint(curve, t));
  const x = Math.min(...points.map((p) => p.x));
  const y = Math.min(...points.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) - x,
    height: Math.max(...points.map((p) => p.y)) - y,
  };
}

const map = (curve: Cubic, m: Matrix): Cubic => [
  applyMatrix(m, curve[0]),
  applyMatrix(m, curve[1]),
  applyMatrix(m, curve[2]),
  applyMatrix(m, curve[3]),
];

function curvesOf(node: Leaf, m: Matrix): Cubic[] {
  return toCubicSubpaths(shapeSegments(node)).flatMap((s) => s.curves.map((c) => map(c, m)));
}

/** Geometry bounds (stroke excluded) in the coordinates of the node's parent. */
export function bounds(
  node: VectorNode,
  asset: VectorAsset,
  parent: Matrix = IDENTITY,
): Rect | null {
  const m = multiply(parent, matrixOf(node.transform));
  if (node.type !== "group") return unionRects(curvesOf(node, m).map(cubicBounds));
  if (node.combine) {
    const { d } = node.combine;
    return unionRects(
      toCubicSubpaths(parsePath(d)).flatMap((s) => s.curves.map((c) => cubicBounds(map(c, m)))),
    );
  }
  const rects: Rect[] = [];
  for (const copy of copyMatrices(node, asset)) {
    const placed = multiply(m, copy);
    for (const child of shownChildren(node, asset)) {
      if (child.hidden) continue;
      const r = bounds(child, asset, placed);
      if (r) rects.push(r);
    }
  }
  return unionRects(rects);
}

type Group = Extract<VectorNode, { type: "group" }>;

/** Where the copies of a repeating group sit, in the group's own coordinates. One for others. */
export function copyMatrices(group: Group, asset: VectorAsset): Matrix[] {
  const { repeat } = group;
  if (!repeat) return [IDENTITY];
  const { repeat: _repeat, transform: _transform, ...once } = group;
  const box = bounds(once as VectorNode, asset);
  if (!box) return [IDENTITY];
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const about = (p: Point, m: Matrix) =>
    multiply(translation(p.x, p.y), multiply(m, translation(-p.x, -p.y)));
  const own = (k: number, turn: number) =>
    about(
      c,
      multiply(
        rotation(turn),
        scaling(1 + ((repeat.scale ?? 1) - 1) * k, 1 + ((repeat.scale ?? 1) - 1) * k),
      ),
    );
  if (repeat.kind === "radial") {
    const { count, radius, sweep, turn } = repeat;
    const step = sweep / (Math.abs(sweep) >= 360 ? count : count - 1);
    const centre = { x: c.x, y: c.y + radius };
    return Array.from({ length: count }, (_, i) =>
      multiply(about(centre, rotation(step * i)), own(i / (count - 1), turn ? 0 : -step * i)),
    );
  }
  const { columns, rows, gapX, gapY } = repeat;
  const total = columns * rows;
  return Array.from({ length: total }, (_, i) => {
    const row = Math.floor(i / columns);
    const stepX = box.width + gapX;
    const x = (i % columns) * stepX + (row % 2 ? (repeat.shift ?? 0) * stepX : 0);
    const k = total > 1 ? i / (total - 1) : 0;
    return multiply(translation(x, row * (box.height + gapY)), own(k, (repeat.rotate ?? 0) * k));
  });
}

/** Opacity of one copy of a repeating group. */
export function copyOpacity(group: Group, index: number, count: number): number {
  const fade = group.repeat?.fade ?? 1;
  return count > 1 ? 1 + ((fade - 1) * index) / (count - 1) : 1;
}

/** A group drawn as one outline, as the path that is shown. */
export function combinedPath(group: Group): Leaf {
  const { children: _children, combine, repeat: _repeat, ...rest } = group;
  return { ...rest, type: "path", d: combine?.d ?? "M0 0" };
}

export function assetBounds(asset: VectorAsset): Rect | null {
  const rects: Rect[] = [];
  for (const id of asset.rootIds) {
    const node = asset.nodes[id];
    if (!node || node.hidden) continue;
    const r = bounds(node, asset);
    if (r) rects.push(r);
  }
  return unionRects(rects);
}

interface Placed {
  /** The shape to choose: steps of a blend stand for its first shape. */
  id: string;
  node: Leaf;
  matrix: Matrix;
  fill: boolean;
  stroke: number | null;
  rule: "nonzero" | "evenodd";
}

/** Visible leaves in paint order (first = bottom), with accumulated transform and paint presence. */
function placedLeaves(asset: VectorAsset): Placed[] {
  const out: Placed[] = [];
  const path = new Set<string>();
  interface Inherited {
    matrix: Matrix;
    fill: VectorNode["fill"];
    stroke: VectorNode["stroke"];
    width: number;
    rule: "nonzero" | "evenodd";
  }
  const visit = (node: VectorNode | undefined, up: Inherited, first?: string) => {
    if (!node || node.hidden || path.has(node.id)) return;
    const { id } = node;
    const own: Inherited = {
      matrix: multiply(up.matrix, matrixOf(node.transform)),
      fill: node.fill ?? up.fill,
      stroke: node.stroke ?? up.stroke,
      width: node.strokeWidth ?? up.width,
      rule: node.fillRule ?? up.rule,
    };
    if (node.type === "group") {
      if (!node.combine) {
        path.add(id);
        for (const copy of copyMatrices(node, asset)) {
          const placed = { ...own, matrix: multiply(own.matrix, copy) };
          for (const child of shownChildren(node, asset)) {
            visit(child, placed, node.children[0]);
          }
        }
        path.delete(id);
        return;
      }
    }
    out.push({
      id: asset.nodes[id] ? id : (first ?? id),
      node: node.type === "group" ? combinedPath(node) : node,
      matrix: own.matrix,
      fill: own.fill !== "none" && node.type !== "line",
      stroke: own.stroke !== undefined && own.stroke !== "none" ? own.width * widestOf(node) : null,
      rule: own.rule,
    });
  };
  for (const id of asset.rootIds) {
    visit(asset.nodes[id], {
      matrix: IDENTITY,
      fill: undefined,
      stroke: undefined,
      width: 1,
      rule: "nonzero",
    });
  }
  return out;
}

/** Leaf ids from topmost to bottommost: the order a click should try them. */
export const hitOrder = (asset: VectorAsset): string[] => [
  ...new Set(
    placedLeaves(asset)
      .map((p) => p.id)
      .reverse(),
  ),
];

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Topmost leaf under `point` (viewBox coordinates), or null. */
export function hitTest(asset: VectorAsset, point: Point, tolerance = 2): string | null {
  const leaves = placedLeaves(asset);
  for (let i = leaves.length - 1; i >= 0; i--) {
    const { id, node, matrix, fill, stroke, rule } = leaves[i] as Placed;
    const inverse = invert(matrix);
    if (!inverse) continue;
    // Signed ray crossings across all subpaths, so that holes follow the node's fill rule.
    let winding = 0;
    let crossings = 0;
    let near = false;
    const reach = tolerance + ((stroke ?? 0) / 2) * Math.hypot(matrix[0], matrix[1]);
    for (const sub of toCubicSubpaths(shapeSegments(node))) {
      const points: Point[] = [];
      for (const curve of sub.curves) {
        const placed = map(curve, matrix);
        for (let k = 0; k <= 16; k++) points.push(cubicPoint(placed, k / 16));
      }
      for (let k = 0; k < points.length; k++) {
        const a = points[k] as Point;
        const b = points[(k + 1) % points.length] as Point;
        if (k < points.length - 1 && distanceToSegment(point, a, b) <= reach) near = true;
        // Open subpaths are implicitly closed, as SVG fill does.
        if (a.y > point.y !== b.y > point.y) {
          if (point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
            crossings++;
            winding += b.y > a.y ? 1 : -1;
          }
        }
      }
    }
    const inside = rule === "evenodd" ? crossings % 2 === 1 : winding !== 0;
    if ((fill && inside) || ((stroke !== null || !fill) && near)) return id;
  }
  return null;
}

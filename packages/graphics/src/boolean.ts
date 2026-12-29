/**
 * Union, subtract, intersect and exclude of shapes, curves kept as curves (path-bool, MIT).
 * Imported as `@rune/graphics/boolean` so that the library is only loaded when it is used.
 */
import { createId, type IdFactory, type VectorAsset, type VectorNode } from "@rune/document";
import {
  FillRule,
  type Path,
  PathBoolean,
  PathBooleanOperation,
  pathFromPathData,
  pathToPathData,
} from "path-bool";
import { shownChildren } from "./blend.ts";
import { combinedPath, copyMatrices, shapeSegments } from "./geometry.ts";
import { type Matrix, matrixOf, multiply } from "./matrix.ts";
import { parsePath, type Segment, serializePath, transformSegments } from "./path.ts";
import { dashSegments, flattenPath, lineEndsPath, strokeOutline } from "./path-tools.ts";
import { strokePath } from "./varying-stroke.ts";

export { FillRule };
export type BooleanKind = "union" | "subtract" | "intersect" | "exclude";

const OPERATION: Record<BooleanKind, PathBooleanOperation> = {
  union: PathBooleanOperation.Union,
  subtract: PathBooleanOperation.Difference,
  intersect: PathBooleanOperation.Intersection,
  exclude: PathBooleanOperation.Exclusion,
};

export type BooleanResult =
  { ok: true; asset: VectorAsset; id: string } | { ok: false; reason: string };

export type Leaf = Exclude<VectorNode, { type: "group" }>;
export interface Outline {
  d: string;
  rule: FillRule;
}

const ruleOf = (rule: VectorNode["fillRule"]) =>
  rule === "evenodd" ? FillRule.EvenOdd : FillRule.NonZero;

/** An open outline encloses what its fill shows: join every end back to its start. */
function closed(segments: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    const last = out.at(-1);
    if (segment.type === "M" && last && last.type !== "Z") out.push({ type: "Z" });
    out.push(segment);
  }
  if (out.length > 0 && out.at(-1)?.type !== "Z") out.push({ type: "Z" });
  return out;
}

export const combine = (outlines: readonly Outline[], kind: BooleanKind): Path[] =>
  new PathBoolean(outlines.map((o) => ({ path: pathFromPathData(o.d), fillRule: o.rule }))).get(
    OPERATION[kind],
  );

export const pathData = (paths: readonly Path[]): string =>
  serializePath(parsePath(paths.map((p) => pathToPathData(p)).join(" ")));

/** The area of one selected item (a shape, or a whole group), in its parent's coordinates. */
export function operand(asset: VectorAsset, id: string): { outline: Outline; paint: Leaf } | null {
  const outlines: Outline[] = [];
  let paint: Leaf | undefined;
  const visit = (stored: VectorNode | undefined, parent: Matrix | null) => {
    if (!stored || stored.hidden) return;
    const own = matrixOf(stored.transform);
    const matrix = parent ? multiply(parent, own) : own;
    const node = stored.type === "group" && stored.combine ? combinedPath(stored) : stored;
    if (node.type === "group") {
      for (const copy of copyMatrices(node, asset)) {
        for (const child of shownChildren(node, asset)) visit(child, multiply(matrix, copy));
      }
      return;
    }
    // A line encloses nothing.
    if (node.type === "line") return;
    const segments = closed(transformSegments(shapeSegments(node), matrix));
    if (segments.length === 0) return;
    paint ??= node;
    outlines.push({ d: serializePath(segments), rule: ruleOf(node.fillRule) });
  };
  visit(asset.nodes[id], null);
  const first = outlines[0];
  if (!first || !paint) return null;
  if (outlines.length === 1) return { outline: first, paint };
  return { outline: { d: pathData(combine(outlines, "union")), rule: FillRule.EvenOdd }, paint };
}

export const PAINT_KEYS = [
  "fill",
  "fillGradient",
  "stroke",
  "strokeWidth",
  "strokeLinecap",
  "strokeLinejoin",
  "strokeDash",
  "opacity",
] as const;

type Group = Extract<VectorNode, { type: "group" }>;

/** The outline of a group's children under its operation. Null when nothing is left. */
export function combineChildren(
  asset: VectorAsset,
  children: readonly string[],
  kind: BooleanKind,
): string | null {
  const outlines = children.flatMap((id) => {
    const o = operand(asset, id);
    return o ? [o.outline] : [];
  });
  if (outlines.length === 0) return null;
  try {
    return (
      (outlines.length === 1
        ? pathData(combine(outlines, "union"))
        : pathData(combine(outlines, kind))) || null
    );
  } catch {
    return null;
  }
}

/** Combines siblings and keeps them: the group shows their outline, its members can still move. */
export function combineShapes(
  asset: VectorAsset,
  ids: readonly string[],
  kind: BooleanKind,
  newId: IdFactory = createId,
): BooleanResult {
  const parent = Object.values(asset.nodes).find(
    (n): n is Group => n.type === "group" && n.children.includes(ids[0] as string),
  );
  const siblings = parent ? parent.children : asset.rootIds;
  const chosen = siblings.filter((id) => ids.includes(id));
  if (chosen.length !== new Set(ids).size) {
    return { ok: false, reason: "Select shapes of the same group" };
  }
  const operands = chosen.map((id) => operand(asset, id));
  if (operands.length < 2 || operands.some((o) => o === null)) {
    return { ok: false, reason: "Select two or more closed shapes. Lines have no area" };
  }
  const d = combineChildren(asset, chosen, kind);
  if (!d) return { ok: false, reason: "Nothing would be left. Do the shapes overlap?" };
  const id = newId("v");
  const paint = (operands[0] as { paint: Leaf }).paint;
  const node: Record<string, unknown> = {
    id,
    type: "group",
    children: chosen,
    combine: { kind, d },
    fillRule: "evenodd",
  };
  for (const key of PAINT_KEYS) if (paint[key] !== undefined) node[key] = paint[key];
  const list = siblings.flatMap((s) => (s === chosen[0] ? [id] : chosen.includes(s) ? [] : [s]));
  const nodes = { ...asset.nodes, [id]: node as VectorNode };
  if (parent) nodes[parent.id] = { ...parent, children: list };
  return { ok: true, id, asset: { ...asset, nodes, rootIds: parent ? asset.rootIds : list } };
}

/** Recomputes the outline of every combined group whose members differ from `before`. */
export function refreshCombined(asset: VectorAsset, before: VectorAsset | undefined): VectorAsset {
  let next = asset;
  const visit = (id: string): boolean => {
    const node = next.nodes[id];
    if (!node) return false;
    const old = before?.nodes[id];
    let changed = node !== old;
    if (node.type !== "group") return changed;
    for (const child of node.children) if (visit(child)) changed = true;
    const same = old?.type === "group" && old.combine?.kind === node.combine?.kind;
    const members = same && old.children.join() === node.children.join();
    const touched = node.children.some((child) => next.nodes[child] !== before?.nodes[child]);
    if (node.combine && (!members || touched || changed)) {
      const d = combineChildren(next, node.children, node.combine.kind);
      if (d !== node.combine.d) {
        next = {
          ...next,
          nodes: { ...next.nodes, [id]: { ...node, combine: { ...node.combine, d: d ?? "M0 0" } } },
        };
      }
    }
    return changed;
  };
  if (Object.values(asset.nodes).some((n) => n.type === "group" && n.combine)) {
    for (const id of asset.rootIds) visit(id);
  }
  return next;
}

/** A point inside an outline: the middle of its widest stretch along a few level lines. */
export function insidePoint(d: string): { x: number; y: number } | null {
  const loops = flattenPath(parsePath(d), 8).map((l) => l.points);
  const ys = loops.flat().map((p) => p.y);
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  let best: { x: number; y: number; width: number } | null = null;
  for (const k of [0.5, 0.31, 0.69, 0.13, 0.87]) {
    const y = low + (high - low) * k;
    const xs = loops
      .flatMap((points) =>
        points.flatMap((a, i) => {
          const b = points[(i + 1) % points.length] as typeof a;
          return a.y > y === b.y > y ? [] : [a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)];
        }),
      )
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const [a, b] = [xs[i] as number, xs[i + 1] as number];
      if (!best || b - a > best.width) best = { x: (a + b) / 2, y, width: b - a };
    }
  }
  return best;
}

export const covers = (outline: Outline, p: { x: number; y: number }) => {
  let winding = 0;
  let crossings = 0;
  for (const { points } of flattenPath(parsePath(outline.d), 16)) {
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length] as typeof a;
      if (a.y > p.y === b.y > p.y) return;
      if (p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        crossings++;
        winding += b.y > a.y ? 1 : -1;
      }
    });
  }
  return outline.rule === FillRule.EvenOdd ? crossings % 2 === 1 : winding !== 0;
};

/** Cuts overlapping shapes along each other. Every piece takes the paint that was on top there. */
export function divideShapes(
  asset: VectorAsset,
  ids: readonly string[],
  newId: IdFactory = createId,
): { ok: true; asset: VectorAsset; ids: string[] } | { ok: false; reason: string } {
  const united = booleanShapes(asset, ids, "union", newId);
  if (!united.ok) return united;
  const parent = Object.values(asset.nodes).find(
    (n): n is Group => n.type === "group" && n.children.includes(ids[0] as string),
  );
  const chosen = (parent ? parent.children : asset.rootIds).filter((id) => ids.includes(id));
  const operands = chosen.flatMap((id) => operand(asset, id) ?? []);
  let pieces: string[];
  try {
    pieces = new PathBoolean(
      operands.map((o) => ({ path: pathFromPathData(o.outline.d), fillRule: o.outline.rule })),
    )
      .get(PathBooleanOperation.Fracture)
      .map((p) => pathData([p]))
      .filter(Boolean);
  } catch {
    return { ok: false, reason: "These shapes could not be divided" };
  }
  const made: VectorNode[] = pieces.flatMap((d) => {
    const at = insidePoint(d);
    const top = at && [...operands].reverse().find((o) => covers(o.outline, at));
    if (!top) return [];
    const node: Record<string, unknown> = { id: newId("v"), type: "path", d, fillRule: "evenodd" };
    for (const key of PAINT_KEYS) if (top.paint[key] !== undefined) node[key] = top.paint[key];
    return [node as VectorNode];
  });
  if (made.length < 2) return { ok: false, reason: "The shapes do not overlap" };
  // `united` already took the old shapes out and left one node in their place.
  const { [united.id]: _, ...nodes } = united.asset.nodes;
  const put = (list: readonly string[]) =>
    list.flatMap((id) => (id === united.id ? made.map((n) => n.id) : [id]));
  for (const n of made) nodes[n.id] = n;
  const host = parent && nodes[parent.id];
  if (host?.type === "group") nodes[host.id] = { ...host, children: put(host.children) };
  return {
    ok: true,
    ids: made.map((n) => n.id),
    asset: { ...united.asset, nodes, rootIds: put(united.asset.rootIds) },
  };
}

const CLEAN = "These outlines are too complex";

/** The stroke of a shape as a filled shape of its own. */
export function outlineStroke(node: Leaf): string | null {
  const width = node.strokeWidth ?? 1;
  if (!(width > 0)) return null;
  const segments = shapeSegments(node);
  const area =
    strokePath(node) ??
    serializePath(
      strokeOutline(node.strokeDash ? dashSegments(segments, node.strokeDash) : segments, {
        width,
        cap: node.strokeLinecap ?? "round",
        join: node.strokeLinejoin ?? "round",
      }),
    );
  const d = area + (lineEndsPath(node) ?? "");
  if (!d) return null;
  return pathData(combine([{ d, rule: FillRule.NonZero }], "union")) || null;
}

/** The outline moved outwards (or inwards for a negative distance). */
export function offsetShape(
  node: Leaf,
  distance: number,
  join: "round" | "miter" | "bevel" = "round",
): { ok: true; d: string } | { ok: false; reason: string } {
  const segments = closed(shapeSegments(node));
  if (node.type === "line" || segments.length === 0) {
    return { ok: false, reason: "Only closed shapes can be offset" };
  }
  const base: Outline = { d: serializePath(segments), rule: ruleOf(node.fillRule) };
  if (Math.abs(distance) < 1e-6) return { ok: true, d: base.d };
  try {
    const band: Outline = {
      d: serializePath(strokeOutline(segments, { width: Math.abs(distance) * 2, join })),
      rule: FillRule.NonZero,
    };
    const d = pathData(combine([base, band], distance > 0 ? "union" : "subtract"));
    return d ? { ok: true, d } : { ok: false, reason: "Nothing would be left" };
  } catch {
    return { ok: false, reason: CLEAN };
  }
}

/**
 * Replaces sibling shapes with their combination. The result takes the place and the paint of the
 * lowest one; "subtract" cuts every other shape out of it.
 */
export function booleanShapes(
  asset: VectorAsset,
  ids: readonly string[],
  kind: BooleanKind,
  newId: IdFactory = createId,
): BooleanResult {
  const parent = Object.values(asset.nodes).find(
    (n) => n.type === "group" && n.children.includes(ids[0] as string),
  );
  const siblings = parent?.type === "group" ? parent.children : asset.rootIds;
  const chosen = siblings.filter((id) => ids.includes(id));
  if (chosen.length !== new Set(ids).size) {
    return { ok: false, reason: "Select shapes that are next to each other in the layers" };
  }
  const operands = chosen.map((id) => operand(asset, id));
  if (operands.length < 2 || operands.some((o) => o === null)) {
    return { ok: false, reason: "Select two or more closed shapes. Lines have no area" };
  }
  const [base] = operands as { outline: Outline; paint: Leaf }[];
  let d: string;
  try {
    d = pathData(
      combine(
        operands.map((o) => o!.outline),
        kind,
      ),
    );
  } catch {
    return { ok: false, reason: "These shapes could not be combined" };
  }
  if (!d) return { ok: false, reason: "Nothing would be left. Do the shapes overlap?" };

  const id = newId("v");
  const paint = base!.paint;
  const node: Record<string, unknown> = { id, type: "path", d, fillRule: "evenodd" };
  for (const key of [
    "name",
    "fill",
    "fillGradient",
    "stroke",
    "strokeWidth",
    "strokeLinecap",
    "strokeLinejoin",
    "opacity",
  ] as const) {
    if (paint[key] !== undefined) node[key] = paint[key];
  }

  const nodes = { ...asset.nodes };
  const drop = (nodeId: string) => {
    const gone = nodes[nodeId];
    if (gone?.type === "group") for (const child of gone.children) drop(child);
    delete nodes[nodeId];
  };
  for (const nodeId of chosen) drop(nodeId);
  nodes[id] = node as VectorNode;
  const next = siblings.flatMap((s) => (s === chosen[0] ? [id] : chosen.includes(s) ? [] : [s]));
  let rootIds = asset.rootIds;
  if (parent?.type === "group") nodes[parent.id] = { ...parent, children: next };
  else rootIds = next;
  return { ok: true, asset: { ...asset, nodes, rootIds }, id };
}

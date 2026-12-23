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
import { shapeSegments } from "./geometry.ts";
import { type Matrix, matrixOf, multiply } from "./matrix.ts";
import { parsePath, type Segment, serializePath, transformSegments } from "./path.ts";

export type BooleanKind = "union" | "subtract" | "intersect" | "exclude";

const OPERATION: Record<BooleanKind, PathBooleanOperation> = {
  union: PathBooleanOperation.Union,
  subtract: PathBooleanOperation.Difference,
  intersect: PathBooleanOperation.Intersection,
  exclude: PathBooleanOperation.Exclusion,
};

export type BooleanResult =
  { ok: true; asset: VectorAsset; id: string } | { ok: false; reason: string };

type Leaf = Exclude<VectorNode, { type: "group" }>;
interface Outline {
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

const combine = (outlines: readonly Outline[], kind: BooleanKind): Path[] =>
  new PathBoolean(outlines.map((o) => ({ path: pathFromPathData(o.d), fillRule: o.rule }))).get(
    OPERATION[kind],
  );

const pathData = (paths: readonly Path[]): string =>
  serializePath(parsePath(paths.map((p) => pathToPathData(p)).join(" ")));

/** The area of one selected item (a shape, or a whole group), in its parent's coordinates. */
function operand(asset: VectorAsset, id: string): { outline: Outline; paint: Leaf } | null {
  const outlines: Outline[] = [];
  let paint: Leaf | undefined;
  const visit = (nodeId: string, parent: Matrix | null) => {
    const node = asset.nodes[nodeId];
    if (!node || node.hidden) return;
    const own = matrixOf(node.transform);
    const matrix = parent ? multiply(parent, own) : own;
    if (node.type === "group") {
      for (const child of node.children) visit(child, matrix);
      return;
    }
    // A line encloses nothing.
    if (node.type === "line") return;
    const segments = closed(transformSegments(shapeSegments(node), matrix));
    if (segments.length === 0) return;
    paint ??= node;
    outlines.push({ d: serializePath(segments), rule: ruleOf(node.fillRule) });
  };
  visit(id, null);
  const first = outlines[0];
  if (!first || !paint) return null;
  if (outlines.length === 1) return { outline: first, paint };
  return { outline: { d: pathData(combine(outlines, "union")), rule: FillRule.EvenOdd }, paint };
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

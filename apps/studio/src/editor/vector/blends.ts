/** Blends: made from chosen shapes, laid along a line, and turned into ordinary shapes. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import {
  blendCentre,
  bounds,
  frameAt,
  invert,
  lengthOf,
  MAX_BLEND_SHAPES,
  matrixOf,
  multiply,
  parsePath,
  serializePath,
  settledGradient,
  settledPaint,
  shapeSegments,
  shownChildren,
  toCubicSubpaths,
  transformSegments,
  translation,
} from "@rune/graphics";
import {
  childrenOf,
  groupNodes,
  isOpen,
  parentMatrix,
  parentOf,
  type Result,
  removeNodes,
  transformNodes,
} from "./model.ts";

type Group = Extract<VectorNode, { type: "group" }>;

export const blendOf = (asset: VectorAsset, ids: readonly string[]): Group | null => {
  const node = ids.length === 1 ? asset.nodes[ids[0] as string] : undefined;
  return node?.type === "group" && node.blend && !node.combine ? node : null;
};

export interface BlendParts {
  /** The shapes to blend, or the blend that is there already. */
  shapes: string[];
  blend: Group | null;
  /** A line in the selection that the blend can follow. */
  line: string | null;
}

/** What a selection offers for a blend. Null when it offers nothing. */
export function blendParts(asset: VectorAsset, ids: readonly string[]): BlendParts | null {
  const only = blendOf(asset, ids);
  if (only) return { shapes: only.children, blend: only, line: null };
  if (ids.length < 2) return null;
  const parent = parentOf(asset, ids[0] as string);
  const chosen = childrenOf(asset, parent).filter((id) => ids.includes(id));
  if (chosen.length !== ids.length) return null;
  const lines = chosen.filter((id) => {
    const node = asset.nodes[id];
    return node && node.type !== "group" && isOpen(node);
  });
  const blend = chosen.flatMap((id) => blendOf(asset, [id]) ?? [])[0] ?? null;
  const line = lines[0] ?? null;
  if (blend) {
    if (chosen.length !== 2 || !line || blend.children.length !== 2) return null;
    return { shapes: blend.children, blend, line };
  }
  // Two shapes and one line: the line is the way. Otherwise lines are shapes like any other.
  const way = chosen.length === 3 && lines.length === 1 ? line : null;
  const shapes = chosen.filter((id) => id !== way);
  if (shapes.length > MAX_BLEND_SHAPES || shapes.some((id) => !blendCentre(asset, id))) return null;
  return { shapes, blend: null, line: way };
}

export function makeBlend(asset: VectorAsset, parts: BlendParts, steps: number): Result {
  const id = createId("v");
  const { asset: grouped } = groupNodes(asset, parts.shapes, id);
  const next = withSteps(grouped, id, steps);
  return parts.line ? followLine(next, id, parts.line) : { asset: next, ids: [id] };
}

/** As many steps as leave a little air between shapes of this size, or a smooth run if they touch. */
export function goodSteps(asset: VectorAsset, parts: BlendParts): number {
  const boxes = parts.shapes.flatMap((id) => {
    const node = asset.nodes[id];
    return (node && bounds(node, asset)) ?? [];
  });
  const [a, b] = boxes;
  if (!a || !b) return 5;
  const line = parts.line ? asset.nodes[parts.line] : undefined;
  const way =
    line && line.type !== "group"
      ? lengthOf(shapeSegments(line))
      : Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
  const size = (Math.max(a.width, a.height) + Math.max(b.width, b.height)) / 2;
  const fit = Math.round(way / Math.max(size * 1.15, 1e-6)) - 1;
  return fit < 2 ? 8 : Math.min(40, fit);
}

export function withSteps(asset: VectorAsset, id: string, steps: number): VectorAsset {
  const node = asset.nodes[id];
  if (node?.type !== "group") return asset;
  return {
    ...asset,
    nodes: { ...asset.nodes, [id]: { ...node, blend: { ...node.blend, steps } } },
  };
}

/** Lays a blend along a line. The line is used up; the two shapes move to its ends. */
export function followLine(asset: VectorAsset, id: string, lineId: string): Result {
  const line = asset.nodes[lineId];
  const group = asset.nodes[id];
  const inverse = invert(multiply(parentMatrix(asset, id), matrixOf(group?.transform)));
  const same = { asset, ids: [id] };
  if (group?.type !== "group" || !group.blend || !inverse) return same;
  if (!line || line.type === "group") return same;
  const place = multiply(inverse, multiply(parentMatrix(asset, lineId), matrixOf(line.transform)));
  // Only the first part of a line with several can be followed.
  const all = transformSegments(shapeSegments(line), place);
  const second = all.findIndex((s, i) => i > 0 && s.type === "M");
  const spine = second > 0 ? all.slice(0, second) : all;
  let next = asset;
  const outer = multiply(parentMatrix(asset, id), matrixOf(group.transform));
  [0, 1].forEach((end) => {
    const child = group.children[end];
    const centre = child && blendCentre(asset, child);
    const at = frameAt(spine, end)?.point;
    if (!centre || !at) return;
    const move = translation(at.x - centre.x, at.y - centre.y);
    const m = multiply(outer, multiply(move, inverse));
    next = transformNodes(next, [child], m);
  });
  next = removeNodes(next, [lineId]);
  const placed = next.nodes[id] as Group;
  const blend = { ...group.blend, spine: serializePath(spine) };
  return {
    asset: { ...next, nodes: { ...next.nodes, [id]: { ...placed, blend } } },
    ids: [id],
  };
}

export function straightBlend(asset: VectorAsset, id: string): VectorAsset {
  const node = asset.nodes[id];
  if (node?.type !== "group" || !node.blend) return asset;
  const blend = { steps: node.blend.steps };
  return { ...asset, nodes: { ...asset.nodes, [id]: { ...node, blend } } };
}

/** The other way round: the shapes change places in the stack. */
export function reverseBlend(asset: VectorAsset, id: string): VectorAsset {
  const node = asset.nodes[id];
  if (node?.type !== "group" || !node.blend) return asset;
  const { spine } = node.blend;
  const blend = {
    ...node.blend,
    ...(spine && { spine: reversed(spine) }),
  };
  const children = [...node.children].reverse();
  return { ...asset, nodes: { ...asset.nodes, [id]: { ...node, children, blend } } };
}

/** Every step as a shape of its own, in an ordinary group. */
export function expandBlend(
  asset: VectorAsset,
  id: string,
  resolve: (token: string) => string | undefined,
): VectorAsset {
  const node = asset.nodes[id];
  if (node?.type !== "group" || !node.blend) return asset;
  const nodes: VectorAsset["nodes"] = { ...asset.nodes };
  const steps = shownChildren(node, asset).map((step) => {
    if (asset.nodes[step.id]) return step.id;
    const fresh = createId("v");
    nodes[fresh] = {
      ...step,
      id: fresh,
      ...(step.fill !== undefined && { fill: settledPaint(step.fill, resolve) }),
      ...(step.stroke !== undefined && { stroke: settledPaint(step.stroke, resolve) }),
      ...(step.fillGradient && { fillGradient: settledGradient(step.fillGradient, resolve) }),
    } as VectorNode;
    return fresh;
  });
  // Shapes that take no part, such as hidden ones, stay.
  const rest = node.children.filter((c) => !steps.includes(c));
  const { blend: _, ...plain } = node;
  nodes[id] = { ...plain, children: [...rest, ...steps] };
  return { ...asset, nodes };
}

function reversed(d: string): string {
  const curves = (toCubicSubpaths(parsePath(d))[0]?.curves ?? []).toReversed();
  const start = curves[0]?.[3];
  if (!start) return d;
  return serializePath([
    { type: "M", ...start },
    ...curves.map(
      ([to, p2, p1]) =>
        ({ type: "C", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, x: to.x, y: to.y }) as const,
    ),
  ]);
}

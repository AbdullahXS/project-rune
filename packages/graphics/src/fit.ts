/** Rewrites artwork for another frame size, so that outlines and corners keep their thickness. */
import type { VectorAsset, VectorNode } from "@rune/document";
import { toPathNode } from "./geometry.ts";
import { liveOf, scaleLive, withLive } from "./live.ts";
import { IDENTITY, isIdentity, type Matrix, matrixOf, multiply, scaling } from "./matrix.ts";
import { parsePath, serializePath, transformSegments } from "./path.ts";
import { swapSides } from "./stroke-profile.ts";

const upright = (m: Matrix) =>
  Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0;

/** One node with the matrix (and its own transform) worked into its geometry. */
export function bakeNode(
  node: Exclude<VectorNode, { type: "group" }>,
  matrix: Matrix,
  /** Stretch corners along with the shape instead of keeping their radius. */
  exact = false,
): Exclude<VectorNode, { type: "group" }> {
  const m = multiply(matrix, matrixOf(node.transform));
  const { transform: _, ...rest } = node;
  const plain = rest as Exclude<VectorNode, { type: "group" }>;
  if (isIdentity(m)) return plain;
  if (plain.strokeProfile && m[0] * m[3] - m[1] * m[2] < 0) {
    plain.strokeProfile = swapSides(plain.strokeProfile);
  }
  if (plain.type === "line") {
    const at = (x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const [x1, y1] = at(plain.x1, plain.y1) as [number, number];
    const [x2, y2] = at(plain.x2, plain.y2) as [number, number];
    return { ...plain, x1, y1, x2, y2 };
  }
  const live = liveOf(plain);
  if (live && upright(m) && !exact) {
    const next = scaleLive(live, m[0], m[3], m[0] * live.x + m[4], m[3] * live.y + m[5]);
    return withLive(plain, next) as typeof plain;
  }
  const { live: _live, ...path } = toPathNode(plain);
  return { ...path, d: serializePath(transformSegments(parsePath(path.d), m)) };
}

/** The asset drawn in a frame of the given size. Strokes and corner radii keep their size. */
export function fitAsset(
  asset: VectorAsset,
  width: number,
  height: number,
  exact = false,
): VectorAsset {
  const [x, y, w, h] = asset.viewBox;
  if (!(w > 0 && h > 0 && width > 0 && height > 0)) return asset;
  if (x === 0 && y === 0 && Math.abs(w - width) < 0.01 && Math.abs(h - height) < 0.01) return asset;
  const nodes: VectorAsset["nodes"] = { ...asset.nodes };
  const visit = (id: string, matrix: Matrix) => {
    const node = nodes[id];
    if (!node) return;
    if (node.type !== "group") {
      nodes[id] = bakeNode(node, matrix, exact);
      return;
    }
    const m = multiply(matrix, matrixOf(node.transform));
    const { transform: _, ...rest } = node;
    let next = rest as typeof node;
    if (node.combine) {
      const d = serializePath(transformSegments(parsePath(node.combine.d), m));
      next = { ...next, combine: { ...node.combine, d } };
    }
    if (node.blend?.spine) {
      const spine = serializePath(transformSegments(parsePath(node.blend.spine), m));
      next = { ...next, blend: { ...node.blend, spine } };
    }
    if (node.repeat) {
      const { repeat } = node;
      next = {
        ...next,
        repeat:
          repeat.kind === "grid"
            ? { ...repeat, gapX: repeat.gapX * m[0], gapY: repeat.gapY * m[3] }
            : { ...repeat, radius: repeat.radius * m[3] },
      };
    }
    nodes[id] = next;
    for (const child of node.children) visit(child, m);
  };
  const start = multiply(scaling(width / w, height / h), [1, 0, 0, 1, -x, -y]);
  for (const id of asset.rootIds) visit(id, isIdentity(start) ? IDENTITY : start);
  return { ...asset, nodes, viewBox: [0, 0, width, height] };
}

/**
 * A drawn shape for an element of a known size. Outlines keep their thickness when a shape is
 * stretched, so what is measured in outline widths (line ends, varying widths, dashes) has to as well.
 */
export function sizedShape(asset: VectorAsset, width: unknown, height: unknown): VectorAsset {
  if (asset.origin !== "drawn" || typeof width !== "number" || typeof height !== "number") {
    return asset;
  }
  const measured = Object.values(asset.nodes).some(
    (n) =>
      n.strokeDash || n.strokeStart || n.strokeEnd || n.strokeTaper || n.strokeProfile || n.brush,
  );
  return measured ? fitAsset(asset, width, height, true) : asset;
}

/**
 * The asset exactly as it shows in a box of this size. Drawn shapes stretch with their box while
 * their outline keeps its thickness; everything else scales as a whole and is returned unchanged.
 */
export const drawnAt = (asset: VectorAsset, width: number, height: number): VectorAsset =>
  asset.origin === "drawn"
    ? { ...fitAsset(asset, width, height, true), origin: "generated" }
    : asset;

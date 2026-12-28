/** A drawing as nothing but filled outlines: for motifs, solids and everything else without strokes. */
import type { Motif, VectorAsset, VectorNode } from "@rune/document";
import { settledGradient, settledPaint, shownChildren } from "./blend.ts";
import { type BrushPart, brushParts } from "./brush.ts";
import { combinedPath, copyMatrices, copyOpacity, shapeSegments, unionRects } from "./geometry.ts";
import { IDENTITY, type Matrix, matrixOf, multiply, translation } from "./matrix.ts";
import { parsePath, serializePath, transformSegments } from "./path.ts";
import { dashSegments, flattenPath, lineEndsPath, strokeOutline } from "./path-tools.ts";
import type { Paint } from "./shapes.ts";
import { strokePath } from "./varying-stroke.ts";

type Leaf = Exclude<VectorNode, { type: "group" }>;

export interface FlatPiece {
  /** The shape it comes from. */
  id: string;
  d: string;
  fill: Paint;
  fillGradient?: VectorNode["fillGradient"];
  fillRule: "nonzero" | "evenodd";
  opacity: number;
}

/** What the line of a shape paints, as filled outlines in the shape's own coordinates. */
export function linePieces(node: Leaf): BrushPart[] {
  const width = node.strokeWidth ?? 1;
  if (node.stroke === undefined || node.stroke === "none" || !(width > 0)) return [];
  const brushed = brushParts(node);
  if (brushed) return brushed.map((p) => ({ ...p, fill: p.fill ?? node.stroke }));
  const segments = shapeSegments(node);
  const d =
    strokePath(node) ??
    serializePath(
      strokeOutline(node.strokeDash ? dashSegments(segments, node.strokeDash) : segments, {
        width,
        cap: node.strokeLinecap ?? "round",
        join: node.strokeLinejoin ?? "round",
      }),
    );
  const all = d + (lineEndsPath(node) ?? "");
  return all ? [{ d: all, fill: node.stroke, fillRule: "nonzero" }] : [];
}

/** Everything the given nodes show, bottom first, in the coordinates of their parent. */
export function flatPieces(
  asset: VectorAsset,
  ids: readonly string[] = asset.rootIds,
): FlatPiece[] {
  const nodes = Object.values(asset.nodes);
  const own = asset.origin !== "imported";
  // The same defaults as the SVG that is written for it.
  const cap = own && nodes.every((n) => n.strokeLinecap === undefined) ? "round" : "butt";
  const join = own && nodes.every((n) => n.strokeLinejoin === undefined) ? "round" : "miter";
  const out: FlatPiece[] = [];
  type Up = Pick<
    VectorNode,
    "fill" | "stroke" | "strokeWidth" | "strokeLinecap" | "strokeLinejoin" | "fillRule"
  >;
  const visit = (
    stored: VectorNode | undefined,
    parent: Matrix,
    up: Up,
    fade: number,
    depth: number,
  ) => {
    if (!stored || stored.hidden || depth > 64) return;
    const node = stored.type === "group" && stored.combine ? combinedPath(stored) : stored;
    const matrix = multiply(parent, matrixOf(node.transform));
    const opacity = fade * (node.opacity ?? 1);
    if (opacity <= 0) return;
    const look: Up = {
      fill: node.fill ?? up.fill,
      stroke: node.stroke ?? up.stroke,
      strokeWidth: node.strokeWidth ?? up.strokeWidth,
      strokeLinecap: node.strokeLinecap ?? up.strokeLinecap,
      strokeLinejoin: node.strokeLinejoin ?? up.strokeLinejoin,
      fillRule: node.fillRule ?? up.fillRule,
    };
    if (node.type === "group") {
      const copies = copyMatrices(node, asset);
      copies.forEach((copy, i) => {
        const placed = multiply(matrix, copy);
        const faded = opacity * copyOpacity(node, i, copies.length);
        for (const child of shownChildren(node, asset))
          visit(child, placed, look, faded, depth + 1);
      });
      return;
    }
    const put = (part: BrushPart) => {
      if (!part.d || part.fill === "none") return;
      out.push({
        id: node.id,
        d: serializePath(transformSegments(parsePath(part.d), matrix)),
        fill: part.fill ?? "#000000",
        ...(part.fillGradient && { fillGradient: part.fillGradient }),
        fillRule: part.fillRule,
        opacity: opacity * (part.opacity ?? 1),
      });
    };
    // Without a fill of its own a shape is black, as in SVG. A line encloses nothing.
    if (node.type !== "line" && (node.fillGradient || look.fill !== "none")) {
      put({
        d: serializePath(shapeSegments(node)),
        fill: look.fill === "none" ? undefined : look.fill,
        fillGradient: node.fillGradient,
        fillRule: look.fillRule ?? "nonzero",
      });
    }
    const line = {
      ...node,
      stroke: look.stroke,
      strokeWidth: look.strokeWidth,
      strokeLinecap: look.strokeLinecap,
      strokeLinejoin: look.strokeLinejoin,
    } as Leaf;
    for (const part of linePieces(line)) put(part);
  };
  const start: Up = { strokeLinecap: cap, strokeLinejoin: join };
  for (const id of ids) visit(asset.nodes[id], IDENTITY, start, 1, 0);
  return out;
}

/** The given nodes as something a brush can repeat. Null when empty or too detailed. */
export function motifFrom(
  asset: VectorAsset,
  ids?: readonly string[],
  /** The value of a brand colour, for colours mixed from it. */
  resolve?: (token: string) => string | undefined,
): Motif | null {
  const pieces = flatPieces(asset, ids);
  const box = unionRects(
    pieces.flatMap((p) =>
      flattenPath(parsePath(p.d), 12).map(({ points }) => {
        let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const q of points) {
          x = Math.min(x, q.x);
          y = Math.min(y, q.y);
          right = Math.max(right, q.x);
          bottom = Math.max(bottom, q.y);
        }
        return { x, y, width: right - x, height: bottom - y };
      }),
    ),
  );
  if (!box || box.width < 1e-3 || box.height < 1e-3 || pieces.length > 40) return null;
  const parts = pieces.map((p) => ({
    d: serializePath(transformSegments(parsePath(p.d), translation(-box.x, -box.y))),
    fill: settledPaint(p.fill, resolve),
    ...(p.fillGradient && { fillGradient: settledGradient(p.fillGradient, resolve) }),
    ...(p.fillRule === "evenodd" && { fillRule: p.fillRule }),
    ...(p.opacity < 1 && { opacity: p.opacity }),
  }));
  if (parts.some((p) => p.d.length > 20000)) return null;
  return { width: box.width, height: box.height, parts };
}

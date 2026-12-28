/** Turns what is worked out while drawing into ordinary shapes that can be edited one by one. */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import { linePieces } from "@rune/graphics";

/**
 * The line of a shape as filled shapes of its own, in a group that takes the shape's place. A
 * filled shape stays below them without its line.
 */
export function expandLine(
  asset: VectorAsset,
  id: string,
  newId: () => string = () => createId("v"),
): VectorAsset {
  const node = asset.nodes[id];
  if (!node || node.type === "group") return asset;
  const pieces = linePieces(node);
  if (pieces.length === 0) return asset;
  const nodes: VectorAsset["nodes"] = { ...asset.nodes };
  const children: string[] = [];
  const put = (child: Record<string, unknown>) => {
    const fresh = newId();
    nodes[fresh] = { ...child, id: fresh } as VectorNode;
    children.push(fresh);
  };
  const { name, hidden, opacity, transform, ...shape } = node;
  if (node.type !== "line" && (node.fillGradient || node.fill !== "none")) {
    const {
      strokeWidth: _w,
      strokeDash: _d,
      strokeProfile: _p,
      strokeTaper: _t,
      strokeStart: _s,
      strokeEnd: _e,
      strokeEndSize: _z,
      brush: _b,
      ...plain
    } = shape;
    put({ ...plain, stroke: "none" });
  }
  for (const piece of pieces) {
    put({
      type: "path",
      d: piece.d,
      fill: piece.fill ?? "#000000",
      ...(piece.fillGradient && { fillGradient: piece.fillGradient }),
      ...(piece.fillRule === "evenodd" && { fillRule: "evenodd" }),
      ...(piece.opacity !== undefined && { opacity: piece.opacity }),
    });
  }
  nodes[id] = {
    id,
    type: "group",
    children,
    ...(name && { name }),
    ...(hidden && { hidden }),
    ...(opacity !== undefined && { opacity }),
    ...(transform && { transform }),
  };
  return { ...asset, nodes };
}

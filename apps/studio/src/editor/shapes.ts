import { createId, type VectorAsset } from "@rune/document";

export type ShapeKind = "rectangle" | "ellipse" | "line";

/** A drawn shape as an ordinary vector asset, so it can be recoloured and edited later. */
export function shapeAsset(kind: ShapeKind, accent: string): VectorAsset {
  const id = createId("v");
  const paint = { token: `color.${accent}` };
  const node =
    kind === "rectangle"
      ? { id, type: "rect" as const, x: 0, y: 0, width: 100, height: 100, fill: paint }
      : kind === "ellipse"
        ? { id, type: "ellipse" as const, cx: 50, cy: 50, rx: 50, ry: 50, fill: paint }
        : {
            id,
            type: "line" as const,
            x1: 0,
            y1: 10,
            x2: 100,
            y2: 10,
            stroke: paint,
            strokeWidth: 2,
          };
  return {
    id: createId("a"),
    kind: "vector",
    name: kind === "rectangle" ? "Rectangle" : kind === "ellipse" ? "Ellipse" : "Line",
    viewBox: kind === "line" ? [0, 0, 100, 20] : [0, 0, 100, 100],
    nodes: { [id]: node },
    rootIds: [id],
    origin: "drawn",
  };
}

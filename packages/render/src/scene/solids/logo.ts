import type { RuneDocument, Vec2, VectorAsset } from "@rune/document";
import {
  applyMatrix,
  IDENTITY,
  type Matrix,
  matrixOf,
  multiply,
  shapeSegments,
} from "@rune/graphics";
import { type Rgba, resolveColor } from "@rune/motion";
import { flatten, merge, type Ring, strokeArea, subtract } from "./outline.ts";

export interface LogoPart {
  color: Rgba;
  area: Ring[];
}

/**
 * A drawing as areas of one colour, its middle at 0,0 and y up. What is covered in the drawing is
 * cut away, so the fronts never fight for the same place. A gradient becomes its middle colour.
 */
export function logoParts(doc: RuneDocument, asset: VectorAsset, colored: boolean): LogoPart[] {
  const [vx, vy, vw, vh] = asset.viewBox;
  const painted: LogoPart[] = [];
  const paint = (
    value: unknown,
    gradient: { stops: { color: unknown; at: number }[] } | undefined,
  ) => {
    if (gradient?.stops.length) {
      const by = (s: { at: number }) => Math.abs(s.at - 0.5);
      return resolveColor(doc, [...gradient.stops].sort((a, b) => by(a) - by(b))[0]?.color);
    }
    return value === undefined || value === "none" ? null : resolveColor(doc, value);
  };
  const add = (color: Rgba | null, area: Ring[]) => {
    if (color && color[3] > 0.01 && area.length) painted.push({ color, area });
  };
  const visit = (id: string, parent: Matrix) => {
    const node = asset.nodes[id];
    if (!node || node.hidden || node.opacity === 0) return;
    const matrix = multiply(parent, matrixOf(node.transform));
    if (node.type === "group") {
      for (const child of node.children) visit(child, matrix);
      return;
    }
    const place = (x: number, y: number): Vec2 => {
      const p = applyMatrix(matrix, { x, y });
      return [p.x - vx - vw / 2, vy + vh / 2 - p.y];
    };
    const flats = flatten(shapeSegments(node), place);
    // Without a fill of its own a shape is black, as in SVG. A line encloses nothing.
    if (node.type !== "line") {
      const rings = flats.map((f) => f.points);
      add(paint(node.fill ?? "#000000", node.fillGradient), merge(rings, node.fillRule));
    }
    const zoom = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
    const width = (node.strokeWidth ?? 1) * zoom;
    const { strokeLinecap = "butt", strokeLinejoin = "miter" } = node;
    add(paint(node.stroke, undefined), strokeArea(flats, width, strokeLinecap, strokeLinejoin));
  };
  for (const id of asset.rootIds) visit(id, IDENTITY);
  if (!colored) {
    const area = merge(painted.flatMap((p) => p.area));
    return area.length ? [{ color: [1, 1, 1, 1], area }] : [];
  }
  const parts: LogoPart[] = [];
  let above: Ring[] = [];
  for (const { color, area } of painted.reverse()) {
    const seen = subtract(area, above);
    above = merge([...above, ...area]);
    if (!seen.length) continue;
    const same = parts.find((p) => p.color.every((v, i) => v === color[i]));
    if (same) same.area = merge([...same.area, ...seen]);
    else parts.push({ color, area: seen });
  }
  return parts;
}

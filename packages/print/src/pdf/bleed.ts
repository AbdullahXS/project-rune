/**
 * Bleed is paint beyond the cut, so that a blade that lands a little off leaves no white edge.
 * A design stops at its edges, so what reaches an edge is carried on past it.
 */
import type { Item, PathOp } from "./scene.ts";

const TOUCH = 0.75;

/** The box of a path that is an upright rectangle, or null. */
export function asRect(path: readonly PathOp[]) {
  const points = path.flatMap((op): [number, number][] =>
    op[0] === "M" || op[0] === "L" ? [[op[1], op[2]]] : [],
  );
  if (path.some((op) => op[0] === "C") || points.length < 4 || points.length > 5) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const corner = ([x, y]: [number, number]) =>
    (Math.abs(x - x0) < 0.01 || Math.abs(x - x1) < 0.01) &&
    (Math.abs(y - y0) < 0.01 || Math.abs(y - y1) < 0.01);
  return points.every(corner) ? { x0, y0, x1, y1 } : null;
}

export function extendToBleed(
  items: readonly Item[],
  width: number,
  height: number,
  bleed: number,
): Item[] {
  if (bleed <= 0) return [...items];
  const out = (v: number, edge: number, sign: -1 | 1) =>
    // What already reaches further than the bleed stays where it is.
    sign < 0
      ? v <= TOUCH
        ? Math.min(v, -bleed)
        : v
      : v >= edge - TOUCH
        ? Math.max(v, edge + bleed)
        : v;
  const stretch = (path: PathOp[]): PathOp[] => {
    const box = asRect(path);
    if (!box) return path;
    const x0 = out(box.x0, width, -1);
    const y0 = out(box.y0, height, -1);
    const x1 = out(box.x1, width, 1);
    const y1 = out(box.y1, height, 1);
    return path.map((op): PathOp => {
      if (op[0] !== "M" && op[0] !== "L") return op;
      return [
        op[0],
        Math.abs(op[1] - box.x0) < 0.01 ? x0 : x1,
        Math.abs(op[2] - box.y0) < 0.01 ? y0 : y1,
      ];
    });
  };
  return items.map((item): Item => {
    if (item.type === "path") {
      // A gradient keeps its own coordinates, and its end colours run on by themselves.
      return { ...item, path: stretch(item.path) };
    }
    if (item.type === "group") {
      // Moved or turned groups no longer speak in page coordinates.
      if (item.matrix) return item;
      return {
        ...item,
        ...(item.clip && { clip: { ...item.clip, path: stretch(item.clip.path) } }),
        items: extendToBleed(item.items, width, height, bleed),
      };
    }
    if (item.type === "image") {
      const x0 = out(item.x, width, -1);
      const y0 = out(item.y, height, -1);
      const x1 = out(item.x + item.width, width, 1);
      const y1 = out(item.y + item.height, height, 1);
      if (
        x0 === item.x &&
        y0 === item.y &&
        x1 === item.x + item.width &&
        y1 === item.y + item.height
      )
        return item;
      // A picture grows about its middle and keeps its shape; the page cuts what is over.
      const k = Math.max((x1 - x0) / item.width, (y1 - y0) / item.height);
      const w = item.width * k;
      const h = item.height * k;
      return { ...item, x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, width: w, height: h };
    }
    return item;
  });
}

import type { Gradient, RuneDocument, Vec2, VectorAsset } from "@rune/document";
import {
  applyMatrix,
  flatPieces,
  IDENTITY,
  invert,
  isMixed,
  localBox,
  type Matrix,
  matrixOf,
  multiply,
  parsePath,
  type Rect,
  shapeSegments,
  strokePath,
  toCubicSubpaths,
} from "@rune/graphics";
import { type Rgba, resolveColor } from "@rune/motion";
import { flatten, intersect, merge, type Ring, strokeArea, subtract } from "./outline.ts";
import { gradientPaint, type Paint, stacked, type Wash, washOf } from "./wash.ts";

export interface LogoPart {
  /** Its colour, or the middle one of what changes. */
  color: Rgba;
  area: Ring[];
  wash?: Wash;
}

/** Length that one repeat of a texture covers on a drawing. */
export const unitOf = ({ viewBox }: VectorAsset) => Math.max(viewBox[2], viewBox[3], 1e-3);

/** See-through paint divides what is below it. A drawing with more pieces than this covers it. */
const MOST = 200;

/**
 * A drawing as areas of one paint, its middle at 0,0 and y up. What is covered in the drawing is
 * cut away, so the fronts never fight for the same place; what shows through is mixed in.
 */
export function logoParts(doc: RuneDocument, asset: VectorAsset, colored: boolean): LogoPart[] {
  const [vx, vy, vw, vh] = asset.viewBox;
  const painted: { paint: Paint; area: Ring[] }[] = [];
  const paint = (
    value: unknown,
    /** With where it runs and the way there from places of the solid. */
    gradient?: { of: Gradient | undefined; box: Rect | null; back: Matrix | null },
  ): Paint | null => {
    if (gradient?.of && gradient.box && gradient.back) {
      return gradientPaint(gradient.of, gradient.box, gradient.back, (c) => resolveColor(doc, c));
    }
    if (isMixed(value)) {
      const [a, b] = [resolveColor(doc, value.mix.from), resolveColor(doc, value.mix.to)];
      const color = a.map((v, i) => v + ((b[i] ?? v) - v) * value.mix.by) as unknown as Rgba;
      return { color, clear: color[3] < 0.999 };
    }
    if (value === undefined || value === "none") return null;
    const color = resolveColor(doc, value);
    return { color, clear: color[3] < 0.999 };
  };
  const add = (paint: Paint | null, area: Ring[]) => {
    if (paint && (paint.at || paint.color[3] > 0.01) && area.length) painted.push({ paint, area });
  };
  /** Copies, combined shapes, blends and brushes only exist as what they paint. */
  const derived = Object.values(asset.nodes).some(
    (n) => n.brush || (n.type === "group" && (n.repeat || n.combine || n.blend)),
  );
  if (derived) {
    const place = (x: number, y: number): Vec2 => [x - vx - vw / 2, vy + vh / 2 - y];
    const toDrawing: Matrix = [1, 0, 0, -1, vx + vw / 2, vy + vh / 2];
    for (const piece of flatPieces(asset)) {
      const segments = parsePath(piece.d);
      const rings = flatten(segments, place).map((f) => f.points);
      const node = asset.nodes[piece.id];
      // A turned copy turns its gradient with it.
      const moved = node && node.type !== "group" && movedBy(shapeSegments(node), segments);
      const home = moved ? invert(moved) : null;
      const gradient = {
        of: piece.fillGradient,
        box: node && home ? localBox(node, asset) : boxOf(segments),
        back: home ? multiply(home, toDrawing) : toDrawing,
      };
      add(paint(piece.fill, gradient), merge(rings, piece.fillRule));
    }
  }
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
      const home = invert(matrix);
      const back = home && multiply(home, [1, 0, 0, -1, vx + vw / 2, vy + vh / 2]);
      const gradient = { of: node.fillGradient, box: localBox(node, asset), back };
      add(paint(node.fill ?? "#000000", gradient), merge(rings, node.fillRule));
    }
    const zoom = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
    const width = (node.strokeWidth ?? 1) * zoom;
    const { strokeLinecap = "butt", strokeLinejoin = "miter" } = node;
    const line = strokePath(node);
    add(
      paint(node.stroke),
      line
        ? merge(flatten(parsePath(line), place).map((f) => f.points))
        : strokeArea(flats, width, strokeLinecap, strokeLinejoin),
    );
  };
  if (!derived) for (const id of asset.rootIds) visit(id, IDENTITY);
  if (!colored) {
    const area = merge(painted.flatMap((p) => p.area));
    return area.length ? [{ color: [1, 1, 1, 1], area }] : [];
  }
  return regions(painted).map(({ paints, area }) => {
    const paint = stacked(paints);
    const wash = washOf(paint, area, unitOf(asset));
    return { color: paint.color, area, ...(wash && { wash }) };
  });
}

/** The painted areas without overlaps, each with everything that shows there, lowest first. */
function regions(painted: { paint: Paint; area: Ring[] }[]) {
  let found: { paints: Paint[]; area: Ring[] }[] = [];
  for (const { paint, area } of painted) {
    const next: typeof found = [];
    let open = area;
    const through = paint.clear && found.length < MOST;
    for (const region of found) {
      const rest = subtract(region.area, area);
      if (rest.length) next.push({ ...region, area: rest });
      if (!through) continue;
      const shared = intersect(region.area, area);
      if (!shared.length) continue;
      open = subtract(open, region.area);
      next.push({ paints: [...region.paints, paint], area: shared });
    }
    if (open.length) {
      // The same colour in several shapes is one body.
      const same = next.find(
        (r) => !paint.at && r.paints.length === 1 && alike(r.paints[0], paint),
      );
      if (same) same.area = merge([...same.area, ...open]);
      else next.push({ paints: [paint], area: open });
    }
    found = next;
  }
  // The topmost first, as the pieces have always been drawn.
  return found.reverse();
}

const alike = (a: Paint | undefined, b: Paint) =>
  a !== undefined && !a.at && a.color.every((v, i) => v === b.color[i]);

/** The box of an outline; null when there is no area to span. */
function boxOf(segments: Parameters<typeof flatten>[0]): Rect | null {
  const points = flatten(segments, (x, y) => [x, y]).flatMap((f) => f.points);
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const low = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity);
  const high = (list: number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity);
  const [x, y] = [low(xs), low(ys)];
  const [width, height] = [high(xs) - x, high(ys) - y];
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The movement that leads from one outline to another of the same shape; null when it is not. */
function movedBy(
  from: Parameters<typeof flatten>[0],
  to: Parameters<typeof flatten>[0],
): Matrix | null {
  const ends = (segments: typeof from) =>
    toCubicSubpaths(segments).flatMap(({ curves }) => curves.map((c) => c[0]));
  const [a, b] = [ends(from), ends(to)];
  const [o, p] = [a[0], b[0]];
  if (!o || !p || a.length !== b.length) return null;
  // The three points that span the most.
  let best: [number, number, number] = [0, 0, 0];
  for (let i = 1; i < a.length; i++) {
    for (let j = i + 1; j < Math.min(a.length, i + 40); j++) {
      const [q, r] = [a[i], a[j]] as [typeof o, typeof o];
      const size = (q.x - o.x) * (r.y - o.y) - (q.y - o.y) * (r.x - o.x);
      if (Math.abs(size) > Math.abs(best[2])) best = [i, j, size];
    }
  }
  const [i, j, size] = best;
  if (Math.abs(size) < 1e-6) return null;
  const [q, r, s, t] = [a[i], a[j], b[i], b[j]] as [typeof o, typeof o, typeof o, typeof o];
  const [ax, ay, bx, by] = [q.x - o.x, q.y - o.y, r.x - o.x, r.y - o.y];
  const [cx, cy, dx, dy] = [s.x - p.x, s.y - p.y, t.x - p.x, t.y - p.y];
  const [xx, xy] = [(cx * by - dx * ay) / size, (cy * by - dy * ay) / size];
  const [yx, yy] = [(dx * ax - cx * bx) / size, (dy * ax - cy * bx) / size];
  const m: Matrix = [xx, xy, yx, yy, p.x - xx * o.x - yx * o.y, p.y - xy * o.x - yy * o.y];
  const near = a.every((point, k) => {
    const end = b[k] as typeof o;
    const x = m[0] * point.x + m[2] * point.y + m[4];
    const y = m[1] * point.x + m[3] * point.y + m[5];
    return Math.hypot(x - end.x, y - end.y) < 0.05;
  });
  return near ? m : null;
}

/** Selections drawn by hand, as coverage from 0 to 255. */
import {
  blank,
  fromPixels,
  intersect,
  isEmpty,
  outward,
  type Rect,
  type Surface,
} from "../surface.ts";
import type { Point } from "../transform.ts";

const LINES = 8;

/** Fills a closed outline (even-odd). Edges are soft unless `hard`. */
export function polygon(points: readonly Point[], within: Rect, hard = false): Surface {
  if (points.length < 3) return blank(1);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const box = intersect(
    outward({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }),
    within,
  );
  if (isEmpty(box)) return blank(1);
  const { width, height } = box;
  const out = new Uint8ClampedArray(width * height);
  const row = new Float32Array(width + 1);
  const edges = points
    .map((a, i) => [a, points[(i + 1) % points.length] as Point] as const)
    .filter(([a, b]) => a.y !== b.y)
    .map(([a, b]) => (a.y < b.y ? { a, b } : { a: b, b: a }));
  for (let r = 0; r < height; r++) {
    row.fill(0);
    const top = box.y + r;
    const near = edges.filter((e) => e.b.y > top && e.a.y < top + 1);
    if (!near.length) continue;
    for (let s = 0; s < LINES; s++) {
      const at = top + (s + 0.5) / LINES;
      const cuts: number[] = [];
      for (const { a, b } of near) {
        if (a.y <= at && b.y > at)
          cuts.push(a.x + ((b.x - a.x) * (at - a.y)) / (b.y - a.y) - box.x);
      }
      cuts.sort((p, q) => p - q);
      for (let i = 0; i + 1 < cuts.length; i += 2) {
        const from = Math.max(0, cuts[i] as number);
        const to = Math.min(width, cuts[i + 1] as number);
        if (to <= from) continue;
        const first = Math.floor(from);
        const last = Math.min(width - 1, Math.floor(to));
        if (first === last) row[first] = (row[first] as number) + to - from;
        else {
          row[first] = (row[first] as number) + first + 1 - from;
          for (let c = first + 1; c < last; c++) row[c] = (row[c] as number) + 1;
          row[last] = (row[last] as number) + to - last;
        }
      }
    }
    for (let c = 0; c < width; c++) {
      const v = (row[c] as number) / LINES;
      out[r * width + c] = hard ? (v >= 0.5 ? 255 : 0) : v * 255;
    }
  }
  return fromPixels(out, box, 1);
}

export function rectangle(r: Rect, within: Rect): Surface {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  const box = intersect(
    { x, y, width: Math.round(r.x + r.width) - x, height: Math.round(r.y + r.height) - y },
    within,
  );
  if (isEmpty(box)) return blank(1);
  return fromPixels(new Uint8ClampedArray(box.width * box.height).fill(255), box, 1);
}

export function ellipse(r: Rect, within: Rect): Surface {
  const n = Math.max(48, Math.min(1440, Math.ceil(Math.max(r.width, r.height) * 1.2)));
  return polygon(
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI;
      return {
        x: r.x + (r.width / 2) * (1 + Math.cos(a)),
        y: r.y + (r.height / 2) * (1 + Math.sin(a)),
      };
    }),
    within,
  );
}

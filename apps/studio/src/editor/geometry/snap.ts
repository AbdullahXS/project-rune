import type { Rect } from "./rect.ts";

export const SNAP_DISTANCE = 6;

/** Lines something can snap to: `x` are vertical lines, `y` horizontal ones. */
export interface SnapLines {
  x: number[];
  y: number[];
}

export const rectLines = (r: Rect): SnapLines => ({
  x: [r.x, r.x + r.w / 2, r.x + r.w],
  y: [r.y, r.y + r.h / 2, r.y + r.h],
});

/** Lines from sibling boxes, the page (edges and centre) and ruler guides. */
export function snapTargets(
  siblings: readonly Rect[],
  page: Rect,
  guides: SnapLines = { x: [], y: [] },
): SnapLines {
  const all = [page, ...siblings].map(rectLines);
  return {
    x: [...all.flatMap((l) => l.x), ...guides.x],
    y: [...all.flatMap((l) => l.y), ...guides.y],
  };
}

/** Smallest shift that puts one of `points` onto one of `lines`, within `distance`. */
export function snapAxis(
  points: readonly number[],
  lines: readonly number[],
  distance = SNAP_DISTANCE,
): { delta: number; line: number | null } {
  let delta = 0;
  let line: number | null = null;
  let best = distance;
  for (const p of points) {
    for (const l of lines) {
      const d = Math.abs(l - p);
      if (d <= best && (line === null || d < Math.abs(delta))) {
        best = d;
        delta = l - p;
        line = l;
      }
    }
  }
  return { delta, line };
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** The lines that were snapped to, for drawing. */
  lines: SnapLines;
}

export function snapRect(rect: Rect, targets: SnapLines, distance = SNAP_DISTANCE): SnapResult {
  const own = rectLines(rect);
  const x = snapAxis(own.x, targets.x, distance);
  const y = snapAxis(own.y, targets.y, distance);
  return {
    dx: x.delta,
    dy: y.delta,
    lines: { x: x.line === null ? [] : [x.line], y: y.line === null ? [] : [y.line] },
  };
}

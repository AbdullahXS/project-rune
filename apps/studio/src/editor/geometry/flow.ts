import type { Point, Rect } from "./rect.ts";

export interface Insertion {
  /** Position among the children given (the dragged ones already removed). */
  index: number;
  /** Indicator bar to draw. */
  bar: Rect;
}

/** Where a dragged element lands among flow siblings laid out in a row or a column. */
export function insertionAt(
  point: Point,
  children: readonly Rect[],
  container: Rect,
  row: boolean,
): Insertion {
  let index = children.length;
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    const before = row
      ? point.y < c.y || (point.y <= c.y + c.h && point.x < c.x + c.w / 2)
      : point.y < c.y + c.h / 2;
    if (before) {
      index = i;
      break;
    }
  }
  const next = children[index];
  const prev = children[index - 1];
  const ref = next ?? prev;
  if (row) {
    const x = next ? next.x - 1 : prev ? prev.x + prev.w - 1 : container.x;
    return { index, bar: { x, y: ref?.y ?? container.y, w: 2, h: ref?.h ?? container.h } };
  }
  const y = next ? next.y - 1 : prev ? prev.y + prev.h - 1 : container.y;
  return { index, bar: { x: ref?.x ?? container.x, y, w: ref?.w ?? container.w, h: 2 } };
}

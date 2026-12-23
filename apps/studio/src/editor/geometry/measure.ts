/** The distances between two boxes, or from a box to the sides of the one around it. */
import type { LayoutGrid } from "@rune/document";
import type { Rect } from "./rect.ts";

export interface Distance {
  axis: "x" | "y";
  /** Start of the line in page coordinates, and its length. */
  x: number;
  y: number;
  length: number;
}

export function distances(a: Rect, b: Rect): Distance[] {
  const out: Distance[] = [];
  const midX = a.x + a.w / 2;
  const midY = a.y + a.h / 2;
  const line = (axis: "x" | "y", from: number, to: number) => {
    const length = Math.abs(to - from);
    if (length < 0.5) return;
    const start = Math.min(from, to);
    out.push({
      axis,
      length,
      x: axis === "x" ? start : midX,
      y: axis === "y" ? start : midY,
    });
  };
  // One axis: the gap when apart, both insets when one contains the other.
  const side = (axis: "x" | "y", a0: number, a1: number, b0: number, b1: number) => {
    if (b0 >= a1) line(axis, a1, b0);
    else if (b1 <= a0) line(axis, b1, a0);
    else {
      line(axis, b0, a0);
      line(axis, a1, b1);
    }
  };
  side("x", a.x, a.x + a.w, b.x, b.x + b.w);
  side("y", a.y, a.y + a.h, b.y, b.y + b.h);
  return out;
}

/** Columns of a layout grid suited to the frame's width. */
export function gridFor(width: number): LayoutGrid {
  if (width >= 1000) return { columns: 12, gutter: 24, margin: 64 };
  if (width >= 600) return { columns: 8, gutter: 16, margin: 32 };
  return { columns: 4, gutter: 12, margin: 16 };
}

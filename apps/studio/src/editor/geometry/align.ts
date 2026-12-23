import { type Rect, union } from "./rect.ts";

export const ALIGN_MODES = ["left", "centre", "right", "top", "middle", "bottom"] as const;
export type AlignMode = (typeof ALIGN_MODES)[number];

export interface Delta {
  dx: number;
  dy: number;
}

/** Moves needed to align each rect. A single rect aligns to `container`, several to each other. */
export function align(rects: readonly Rect[], mode: AlignMode, container: Rect): Delta[] {
  const box = rects.length > 1 ? union(rects) : container;
  return rects.map((r) => {
    switch (mode) {
      case "left":
        return { dx: box.x - r.x, dy: 0 };
      case "centre":
        return { dx: box.x + (box.w - r.w) / 2 - r.x, dy: 0 };
      case "right":
        return { dx: box.x + box.w - r.w - r.x, dy: 0 };
      case "top":
        return { dx: 0, dy: box.y - r.y };
      case "middle":
        return { dx: 0, dy: box.y + (box.h - r.h) / 2 - r.y };
      default:
        return { dx: 0, dy: box.y + box.h - r.h - r.y };
    }
  });
}

/** Equal gaps between neighbours; the two outermost stay put. Needs three or more rects. */
export function distribute(rects: readonly Rect[], axis: "x" | "y"): Delta[] {
  const out: Delta[] = rects.map(() => ({ dx: 0, dy: 0 }));
  if (rects.length < 3) return out;
  const size = axis === "x" ? "w" : "h";
  const order = rects.map((_, i) => i).sort((a, b) => rects[a]![axis] - rects[b]![axis]);
  const first = rects[order[0]!]!;
  const last = rects[order.at(-1)!]!;
  const span = last[axis] + last[size] - first[axis];
  const gap = (span - rects.reduce((sum, r) => sum + r[size], 0)) / (rects.length - 1);
  let at = first[axis];
  for (const i of order) {
    const delta = at - rects[i]![axis];
    out[i] = axis === "x" ? { dx: delta, dy: 0 } : { dx: 0, dy: delta };
    at += rects[i]![size] + gap;
  }
  return out;
}

import { type Rect, unionRects } from "./geometry.ts";

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** Align rects to `reference` (default: their own union). Returns new rects in input order. */
export function alignRects<R extends Rect>(
  rects: readonly R[],
  mode: AlignMode,
  reference?: Rect,
): R[] {
  const box = reference ?? unionRects(rects);
  if (!box) return [];
  return rects.map((r) => {
    switch (mode) {
      case "left":
        return { ...r, x: box.x };
      case "center":
        return { ...r, x: box.x + (box.width - r.width) / 2 };
      case "right":
        return { ...r, x: box.x + box.width - r.width };
      case "top":
        return { ...r, y: box.y };
      case "middle":
        return { ...r, y: box.y + (box.height - r.height) / 2 };
      case "bottom":
        return { ...r, y: box.y + box.height - r.height };
    }
    return r;
  });
}

/** Equal gaps between neighbours; the outermost two stay put. Returns new rects in input order. */
export function distributeRects<R extends Rect>(
  rects: readonly R[],
  axis: "horizontal" | "vertical",
): R[] {
  if (rects.length < 3) return [...rects];
  const pos = axis === "horizontal" ? "x" : "y";
  const size = axis === "horizontal" ? "width" : "height";
  const order = rects.map((_, i) => i).sort((a, b) => (rects[a] as R)[pos] - (rects[b] as R)[pos]);
  const first = rects[order[0] as number] as R;
  const end = Math.max(...rects.map((r) => r[pos] + r[size]));
  const total = rects.reduce((sum, r) => sum + r[size], 0);
  const gap = (end - first[pos] - total) / (rects.length - 1);
  const out = [...rects];
  let cursor = first[pos];
  for (const i of order) {
    const r = rects[i] as R;
    out[i] = { ...r, [pos]: cursor };
    cursor += r[size] + gap;
  }
  return out;
}

export interface SnapLine {
  /** "x" is a vertical line at x = position; "y" a horizontal one. */
  axis: "x" | "y";
  position: number;
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  lines: SnapLine[];
}

export interface SnapOptions {
  candidates?: readonly Rect[];
  guides?: { x?: readonly number[]; y?: readonly number[] };
  threshold?: number;
}

const marks = (r: Rect, axis: "x" | "y"): number[] => {
  const start = axis === "x" ? r.x : r.y;
  const size = axis === "x" ? r.width : r.height;
  return [start, start + size / 2, start + size];
};

/** Snap a moving rect's edges and centre to other rects and guides, independently per axis. */
export function snapRect(moving: Rect, options: SnapOptions = {}): SnapResult {
  const { candidates = [], guides = {}, threshold = 6 } = options;
  const delta = (axis: "x" | "y"): number => {
    const targets = [...(guides[axis] ?? []), ...candidates.flatMap((r) => marks(r, axis))];
    let best = 0;
    let distance = Number.POSITIVE_INFINITY;
    for (const own of marks(moving, axis)) {
      for (const target of targets) {
        const d = Math.abs(target - own);
        if (d <= threshold && d < distance) {
          distance = d;
          best = target - own;
        }
      }
    }
    return best;
  };
  const dx = delta("x");
  const dy = delta("y");
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const lines: SnapLine[] = [];
  for (const axis of ["x", "y"] as const) {
    const cross = axis === "x" ? "y" : "x";
    const own = marks(snapped, axis);
    const found = new Map<number, number[]>();
    const add = (position: number, extent: number[]) => {
      if (!own.some((v) => Math.abs(v - position) < 1e-6)) return;
      found.set(position, [...(found.get(position) ?? marks(snapped, cross)), ...extent]);
    };
    for (const g of guides[axis] ?? []) add(g, []);
    for (const r of candidates) for (const m of marks(r, axis)) add(m, marks(r, cross));
    for (const [position, extent] of found) {
      lines.push({ axis, position, from: Math.min(...extent), to: Math.max(...extent) });
    }
  }
  return { dx, dy, lines };
}

/** Where frames (pages) sit on the shared canvas. Pure geometry, in canvas pixels. */
import type { RuneDocument } from "@rune/document";
import { getSize, type SizePreset } from "@rune/patterns/sizes";
import type { Point, Rect } from "../geometry/rect.ts";

export const FRAME_GAP = 120;
/** Stand-in height for a responsive page that has not been measured yet. */
export const DEFAULT_HEIGHT = 900;

export const DEVICES = [
  { id: "phone", label: "Phone", width: 390, height: 844 },
  { id: "tablet", label: "Tablet", width: 834, height: 1194 },
  { id: "laptop", label: "Laptop", width: 1440, height: 900 },
  { id: "desktop", label: "Desktop", width: 1920, height: 1080 },
  { id: "watch", label: "Watch", width: 198, height: 242 },
] as const;

/** The size the frame tool places: a device, or one of the social, slide, print and ad sizes. */
export const sizeNamed = (id: string): SizePreset =>
  DEVICES.find((d) => d.id === id) ?? getSize(id) ?? DEVICES[0];

export interface Size {
  w: number;
  h: number;
}

export type SizeOf = (pageId: string) => Size;

/**
 * A stored position wins. Pages without one are laid out beside the positioned ones, or — when
 * nothing is positioned — in a row (websites) or a grid (artboards).
 */
export function layoutFrames(doc: RuneDocument, sizeOf: SizeOf): Map<string, Rect> {
  const out = new Map<string, Rect>();
  const loose: string[] = [];
  for (const id of doc.pageOrder) {
    const at = doc.pages[id]?.position;
    if (at) out.set(id, { x: at.x, y: at.y, ...sizeOf(id) });
    else loose.push(id);
  }
  if (out.size > 0) {
    let x = Math.max(...[...out.values()].map((r) => r.x + r.w)) + FRAME_GAP;
    const y = Math.min(...[...out.values()].map((r) => r.y));
    for (const id of loose) {
      const size = sizeOf(id);
      out.set(id, { x, y, ...size });
      x += size.w + FRAME_GAP;
    }
    return out;
  }
  const grid = loose.every((id) => doc.pages[id]?.artboard);
  const columns = grid ? Math.ceil(Math.sqrt(loose.length)) : loose.length;
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  loose.forEach((id, i) => {
    const size = sizeOf(id);
    if (i > 0 && i % columns === 0) {
      x = 0;
      y += rowHeight + FRAME_GAP;
      rowHeight = 0;
    }
    out.set(id, { x, y, ...size });
    x += size.w + FRAME_GAP;
    rowHeight = Math.max(rowHeight, size.h);
  });
  return out;
}

/** Rows of similar-sized frames in page order, for "Tidy up". */
export function tidyPositions(order: readonly string[], sizeOf: SizeOf): Map<string, Point> {
  const columns = Math.max(1, Math.ceil(Math.sqrt(order.length * 1.6)));
  const out = new Map<string, Point>();
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  order.forEach((id, i) => {
    if (i > 0 && i % columns === 0) {
      x = 0;
      y += rowHeight + FRAME_GAP;
      rowHeight = 0;
    }
    out.set(id, { x, y });
    x += sizeOf(id).w + FRAME_GAP;
    rowHeight = Math.max(rowHeight, sizeOf(id).h);
  });
  return out;
}

export const frameAt = (frames: ReadonlyMap<string, Rect>, p: Point): string | null => {
  for (const [id, r] of frames) {
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return id;
  }
  return null;
};

/** First free spot to the right of `from` for a frame of `size`. */
export function freeSpot(frames: Iterable<Rect>, from: Rect, size: Size): Point {
  const all = [...frames];
  let x = from.x + from.w + FRAME_GAP;
  for (;;) {
    const hit = all.find(
      (r) => x < r.x + r.w && x + size.w > r.x && from.y < r.y + r.h && from.y + size.h > r.y,
    );
    if (!hit) return { x: Math.round(x), y: Math.round(from.y) };
    x = hit.x + hit.w + FRAME_GAP;
  }
}

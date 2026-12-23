import type { Point, Rect } from "./rect.ts";

export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Handle = (typeof HANDLES)[number];

export const MIN_SIZE = 1;

/** New box after dragging `handle` by (dx, dy). Shift keeps the ratio, Alt resizes from centre. */
export function resizeRect(
  start: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  options: { keepRatio?: boolean; fromCentre?: boolean } = {},
): Rect {
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");
  const grow = options.fromCentre ? 2 : 1;
  let w = start.w + (east ? dx : west ? -dx : 0) * grow;
  let h = start.h + (south ? dy : north ? -dy : 0) * grow;
  if (options.keepRatio && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    const widthLeads = (east || west) && (!(north || south) || Math.abs(dx) >= Math.abs(dy));
    if (widthLeads) h = w / ratio;
    else w = h * ratio;
  }
  w = Math.max(MIN_SIZE, w);
  h = Math.max(MIN_SIZE, h);
  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  if (options.fromCentre) return { x: cx - w / 2, y: cy - h / 2, w, h };
  return {
    x: west ? start.x + start.w - w : start.x,
    y: north ? start.y + start.h - h : start.y,
    w,
    h,
  };
}

/** Degrees the pointer turned around `centre`, added to `start`; `step` snaps (Shift = 15). */
export function rotation(centre: Point, from: Point, to: Point, start = 0, step = 1): number {
  const angle = (p: Point) => (Math.atan2(p.y - centre.y, p.x - centre.x) * 180) / Math.PI;
  const raw = start + angle(to) - angle(from);
  const snapped = Math.round(raw / step) * step;
  return ((((snapped + 180) % 360) + 360) % 360) - 180;
}

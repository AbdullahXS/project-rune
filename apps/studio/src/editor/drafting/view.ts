/** What part of the drawing is on screen. Kept in doubles, so that far zooms do not tremble. */
import type { Box, P } from "@rune/drafting";

export interface View {
  /** The point of the drawing in the middle of the stage. */
  at: P;
  /** Screen pixels for one millimetre. */
  zoom: number;
}
export interface Size {
  w: number;
  h: number;
}
export const LEAST_ZOOM = 1e-7;
export const MOST_ZOOM = 1e5;

export const toScreen = (v: View, s: Size, p: P): P => [
  s.w / 2 + (p[0] - v.at[0]) * v.zoom,
  s.h / 2 - (p[1] - v.at[1]) * v.zoom,
];
export const toDrawing = (v: View, s: Size, p: P): P => [
  v.at[0] + (p[0] - s.w / 2) / v.zoom,
  v.at[1] - (p[1] - s.h / 2) / v.zoom,
];
/** Closer or further, with the point under the pointer staying where it is. */
export function zoomed(v: View, s: Size, at: P, by: number): View {
  const zoom = Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, v.zoom * by));
  const p = toDrawing(v, s, at);
  return { zoom, at: [p[0] - (at[0] - s.w / 2) / zoom, p[1] + (at[1] - s.h / 2) / zoom] };
}
export function fitted(box: Box | null, s: Size, scale: number): View {
  const room = 0.82;
  if (!box || s.w === 0) return { at: [0, 0], zoom: (Math.min(s.w, s.h) || 600) / (260 * scale) };
  const zoom = Math.min(
    (s.w * room) / Math.max(box.x1 - box.x0, 1e-3),
    (s.h * room) / Math.max(box.y1 - box.y0, 1e-3),
  );
  return {
    at: [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2],
    zoom: Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, zoom)),
  };
}
export const visible = (v: View, s: Size): Box => ({
  x0: v.at[0] - s.w / 2 / v.zoom,
  x1: v.at[0] + s.w / 2 / v.zoom,
  y0: v.at[1] - s.h / 2 / v.zoom,
  y1: v.at[1] + s.h / 2 / v.zoom,
});

/** Millimetres between grid points: 1, 2 or 5 of the unit, at least 14 pixels apart. */
export function gridStep(zoom: number, unitMm: number, imperial: boolean): number {
  const need = 14 / zoom;
  if (imperial) {
    const list = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 3, 6, 12, 24, 60, 120, 240, 600, 1200].map(
      (n) => n * 25.4,
    );
    const step = list.find((n) => n >= need);
    if (step) return step;
  }
  const ten = unitMm * 10 ** Math.floor(Math.log10(need / unitMm));
  return ([1, 2, 5, 10].find((k) => k * ten >= need) ?? 10) * ten;
}

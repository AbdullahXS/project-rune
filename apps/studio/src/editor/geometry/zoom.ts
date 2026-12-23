export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 8;
const STEPS = [0.02, 0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];

export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const zoomStep = (current: number, dir: 1 | -1): number =>
  dir > 0
    ? (STEPS.find((s) => s > current + 0.001) ?? MAX_ZOOM)
    : ([...STEPS].reverse().find((s) => s < current - 0.001) ?? MIN_ZOOM);

/** Scale that shows the whole page (never above 100%). Height is ignored for scrolling pages. */
export function fitZoom(
  available: { w: number; h: number },
  page: { w: number; h?: number },
  padding = 48,
): number {
  if (available.w <= 0) return 1;
  const byWidth = (available.w - padding) / page.w;
  const byHeight = page.h && available.h > 0 ? (available.h - padding) / page.h : byWidth;
  return clampZoom(Math.min(1, byWidth, byHeight));
}

/** Scroll offset that keeps the page point under the cursor still while zooming. */
export const zoomScroll = (scroll: number, cursor: number, from: number, to: number) =>
  ((scroll + cursor) / from) * to - cursor;

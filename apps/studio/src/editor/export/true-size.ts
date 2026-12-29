/**
 * How large a millimetre is on this screen. No browser knows, so it is measured once against
 * something everybody has: a bank card. Kept for each screen, by its pixels.
 */
const KEY = "rune-screen-mm";
/** ISO/IEC 7810, the size of a bank card. */
export const CARD = { width: 85.6, height: 53.98, radius: 3.18 } as const;
/** What browsers assume: 96 pixels an inch. */
const ASSUMED = 96 / 25.4;
/** Screens lie between a large television and a small phone. */
const RANGE = [0.5, 40] as const;

const name = (w: Window) =>
  `${Math.round(w.screen.width * w.devicePixelRatio)}x${Math.round(w.screen.height * w.devicePixelRatio)}`;

function all(): Record<string, number> {
  try {
    const read: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return read && typeof read === "object" ? (read as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Page pixels for one millimetre as the window stands now, zoomed or not. */
export function pixelsPerMm(w: Window = window): { value: number; measured: boolean } {
  const kept = all()[name(w)];
  // Stored in the screen's own pixels, which zooming does not change.
  return typeof kept === "number" && kept >= RANGE[0] && kept <= RANGE[1]
    ? { value: kept / w.devicePixelRatio, measured: true }
    : { value: ASSUMED, measured: false };
}

export function measured(pixels: number, w: Window = window): void {
  const own = Math.min(RANGE[1], Math.max(RANGE[0], pixels * w.devicePixelRatio));
  try {
    const next = { ...all(), [name(w)]: Number(own.toFixed(4)) };
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Measured again next time.
  }
}

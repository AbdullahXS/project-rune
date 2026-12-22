import { contrastRatio, hexToOklch, normalizeHex, type Oklch, oklchToHex } from "./color.ts";
import type { PaletteRole } from "./palettes.ts";

/** Walk lightness from `start` in `dir` until `target` contrast against `bg` is reached. */
function ensure(
  hue: number,
  chroma: number,
  start: number,
  dir: 1 | -1,
  bg: string,
  target: number,
): string {
  let l = start;
  let hex = oklchToHex({ l, c: chroma, h: hue });
  while (contrastRatio(hex, bg) < target && l > 0 && l < 1) {
    l = Math.min(1, Math.max(0, l + dir * 0.005));
    hex = oklchToHex({ l, c: chroma, h: hue });
  }
  return hex;
}

/**
 * A complete, accessible palette around one brand colour. The accent is the brand colour itself
 * (identity wins); neutrals are tinted with its hue and their OKLCH lightness is adjusted until
 * text/bg ≥ 7, muted/bg ≥ 4.6, border/bg ≥ 1.35; onAccent is the first of white / ink / black that
 * reaches 4.5 against the accent, so every result passes `checkPalette`.
 */
export function paletteFromBrandColor(
  hex: string,
  mode: "light" | "dark",
): Record<PaletteRole, string> {
  const accent = normalizeHex(hex);
  const brand: Oklch = hexToOklch(accent);
  const hue = brand.h;
  const tint = Math.min(brand.c * 0.15, 0.02);
  const light = mode === "light";
  const dir = light ? -1 : 1;

  const bg = oklchToHex({ l: light ? 0.99 : 0.16, c: tint * 0.5, h: hue });
  const surface = oklchToHex({ l: light ? 0.96 : 0.21, c: tint, h: hue });
  const text = ensure(hue, tint, light ? 0.22 : 0.95, dir, bg, 7);
  const muted = ensure(hue, tint, light ? 0.5 : 0.72, dir, bg, 4.6);
  const border = ensure(hue, tint, light ? 0.91 : 0.3, dir, bg, 1.35);

  const ink = light ? text : bg;
  const onAccent =
    [light ? "#FFFFFF" : ink, light ? ink : "#FFFFFF", "#000000", "#FFFFFF"].find(
      (c) => contrastRatio(c, accent) >= 4.5,
    ) ?? "#000000";

  return { bg, surface, text, muted, accent, onAccent, border };
}

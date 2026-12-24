import { LAYER_BLEND_MODES, type LayerBlendMode } from "@rune/document";

/**
 * The Photoshop / W3C compositing formulas on display-encoded values. `shaders/blend.ts` is the same
 * mathematics for the graphics chip; the tests hold one against the other.
 */
export type Rgb = [number, number, number];
/** Not premultiplied, 0–1. */
export type Rgba4 = [number, number, number, number];

export const blendIndex = (mode: LayerBlendMode) => LAYER_BLEND_MODES.indexOf(mode);

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const burn = (b: number, s: number) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s));
const dodge = (b: number, s: number) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s)));
const screen = (b: number, s: number) => b + s - b * s;
const hardLight = (b: number, s: number) => (s <= 0.5 ? b * 2 * s : screen(b, 2 * s - 1));
const softLight = (b: number, s: number) => {
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
  return b + (2 * s - 1) * (d - b);
};

/** Modes that treat each channel on its own. */
export const SEPARABLE: Partial<Record<LayerBlendMode, (b: number, s: number) => number>> = {
  normal: (_, s) => s,
  darken: Math.min,
  multiply: (b, s) => b * s,
  "color-burn": burn,
  "linear-burn": (b, s) => clamp(b + s - 1),
  lighten: Math.max,
  screen,
  "color-dodge": dodge,
  add: (b, s) => clamp(b + s),
  overlay: (b, s) => hardLight(s, b),
  "soft-light": softLight,
  "hard-light": hardLight,
  "vivid-light": (b, s) => (s <= 0.5 ? burn(b, 2 * s) : dodge(b, 2 * s - 1)),
  "linear-light": (b, s) => clamp(b + 2 * s - 1),
  "pin-light": (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
  "hard-mix": (b, s) => (b + s >= 1 ? 1 : 0),
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * b * s,
  subtract: (b, s) => clamp(b - s),
  divide: (b, s) => (s <= 0 ? (b <= 0 ? 0 : 1) : Math.min(1, b / s)),
};

const lum = ([r, g, b]: Rgb) => 0.3 * r + 0.59 * g + 0.11 * b;
function setLum(c: Rgb, l: number): Rgb {
  const d = l - lum(c);
  const out = c.map((v) => v + d) as Rgb;
  const at = lum(out);
  const low = Math.min(...out);
  const high = Math.max(...out);
  let result = out;
  if (low < 0) result = result.map((v) => at + ((v - at) * at) / (at - low)) as Rgb;
  if (high > 1) result = result.map((v) => at + ((v - at) * (1 - at)) / (high - at)) as Rgb;
  return result;
}
const sat = (c: Rgb) => Math.max(...c) - Math.min(...c);
function setSat(c: Rgb, s: number): Rgb {
  const low = Math.min(...c);
  const range = Math.max(...c) - low;
  return range > 0 ? (c.map((v) => ((v - low) * s) / range) as Rgb) : [0, 0, 0];
}

export function blendColor(mode: LayerBlendMode, backdrop: Rgb, source: Rgb): Rgb {
  const each = SEPARABLE[mode];
  if (each) return [0, 1, 2].map((i) => each(backdrop[i] as number, source[i] as number)) as Rgb;
  if (mode === "hue") return setLum(setSat(source, sat(backdrop)), lum(backdrop));
  if (mode === "saturation") return setLum(setSat(backdrop, sat(source)), lum(backdrop));
  if (mode === "color") return setLum(source, lum(backdrop));
  return setLum(backdrop, lum(source));
}

/** A source drawn over a backdrop with a blend mode. */
export function composite(mode: LayerBlendMode, backdrop: Rgba4, source: Rgba4): Rgba4 {
  const [br, bg, bb, ba] = backdrop;
  const [sr, sg, sb, sa] = source;
  const mixed = blendColor(mode, [br, bg, bb], [sr, sg, sb]);
  const alpha = sa + ba * (1 - sa);
  const channel = (i: 0 | 1 | 2) =>
    alpha > 0
      ? (source[i] * sa * (1 - ba) + backdrop[i] * ba * (1 - sa) + sa * ba * mixed[i]) / alpha
      : 0;
  return [channel(0), channel(1), channel(2), alpha];
}

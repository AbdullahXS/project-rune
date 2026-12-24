/**
 * Blending on the processor. The formulas are the renderer's own (`@rune/render/blend`); this file
 * only runs them over many pixels without making an object for each.
 *
 * Buffers hold RGBA, 0 to 1, colour not multiplied by opacity.
 */
import type { LayerBlendMode } from "@rune/document";
import { SEPARABLE } from "@rune/render/blend";
import type { BlendMode } from "./model.ts";

const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
const mixed = new Float64Array(3);

function setLum(r: number, g: number, b: number, l: number) {
  const d = l - lum(r, g, b);
  r += d;
  g += d;
  b += d;
  const at = lum(r, g, b);
  const low = Math.min(r, g, b);
  const high = Math.max(r, g, b);
  if (low < 0) {
    const k = at / (at - low);
    r = at + (r - at) * k;
    g = at + (g - at) * k;
    b = at + (b - at) * k;
  }
  if (high > 1) {
    const k = (1 - at) / (high - at);
    r = at + (r - at) * k;
    g = at + (g - at) * k;
    b = at + (b - at) * k;
  }
  mixed[0] = r;
  mixed[1] = g;
  mixed[2] = b;
}

/** The colour of `c` with the saturation of `s` and the brightness `l`. */
function setSatLum(cr: number, cg: number, cb: number, s: number, l: number) {
  const low = Math.min(cr, cg, cb);
  const range = Math.max(cr, cg, cb) - low;
  const k = range > 0 ? s / range : 0;
  setLum((cr - low) * k, (cg - low) * k, (cb - low) * k, l);
}
const sat = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);

/** Leaves the blended colour in `mixed`. */
function whole(
  mode: BlendMode,
  br: number,
  bg: number,
  bb: number,
  sr: number,
  sg: number,
  sb: number,
) {
  if (mode === "hue") setSatLum(sr, sg, sb, sat(br, bg, bb), lum(br, bg, bb));
  else if (mode === "saturation") setSatLum(br, bg, bb, sat(sr, sg, sb), lum(br, bg, bb));
  else if (mode === "color") setLum(sr, sg, sb, lum(br, bg, bb));
  else if (mode === "luminosity") setLum(br, bg, bb, lum(sr, sg, sb));
  else {
    const darker = lum(sr, sg, sb) < lum(br, bg, bb);
    const source = mode === "darker-color" ? darker : !darker;
    mixed[0] = source ? sr : br;
    mixed[1] = source ? sg : bg;
    mixed[2] = source ? sb : bb;
  }
}

/** The same number for the same pixel on both paths, 0 to 1 (PCG hash, as in the shaders). */
export function speckle(px: number, py: number): number {
  let x = (Math.imul(px + 8388608, 1664525) + 1013904223) >>> 0;
  let y = (Math.imul(py + 8388608, 1664525) + 1013904223) >>> 0;
  let z = (Math.imul(8388608, 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  x ^= x >>> 16;
  y ^= y >>> 16;
  z ^= z >>> 16;
  x = ((x >>> 0) + Math.imul(y, z)) >>> 0;
  return (x >>> 8) / 16777215;
}

export interface BlendOptions {
  mode: BlendMode;
  opacity: number;
  mask: Float32Array | null;
  /** Keep the backdrop's shape: the source only shows where the backdrop is. */
  inside?: boolean;
  /** For dissolve: the position of the first pixel and the row length. */
  x: number;
  y: number;
  width: number;
}

/** Draws `src` over `dst`, in place. */
export function blendInto(dst: Float32Array, src: Float32Array, o: BlendOptions): void {
  const { mode, opacity, mask, inside } = o;
  const n = dst.length >> 2;
  const each = SEPARABLE[mode as LayerBlendMode];
  const simple = mode === "normal" || mode === "dissolve";
  const dissolve = mode === "dissolve";
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    let sa = (src[i + 3] as number) * opacity;
    if (mask) sa *= mask[p] as number;
    if (sa <= 0) continue;
    if (dissolve) {
      if (speckle(o.x + (p % o.width), o.y + ((p / o.width) | 0)) >= sa) continue;
      sa = 1;
    }
    const ba = dst[i + 3] as number;
    if (inside && ba <= 0) continue;
    const sr = src[i] as number;
    const sg = src[i + 1] as number;
    const sb = src[i + 2] as number;
    if (ba <= 0) {
      dst[i] = sr;
      dst[i + 1] = sg;
      dst[i + 2] = sb;
      dst[i + 3] = sa;
      continue;
    }
    const br = dst[i] as number;
    const bg = dst[i + 1] as number;
    const bb = dst[i + 2] as number;
    let mr = sr;
    let mg = sg;
    let mb = sb;
    if (!simple) {
      if (each) {
        mr = each(br, sr);
        mg = each(bg, sg);
        mb = each(bb, sb);
      } else {
        whole(mode, br, bg, bb, sr, sg, sb);
        mr = mixed[0] as number;
        mg = mixed[1] as number;
        mb = mixed[2] as number;
      }
    }
    if (inside || ba >= 1) {
      dst[i] = br + (mr - br) * sa;
      dst[i + 1] = bg + (mg - bg) * sa;
      dst[i + 2] = bb + (mb - bb) * sa;
      continue;
    }
    const alpha = sa + ba * (1 - sa);
    const a = (sa * (1 - ba)) / alpha;
    const b = (ba * (1 - sa)) / alpha;
    const c = (sa * ba) / alpha;
    dst[i] = sr * a + br * b + mr * c;
    dst[i + 1] = sg * a + bg * b + mg * c;
    dst[i + 2] = sb * a + bb * b + mb * c;
    dst[i + 3] = alpha;
  }
}

/** Part of the way from `dst` to `after`, for a group that passes through. In place. */
export function mixInto(
  dst: Float32Array,
  after: Float32Array,
  opacity: number,
  mask: Float32Array | null,
): void {
  for (let p = 0, i = 0; i < dst.length; p++, i += 4) {
    const t = opacity * (mask ? (mask[p] as number) : 1);
    if (t <= 0) continue;
    const a = dst[i + 3] as number;
    const b = after[i + 3] as number;
    const alpha = a + (b - a) * t;
    if (alpha <= 0) continue;
    for (let c = 0; c < 3; c++) {
      dst[i + c] =
        ((dst[i + c] as number) * a * (1 - t) + (after[i + c] as number) * b * t) / alpha;
    }
    dst[i + 3] = alpha;
  }
}

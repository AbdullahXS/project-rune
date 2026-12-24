/** Filling areas: one colour, a gradient, or nothing. And taking the red out of eyes. */
import { hexToRgb } from "../adjust.ts";
import { blendInto } from "../blend.ts";
import { toFloat } from "../compose.ts";
import type { BlendMode } from "../model.ts";
import {
  intersect,
  type Rect,
  readRect,
  type Surface,
  shift,
  tileKey,
  tileRect,
  tilesIn,
  Writer,
} from "../surface.ts";
import type { Point } from "../transform.ts";

export interface Target {
  surface: Surface;
  x: number;
  y: number;
  within: Rect;
  /** null: everywhere. */
  area: Surface | null;
  mode: BlendMode;
  opacity: number;
  lockAlpha?: boolean;
}

/** Draws made-up pixels (RGBA, 0 to 1) over a surface; a mask takes their brightness. */
export function cover(t: Target, make: (rect: Rect) => Float32Array): Surface {
  const writer = new Writer(t.surface);
  for (const [tx, ty] of tilesIn(shift(t.within, -t.x, -t.y))) {
    const rect = intersect(shift(tileRect(tx, ty), t.x, t.y), t.within);
    if (t.area && !t.area.fill) {
      // Nothing of this tile is meant.
      let hit = false;
      for (const [ax, ay] of tilesIn(rect)) hit ||= t.area.tiles.has(tileKey(ax, ay));
      if (!hit) continue;
    }
    const own = shift(rect, -t.x, -t.y);
    const px = readRect(t.surface, own);
    const src = make(rect);
    const mask = t.area ? toFloat(readRect(t.area, rect)) : null;
    if (t.surface.channels === 1) {
      for (let i = 0; i < px.length; i++) {
        const o = i * 4;
        const v =
          0.2126 * (src[o] as number) +
          0.7152 * (src[o + 1] as number) +
          0.0722 * (src[o + 2] as number);
        const k = (src[o + 3] as number) * t.opacity * (mask ? (mask[i] as number) : 1);
        px[i] = (px[i] as number) + (v * 255 - (px[i] as number)) * k;
      }
    } else {
      const dst = toFloat(px);
      blendInto(dst, src, {
        mode: t.mode,
        opacity: t.opacity,
        mask,
        x: rect.x,
        y: rect.y,
        width: rect.width,
      });
      for (let i = 0; i < px.length; i++) {
        if (!(t.lockAlpha && (i & 3) === 3)) px[i] = (dst[i] as number) * 255;
      }
    }
    writer.write(own, px);
  }
  return writer.done();
}

export const flat =
  (color: string) =>
  (rect: Rect): Float32Array => {
    const [r, g, b] = hexToRgb(color);
    const out = new Float32Array(rect.width * rect.height * 4);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 1;
    }
    return out;
  };

export type GradientShape = "linear" | "radial" | "angle" | "reflected";
export interface GradientStop {
  at: number;
  color: string;
  /** 0 to 1. */
  alpha: number;
}
export function gradient(
  shape: GradientShape,
  from: Point,
  to: Point,
  stops: readonly GradientStop[],
) {
  const N = 1024;
  const sorted = [...stops]
    .sort((a, b) => a.at - b.at)
    .map((s) => ({ ...s, rgb: hexToRgb(s.color) }));
  const table = new Float32Array((N + 1) * 4);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let k = sorted.findIndex((s) => s.at >= t);
    if (k < 0) k = sorted.length - 1;
    const hi = sorted[k] as (typeof sorted)[0];
    const lo = sorted[Math.max(0, k - 1)] as (typeof sorted)[0];
    const f = hi.at > lo.at ? Math.max(0, Math.min(1, (t - lo.at) / (hi.at - lo.at))) : 1;
    const alpha = lo.alpha + (hi.alpha - lo.alpha) * f;
    for (let c = 0; c < 3; c++) {
      // Weighted by opacity, so a clear end does not tint the middle.
      const a = (lo.rgb[c] as number) * lo.alpha * (1 - f) + (hi.rgb[c] as number) * hi.alpha * f;
      table[i * 4 + c] = alpha > 0 ? a / alpha : (hi.rgb[c] as number);
    }
    table[i * 4 + 3] = alpha;
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const turn = Math.atan2(dy, dx);
  return (rect: Rect): Float32Array => {
    const out = new Float32Array(rect.width * rect.height * 4);
    for (let y = 0, o = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++, o += 4) {
        const px = rect.x + x + 0.5 - from.x;
        const py = rect.y + y + 0.5 - from.y;
        let t: number;
        if (shape === "radial") t = Math.hypot(px, py) / length;
        else if (shape === "angle")
          t = ((((Math.atan2(py, px) - turn) / (2 * Math.PI)) % 1) + 1) % 1;
        else {
          t = (px * dx + py * dy) / (length * length);
          if (shape === "reflected") t = Math.abs(t);
        }
        const i = Math.round(Math.max(0, Math.min(1, t)) * N) * 4;
        for (let c = 0; c < 4; c++) out[o + c] = table[i + c] as number;
      }
    }
    return out;
  };
}

/** Makes the selected part transparent (or, on a mask, hidden). */
export function erase(t: Omit<Target, "mode">): Surface {
  const writer = new Writer(t.surface);
  const four = t.surface.channels === 4;
  for (const [tx, ty] of tilesIn(shift(t.within, -t.x, -t.y))) {
    if (four && !t.surface.tiles.has(tileKey(tx, ty))) continue;
    const rect = intersect(shift(tileRect(tx, ty), t.x, t.y), t.within);
    const mask = t.area ? readRect(t.area, rect) : null;
    if (mask?.every((v) => v === 0)) continue;
    const own = shift(rect, -t.x, -t.y);
    const px = readRect(t.surface, own);
    for (let i = 0; i < rect.width * rect.height; i++) {
      const o = four ? i * 4 + 3 : i;
      px[o] = (px[o] as number) * (1 - ((mask ? (mask[i] as number) : 255) / 255) * t.opacity);
    }
    writer.write(own, px);
  }
  return writer.done();
}

/** Darkens a pupil lit red by a flash. Only clearly red pixels within `radius` change. */
export function redEye(
  t: Omit<Target, "mode">,
  at: Point,
  radius: number,
  darken: number,
): Surface {
  const writer = new Writer(t.surface);
  const box = intersect(
    {
      x: Math.floor(at.x - radius),
      y: Math.floor(at.y - radius),
      width: Math.ceil(radius * 2) + 1,
      height: Math.ceil(radius * 2) + 1,
    },
    t.within,
  );
  if (box.width <= 0 || box.height <= 0 || t.surface.channels !== 4) return t.surface;
  const own = shift(box, -t.x, -t.y);
  const px = readRect(t.surface, own);
  const area = t.area ? readRect(t.area, box) : null;
  for (let i = 0; i < box.width * box.height; i++) {
    const d = Math.hypot(
      box.x + (i % box.width) + 0.5 - at.x,
      box.y + Math.floor(i / box.width) + 0.5 - at.y,
    );
    const o = i * 4;
    const r = px[o] as number;
    const g = px[o + 1] as number;
    const b = px[o + 2] as number;
    const other = Math.max(g, b, 1);
    const red = Math.max(0, Math.min(1, (r / other - 1.35) / 0.5)) * Math.min(1, r / 60);
    const k =
      red * Math.max(0, Math.min(1, radius - d + 0.5)) * (area ? (area[i] as number) / 255 : 1);
    if (k <= 0) continue;
    const grey = ((g + b) / 2) * (1 - darken * 0.6);
    px[o] = r + (grey - r) * k;
    px[o + 1] = g + (Math.min(g, grey) - g) * k;
    px[o + 2] = b + (Math.min(b, grey) - b) * k;
  }
  writer.write(own, px);
  return writer.done();
}

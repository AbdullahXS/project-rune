/** The colours of a drawing that change from place to place, as a picture over a solid's front. */
import type { Gradient, Vec2 } from "@rune/document";
import { gradientGeometry, type Matrix, type Rect } from "@rune/graphics";
import type { Rgba } from "@rune/motion";
import type { Ring } from "./outline.ts";

/** What a shape is painted with. `at` gives the colour at a place of the solid. */
export interface Paint {
  /** Its only colour, or that in the middle of its gradient. */
  color: Rgba;
  /** Lets something of what is below through. */
  clear: boolean;
  /** Absent when it has the same colour everywhere. */
  at?: (x: number, y: number) => Rgba;
  /** Of a linear gradient: how far along it a place is, as numbers to multiply x, y and 1 with. */
  along?: Vec3;
  /** The same colours by how far along they are. */
  ramp?: (t: number) => Rgba;
}
type Vec3 = [number, number, number];

export interface Wash {
  key: string;
  width: number;
  height: number;
  /** Display colours without opacity, rows from below. */
  data: Uint8Array;
  /** Of the whole: the highest anywhere. */
  opacity: number;
  /** From the texture places of the solid to places of the picture, 0–1. */
  u: Vec3;
  v: Vec3;
}

const RAMP = 1024;
const SIDE = 512;
/** Empty space kept around, so that the other end of the picture never shows at an edge. */
const MARGIN = 0.125;

/**
 * A gradient as paint. `box` and the gradient are in the shape's own pixels, `back` leads there
 * from places of the solid.
 */
export function gradientPaint(
  gradient: Gradient,
  box: Rect,
  back: Matrix,
  resolve: (color: unknown) => Rgba,
): Paint {
  const stops = [...gradient.stops]
    .sort((a, b) => a.at - b.at)
    .map((s) => ({ at: s.at / 100, color: resolve(s.color) }));
  const ramp = (t: number): Rgba => {
    const next = stops.findIndex((s) => s.at > t);
    if (next === 0) return (stops[0] as (typeof stops)[number]).color;
    if (next < 0) return (stops.at(-1) as (typeof stops)[number]).color;
    const [a, b] = [stops[next - 1], stops[next]] as [
      (typeof stops)[number],
      (typeof stops)[number],
    ];
    const k = (t - a.at) / (b.at - a.at);
    return a.color.map((n, i) => n + ((b.color[i] as number) - n) * k) as unknown as Rgba;
  };
  const place = gradientGeometry(gradient, box);
  const [a, b, c, d, e, f] = back;
  const color = ramp(0.5);
  const clear = stops.some((s) => s.color[3] < 0.999);
  if (place.type === "linear") {
    const [dx, dy] = [place.x2 - place.x1, place.y2 - place.y1];
    const size = dx * dx + dy * dy || 1;
    const along: Vec3 = [
      (a * dx + b * dy) / size,
      (c * dx + d * dy) / size,
      ((e - place.x1) * dx + (f - place.y1) * dy) / size,
    ];
    const at = (x: number, y: number) => ramp(along[0] * x + along[1] * y + along[2]);
    return { color, clear, at, along, ramp };
  }
  const { cx, cy, r } = place;
  const at = (x: number, y: number) =>
    ramp(Math.hypot(a * x + c * y + e - cx, b * x + d * y + f - cy) / (r || 1));
  return { color, clear, at };
}

/** One colour over another. */
const over = (top: Rgba, below: Rgba): Rgba => {
  const alpha = top[3] + below[3] * (1 - top[3]);
  if (alpha <= 0) return top;
  const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / alpha;
  return [mix(0), mix(1), mix(2), alpha];
};

/** What several paints on top of each other give, the lowest first. */
export function stacked(paints: readonly Paint[]): Paint {
  const [first, ...rest] = paints as [Paint, ...Paint[]];
  if (!rest.length) return first;
  const color = rest.reduce((below, p) => over(p.color, below), first.color);
  const clear = paints.every((p) => p.clear);
  const changing = paints.filter((p) => p.at);
  if (!changing.length) return { color, clear };
  const at = (x: number, y: number) =>
    paints.map((p) => p.at?.(x, y) ?? p.color).reduce((below, top) => over(top, below)) as Rgba;
  const [only] = changing;
  if (changing.length > 1 || !only?.ramp || !only.along) return { color, clear, at };
  const ramp = (t: number) =>
    paints
      .map((p) => (p === only ? (only.ramp as (t: number) => Rgba)(t) : p.color))
      .reduce((below, top) => over(top, below));
  return { color, clear, at, along: only.along, ramp };
}

const washes = { count: 0 };
const inside = (n: number, size: number) => ((n + 0.5) / size) * (1 + 2 * MARGIN) - MARGIN;

/** The picture of a paint over an area. `unit` is the length that texture places count in. */
export function washOf(paint: Paint, area: Ring[], unit: number): Wash | null {
  if (!paint.at) return null;
  const key = `wash:${++washes.count}`;
  const squeeze = 1 / (1 + 2 * MARGIN);
  const counted = ([a, b, c]: Vec3): Vec3 => [a * unit, b * unit, c];
  let opacity = 0;
  const fill = (width: number, height: number, colour: (x: number, y: number) => Rgba) => {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const c = colour(inside(x, width), inside(y, height));
        opacity = Math.max(opacity, c[3]);
        data.set([c[0] * 255 + 0.5, c[1] * 255 + 0.5, c[2] * 255 + 0.5, 255], (y * width + x) * 4);
      }
    }
    return { key, width, height, data };
  };
  if (paint.along && paint.ramp) {
    const { along, ramp } = paint;
    const picture = fill(RAMP, 1, (t) => ramp(t));
    const u = along.map((n, i) => (n + (i === 2 ? MARGIN : 0)) * squeeze) as Vec3;
    return { ...picture, opacity, u: counted(u), v: [0, 0, 0.5] };
  }
  const points = area.flat();
  const range = (i: 0 | 1) => {
    let [low, high] = [Infinity, -Infinity];
    for (const p of points) {
      low = Math.min(low, p[i]);
      high = Math.max(high, p[i]);
    }
    return [low, Math.max(high - low, 1e-6)] as Vec2;
  };
  const [left, wide] = range(0);
  const [low, tall] = range(1);
  const { at } = paint;
  const picture = fill(SIDE, SIDE, (x, y) => at(left + x * wide, low + y * tall));
  return {
    ...picture,
    opacity,
    u: counted([squeeze / wide, 0, (MARGIN - left / wide) * squeeze]),
    v: counted([0, squeeze / tall, (MARGIN - low / tall) * squeeze]),
  };
}

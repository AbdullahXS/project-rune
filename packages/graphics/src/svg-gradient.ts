/** Turns an SVG gradient, placed on one shape, into Rune's CSS-style gradient. */
import type { Gradient } from "@rune/document";
import { type Rgba, toHex } from "./color.ts";
import type { Rect } from "./geometry.ts";
import { applyMatrix, invert, type Matrix } from "./matrix.ts";

export interface SvgStop {
  offset: number;
  color: Rgba;
}

export interface SvgGradient {
  type: "linear" | "radial";
  stops: SvgStop[];
  /** Linear: start and end in gradient space. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Radial: centre and radius in gradient space. */
  cx: number;
  cy: number;
  r: number;
}

const MAX_STOPS = 8;
const round = (n: number) => Math.round(n * 100) / 100;

const mix = (a: Rgba, b: Rgba, t: number): Rgba => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
  a: a.a + (b.a - a.a) * t,
});

function colorAt(stops: readonly SvgStop[], at: number): Rgba {
  const next = stops.findIndex((s) => s.offset >= at);
  if (next === 0) return stops[0]!.color;
  if (next < 0) return stops.at(-1)!.color;
  const a = stops[next - 1]!;
  const b = stops[next]!;
  return mix(a.color, b.color, (at - a.offset) / (b.offset - a.offset || 1));
}

const difference = (a: Rgba, b: Rgba) =>
  Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) + Math.abs(a.a - b.a) * 255;

/** Cut to 0..100 and to at most eight stops, dropping the ones that matter least. */
function fit(stops: SvgStop[], warn: (w: string) => void): SvgStop[] {
  const inside = stops.filter((s) => s.offset >= 0 && s.offset <= 100);
  if (stops[0]!.offset < 0) inside.unshift({ offset: 0, color: colorAt(stops, 0) });
  if (stops.at(-1)!.offset > 100) inside.push({ offset: 100, color: colorAt(stops, 100) });
  if (inside.length > MAX_STOPS) warn("A gradient had more than 8 colours and was simplified");
  while (inside.length > MAX_STOPS) {
    let drop = 1;
    let least = Number.POSITIVE_INFINITY;
    for (let i = 1; i < inside.length - 1; i++) {
      const without = colorAt([inside[i - 1]!, inside[i + 1]!], inside[i]!.offset);
      const cost = difference(without, inside[i]!.color);
      if (cost < least) {
        least = cost;
        drop = i;
      }
    }
    inside.splice(drop, 1);
  }
  return inside;
}

/**
 * `matrix` maps gradient space to the shape's coordinates and `box` is the shape there.
 * Returns null when the gradient collapses to a single colour.
 */
export function toCssGradient(
  source: SvgGradient,
  matrix: Matrix,
  box: Rect,
  warn: (w: string) => void,
): Gradient | null {
  const inverse = invert(matrix);
  if (!inverse || source.stops.length === 0 || box.width <= 0 || box.height <= 0) return null;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  let angle: number | undefined;
  /** Position along the source gradient (0..1) to CSS percent. */
  let percent: (offset: number) => number;
  if (source.type === "linear") {
    const dx = source.x2 - source.x1;
    const dy = source.y2 - source.y1;
    const length = dx * dx + dy * dy;
    if (length === 0) return null;
    const t = (p: { x: number; y: number }) => {
      const q = applyMatrix(inverse, p);
      return ((q.x - source.x1) * dx + (q.y - source.y1) * dy) / length;
    };
    const atCentre = t(centre);
    // t is linear over the shape: its gradient is the direction the colours run.
    const gx = t({ x: centre.x + 1, y: centre.y }) - atCentre;
    const gy = t({ x: centre.x, y: centre.y + 1 }) - atCentre;
    const size = Math.hypot(gx, gy);
    if (!(size > 0)) return null;
    const ux = gx / size;
    const uy = gy / size;
    angle = (Math.atan2(ux, -uy) * 180) / Math.PI;
    angle = round((angle + 360) % 360);
    const line = Math.abs(box.width * ux) + Math.abs(box.height * uy);
    percent = (offset) => 50 + (100 * (offset - atCentre)) / (size * line);
  } else {
    if (!(source.r > 0)) return null;
    const scale = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
    const radius = source.r * scale;
    const middle = applyMatrix(matrix, { x: source.cx, y: source.cy });
    const half = Math.hypot(box.width, box.height) / 2;
    if (Math.hypot(middle.x - centre.x, middle.y - centre.y) > half * 0.1) {
      warn("Off-centre radial gradients are centred on their shape");
    }
    percent = (offset) => (100 * offset * radius) / half;
  }
  const stops = fit(
    source.stops.map((s) => ({ offset: percent(s.offset), color: s.color })),
    warn,
  );
  const hex = stops.map((s) => toHex(s.color));
  if (stops.length < 2 || hex.every((c) => c === hex[0])) return null;
  return {
    type: source.type,
    ...(angle !== undefined && { angle }),
    stops: stops.map((s, i) => ({
      color: hex[i]!,
      at: round(Math.min(100, Math.max(0, s.offset))),
    })),
  };
}

/** Paints, strokes and shadows of a box as SVG, matching what the browser draws for the CSS. */
import type { BackgroundLayer, FillGradient } from "@rune/document";
import {
  type ElementNode,
  element,
  formatNumber as n,
  parseColor,
  type Rgba,
  toHex,
} from "@rune/graphics";
import { type Box, type Corners, rounded } from "./svg-effects.ts";

type Color = (value: unknown) => string | null;
type Define = (tag: string, attrs: Record<string, string>, children: ElementNode[]) => string;
type Pattern = Extract<BackgroundLayer, { type: "pattern" }>;

const CLEAR: Rgba = { r: 0, g: 0, b: 0, a: 0 };
const NONE = "#00000000";

const inked = (name: string, c: Rgba, opacity = `${name}-opacity`): Record<string, string> => ({
  [name]: toHex({ ...c, a: 1 }),
  ...(c.a < 1 && { [opacity]: n(c.a) }),
});

/** A rounded box, grown by `by` on every side. A plain `<rect>` whenever the corners allow it. */
export function boxShape(box: Box, corners: Corners, by = 0): ElementNode {
  const at: Box = {
    x: box.x - by,
    y: box.y - by,
    width: Math.max(0, box.width + by * 2),
    height: Math.max(0, box.height + by * 2),
  };
  const grown = corners.map(([rx, ry]) =>
    rx > 0 && ry > 0 ? [Math.max(0, rx + by), Math.max(0, ry + by)] : [0, 0],
  ) as Corners;
  const [first] = grown;
  const even = grown.every(([rx, ry]) => rx === first[0] && ry === first[1]);
  if (!even) return element("path", { d: rounded(at, grown) });
  return element("rect", {
    x: n(at.x),
    y: n(at.y),
    width: n(at.width),
    height: n(at.height),
    ...(first[0] > 0 && { rx: n(first[0]) }),
    ...(first[0] > 0 && first[1] !== first[0] && { ry: n(first[1]) }),
  });
}

/** Colours in order, with the opacity of the paint, the way CSS mixes them (premultiplied). */
function stopsOf(g: FillGradient, opacity: number, color: Color) {
  let last = 0;
  return g.stops.map((stop) => {
    // CSS never lets a stop come before the one ahead of it.
    last = Math.max(last, stop.at);
    const c = parseColor(color(stop.color) ?? NONE) ?? CLEAR;
    return { at: last, c: { ...c, a: c.a * opacity } };
  });
}

function mix(a: Rgba, b: Rgba, t: number): Rgba {
  const alpha = a.a + (b.a - a.a) * t;
  if (alpha <= 0) return CLEAR;
  const at = (k: "r" | "g" | "b") => (a[k] * a.a * (1 - t) + b[k] * b.a * t) / alpha;
  return { r: at("r"), g: at("g"), b: at("b"), a: alpha };
}

const STEPS = 8;

/** SVG mixes colour and opacity apart, so a fade needs its true in-between colours. */
export function gradientStops(g: FillGradient, opacity: number, color: Color): ElementNode[] {
  const stops = stopsOf(g, opacity, color);
  const out: { at: number; c: Rgba }[] = [];
  stops.forEach((s, i) => {
    const before = stops[i - 1];
    if (before && before.c.a !== s.c.a && s.at > before.at) {
      for (let k = 0; k <= STEPS; k++) {
        const t = k === 0 ? 0.0001 : k === STEPS ? 0.9999 : k / STEPS;
        out.push({ at: before.at + (s.at - before.at) * t, c: mix(before.c, s.c, t) });
      }
    } else out.push(s);
  });
  return out.map((s) =>
    element("stop", { offset: `${n(s.at)}%`, ...inked("stop-color", s.c, "stop-opacity") }),
  );
}

/** SVG has no conic gradient: one wedge for every degree, cut to the shape of the box. */
function conic(g: FillGradient, opacity: number, box: Box, color: Color, clip: string) {
  const stops = stopsOf(g, opacity, color);
  const cx = box.x + ((g.x ?? 50) / 100) * box.width;
  const cy = box.y + ((g.y ?? 50) / 100) * box.height;
  const reach = Math.hypot(
    Math.max(cx - box.x, box.x + box.width - cx),
    Math.max(cy - box.y, box.y + box.height - cy),
  );
  const r = reach * 1.01;
  const at = (percent: number): Rgba => {
    let before = stops[0];
    for (const stop of stops) {
      if (stop.at >= percent) {
        return !before || stop.at === before.at
          ? stop.c
          : mix(before.c, stop.c, (percent - before.at) / (stop.at - before.at));
      }
      before = stop;
    }
    return before?.c ?? CLEAR;
  };
  const point = (degrees: number) => {
    const a = (((g.angle ?? 0) + degrees) * Math.PI) / 180;
    return `${n(cx + Math.sin(a) * r)} ${n(cy - Math.cos(a) * r)}`;
  };
  const wedges = Array.from({ length: 360 }, (_, i) =>
    element("path", {
      d: `M${n(cx)} ${n(cy)}L${point(i)}L${point(i + 1)}Z`,
      ...inked("fill", at((i + 0.5) / 3.6)),
    }),
  );
  // Without smoothing, neighbours meet exactly: no hairlines between them.
  return element("g", { "clip-path": clip, "shape-rendering": "crispEdges" }, wedges);
}

function patternFill(l: Pattern, box: Box, color: Color, define: Define): string | null {
  const c = parseColor(color(l.color) ?? NONE);
  if (!c || c.a === 0) return null;
  const ink = { ...c, a: c.a * (l.opacity ?? 1) };
  const fill = inked("fill", ink);
  if (l.pattern === "lines") {
    // The same line as `repeating-linear-gradient`: from one corner side to the other.
    const g = lineOf(l.angle ?? 45, box);
    const length = Math.hypot(g.x2 - g.x1, g.y2 - g.y1) || 1;
    const k = l.size / length;
    const stop = (at: number, paint: Rgba) =>
      element("stop", {
        offset: `${n((at / l.size) * 100)}%`,
        ...inked("stop-color", paint, "stop-opacity"),
      });
    const clear = { ...ink, a: 0 };
    return define(
      "linearGradient",
      {
        gradientUnits: "userSpaceOnUse",
        spreadMethod: "repeat",
        x1: n(g.x1),
        y1: n(g.y1),
        x2: n(g.x1 + (g.x2 - g.x1) * k),
        y2: n(g.y1 + (g.y2 - g.y1) * k),
      },
      [stop(0, ink), stop(l.weight, ink), stop(l.weight, clear), stop(l.size, clear)],
    );
  }
  const size = l.pattern === "checks" ? l.size * 2 : l.size;
  const rect = (x: number, y: number, width: number, height: number) =>
    element("rect", { x: n(x), y: n(y), width: n(width), height: n(height), ...fill });
  const marks =
    l.pattern === "dots"
      ? [element("circle", { cx: n(size / 2), cy: n(size / 2), r: n(l.weight + 0.25), ...fill })]
      : l.pattern === "grid"
        ? [rect(0, 0, size, l.weight), rect(0, 0, l.weight, size)]
        : // A quarter turn from the top, and again after a half turn.
          [rect(l.size, 0, l.size, l.size), rect(0, l.size, l.size, l.size)];
  return define(
    "pattern",
    {
      patternUnits: "userSpaceOnUse",
      x: n(box.x),
      y: n(box.y),
      width: n(size),
      height: n(size),
    },
    marks,
  );
}

/** CSS angles: 0deg points up, and the line is long enough to reach both corners. */
function lineOf(angle: number, box: Box) {
  const a = (angle * Math.PI) / 180;
  const half = (Math.abs(box.width * Math.sin(a)) + Math.abs(box.height * Math.cos(a))) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = Math.sin(a) * half;
  const dy = -Math.cos(a) * half;
  return { x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy };
}

/** One background paint (pictures are drawn by the caller). Null when there is nothing to see. */
export function paintLayer(
  layer: Exclude<BackgroundLayer, { type: "image" }>,
  box: Box,
  corners: Corners,
  color: Color,
  define: Define,
): ElementNode | null {
  const shape = boxShape(box, corners);
  const opacity = layer.opacity ?? 1;
  if (layer.type === "solid") {
    const c = parseColor(color(layer.color) ?? NONE);
    if (!c || c.a * opacity === 0) return null;
    Object.assign(shape.attrs, inked("fill", { ...c, a: c.a * opacity }));
    return shape;
  }
  if (layer.type === "pattern") {
    const fill = patternFill(layer, box, color, define);
    if (!fill) return null;
    shape.attrs.fill = fill;
    return shape;
  }
  const g = layer.gradient;
  if (g.type === "conic") {
    return conic(g, opacity, box, color, define("clipPath", {}, [boxShape(box, corners)]));
  }
  const stops = gradientStops(g, opacity, color);
  if (g.type === "radial") {
    const cx = box.x + ((g.x ?? 50) / 100) * box.width;
    const cy = box.y + ((g.y ?? 50) / 100) * box.height;
    const r = Math.hypot(
      Math.max(Math.abs(cx - box.x), Math.abs(box.x + box.width - cx)),
      Math.max(Math.abs(cy - box.y), Math.abs(box.y + box.height - cy)),
    );
    const attrs = { gradientUnits: "userSpaceOnUse", cx: n(cx), cy: n(cy), r: n(r) };
    shape.attrs.fill = define("radialGradient", attrs, stops);
    return shape;
  }
  const line = lineOf(g.angle ?? 180, box);
  shape.attrs.fill = define(
    "linearGradient",
    {
      gradientUnits: "userSpaceOnUse",
      x1: n(line.x1),
      y1: n(line.y1),
      x2: n(line.x2),
      y2: n(line.y2),
    },
    stops,
  );
  return shape;
}

/** True when nothing below the paint can be seen. */
export function covers(layer: BackgroundLayer, color: Color): boolean {
  if (layer.hidden || (layer.blend && layer.blend !== "normal")) return false;
  if (layer.type === "image" || layer.type === "pattern" || (layer.opacity ?? 1) < 1) return false;
  const solid = (value: unknown) => (parseColor(color(value) ?? NONE)?.a ?? 0) === 1;
  return layer.type === "solid"
    ? solid(layer.color)
    : layer.gradient.stops.every((s) => solid(s.color));
}

export type LineStyle = "solid" | "dashed" | "dotted";

/** Dash lengths as Chromium picks them: whole dashes that end at the corners. */
function dashes(
  style: LineStyle,
  width: number,
  length: number,
  closed: boolean,
): Record<string, string> {
  if (style === "solid") return {};
  const round = style === "dotted" && width > 3;
  const dash = style === "dotted" ? width : width >= 3 ? width * 2 : width * 3;
  const gap = style === "dotted" ? width : width >= 3 ? width : width * 2;
  const count = Math.max(1, Math.floor((closed ? length : length + gap) / (dash + gap)));
  const fit = (dashCount: number) => {
    const gaps = closed ? dashCount : dashCount - 1;
    return gaps > 0 ? (length - dashCount * dash) / gaps : gap;
  };
  const [few, many] = [fit(count), fit(count + 1)];
  const best = many <= 0 || Math.abs(few - gap) < Math.abs(many - gap) ? few : many;
  return round
    ? { "stroke-dasharray": `0 ${n(best + width)}`, "stroke-linecap": "round" }
    : { "stroke-dasharray": `${n(dash)} ${n(Math.max(0, best))}` };
}

/** One straight side with a dash pattern. `ends` keeps round dots inside the side. */
function side(
  from: [number, number],
  to: [number, number],
  width: number,
  style: LineStyle,
  ink: Record<string, string>,
) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const inset = style === "dotted" && width > 3 ? width / 2 : 0;
  const ux = length ? ((to[0] - from[0]) / length) * inset : 0;
  const uy = length ? ((to[1] - from[1]) / length) * inset : 0;
  return element("line", {
    x1: n(from[0] + ux),
    y1: n(from[1] + uy),
    x2: n(to[0] - ux),
    y2: n(to[1] - uy),
    ...ink,
    "stroke-width": n(width),
    ...dashes(style, width, length, false),
  });
}

export function dashedSide(
  box: Box,
  name: "top" | "right" | "bottom" | "left",
  width: number,
  style: LineStyle,
  ink: Record<string, string>,
): ElementNode {
  const h = width / 2;
  const { x, y } = box;
  const right = x + box.width;
  const bottom = y + box.height;
  const ends: Record<typeof name, [[number, number], [number, number]]> = {
    top: [
      [x, y + h],
      [right, y + h],
    ],
    right: [
      [right - h, y],
      [right - h, bottom],
    ],
    bottom: [
      [x, bottom - h],
      [right, bottom - h],
    ],
    left: [
      [x + h, y],
      [x + h, bottom],
    ],
  };
  return side(ends[name][0], ends[name][1], width, style, ink);
}

/** An even line inside the box edge, or `offset` further out for an outline. */
export function strokeRing(
  box: Box,
  corners: Corners,
  width: number,
  style: LineStyle,
  ink: Record<string, string>,
  offset = 0,
): ElementNode {
  const by = offset - width / 2;
  const square = corners.every(([rx]) => rx <= 0);
  if (style !== "solid" && square) {
    const edge: Box = {
      x: box.x - offset,
      y: box.y - offset,
      width: box.width + offset * 2,
      height: box.height + offset * 2,
    };
    return element(
      "g",
      {},
      (["top", "right", "bottom", "left"] as const).map((s) =>
        dashedSide(edge, s, width, style, ink),
      ),
    );
  }
  const shape = boxShape(box, corners, by);
  const mean = corners.reduce((sum, [rx, ry]) => sum + Math.max(0, (rx + ry) / 2 + by), 0) / 4;
  const length = 2 * (box.width + box.height + by * 4) - 8 * mean + 2 * Math.PI * Math.max(0, mean);
  Object.assign(shape.attrs, {
    fill: "none",
    ...ink,
    "stroke-width": n(width),
    ...dashes(style, width, length, true),
  });
  return shape;
}

const big = (box: Box, by: number) =>
  `M${n(box.x - by)} ${n(box.y - by)}h${n(box.width + by * 2)}v${n(box.height + by * 2)}h${n(-box.width - by * 2)}Z`;

/** Everything except the box: what a box shadow may cover when the box itself is see-through. */
export const outsideClip = (box: Box, corners: Corners, define: Define): string =>
  define("clipPath", {}, [
    element("path", { d: big(box, 4000) + rounded(box, corners), "clip-rule": "evenodd" }),
  ]);

/** A shadow cast inwards from the edges of the box. */
export function insetShadow(
  layer: { x: number; y: number; blur: number; spread: number; color: string },
  box: Box,
  corners: Corners,
  define: Define,
  blurFilter: (deviation: number) => string,
): ElementNode {
  const s = layer.spread;
  const hole: Box = {
    x: box.x + layer.x + s,
    y: box.y + layer.y + s,
    width: Math.max(0, box.width - s * 2),
    height: Math.max(0, box.height - s * 2),
  };
  const inner = corners.map(([rx, ry]) => [Math.max(0, rx - s), Math.max(0, ry - s)]) as Corners;
  const ring = element("path", {
    d: big(box, layer.blur * 2 + Math.abs(layer.x) + Math.abs(layer.y) + 10) + rounded(hole, inner),
    "fill-rule": "evenodd",
    ...inked("fill", parseColor(layer.color) ?? CLEAR),
    ...(layer.blur > 0 && { filter: blurFilter(layer.blur / 2) }),
  });
  return element("g", { "clip-path": define("clipPath", {}, [boxShape(box, corners)]) }, [ring]);
}

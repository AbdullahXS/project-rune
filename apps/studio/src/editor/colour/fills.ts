/** An element's background as one list of paints, whichever style properties hold it. */
import {
  type BackgroundLayer,
  backgroundLayersOf,
  type FillGradient,
  resolveToken,
  type StyleKey,
  type StyleProps,
  type VisualDNA,
} from "@rune/document";
import { gradientCss } from "@rune/graphics";
import type { StyleChange } from "../inspector/style-context.tsx";
import { alike } from "./alike.ts";
import { hexOf, parseAny, type Rgba } from "./maths.ts";

export type Fill = BackgroundLayer;
export type Colour = string | { token: string };

export const FILL_KEYS = [
  "backgroundColor",
  "backgroundGradient",
  "backgroundAsset",
  "backgroundLayers",
] as const satisfies readonly StyleKey[];

/** Top paint first; the background colour is the last one. */
export function readFills(style: StyleProps): Fill[] {
  const colour = style.backgroundColor;
  return [
    ...backgroundLayersOf(style),
    ...(colour !== undefined && colour !== "transparent"
      ? [{ type: "solid" as const, color: colour }]
      : []),
  ];
}

const plain = (f: Fill) =>
  !f.hidden &&
  (f.blend ?? "normal") === "normal" &&
  !("opacity" in f && f.opacity !== undefined && f.opacity < 1);

/** Paints that the single properties can hold, so older versions of Rune show them too. */
function single(layers: Fill[]): StyleProps | null {
  const [a, b] = layers;
  if (layers.length > 2 || !layers.every(plain)) return null;
  const out: StyleProps = {};
  const gradient = a?.type === "gradient" ? a : undefined;
  const image = [a, b].find((l) => l?.type === "image");
  if (layers.length !== (gradient ? 1 : 0) + (image ? 1 : 0)) return null;
  if (gradient) {
    const { type, angle, x, y, stops } = gradient.gradient;
    if (type === "conic" || x !== undefined || y !== undefined) return null;
    out.backgroundGradient = { type, stops, ...(angle !== undefined && { angle }) };
  }
  if (image?.type === "image") {
    const { type: _type, hidden: _hidden, blend: _blend, ...asset } = image;
    out.backgroundAsset = asset;
  }
  return out;
}

/**
 * The change that gives an element these paints. `wider` holds what it takes over from larger
 * screen sizes or its normal state; a smaller one has to say when it wants none of that.
 */
export function writeFills(
  fills: Fill[],
  wider: StyleProps | null,
  /** Say everything, for several elements that take over different paints. */
  explicit = false,
): StyleChange {
  const bottom = fills.at(-1);
  const colour = bottom?.type === "solid" && plain(bottom) ? bottom.color : undefined;
  const layers = colour === undefined ? fills : fills.slice(0, -1);
  const set: StyleProps = {};
  if (colour !== undefined) set.backgroundColor = colour;
  else if (wider?.backgroundColor !== undefined) set.backgroundColor = "transparent";
  if (wider && (explicit || !alike(layers, backgroundLayersOf(wider))))
    set.backgroundLayers = layers;
  else if (!wider) Object.assign(set, single(layers) ?? { backgroundLayers: layers });
  const unset = FILL_KEYS.filter((k) => !(k in set));
  return { ...(Object.keys(set).length > 0 && { set }), unset };
}

// ── looks ─────────────────────────────────────────────────────────────────────

export function solidOf(dna: VisualDNA, colour: Colour): string {
  if (typeof colour === "string") return colour;
  const value = resolveToken(dna, colour.token);
  return typeof value === "object" && value !== null && "value" in value
    ? String(value.value)
    : "transparent";
}

const faded = (dna: VisualDNA, colour: Colour, opacity = 1): string => {
  const c = parseAny(solidOf(dna, colour));
  return c ? hexOf({ ...c, a: c.a * opacity }) : "transparent";
};

export function gradientImage(dna: VisualDNA, g: FillGradient, opacity = 1): string {
  const stops = g.stops.map((s) => `${faded(dna, s.color, opacity)} ${s.at}%`).join(", ");
  const at = `at ${g.x ?? 50}% ${g.y ?? 50}%`;
  if (g.type === "conic") return `conic-gradient(from ${g.angle ?? 0}deg ${at}, ${stops})`;
  if (g.type === "radial") return `radial-gradient(circle ${at}, ${stops})`;
  return gradientCss({ ...g, type: "linear" }, (c) => faded(dna, c, opacity));
}

/** A small picture of the paint, as a CSS background. */
export function fillImage(dna: VisualDNA, fill: Fill, url?: string | undefined): string {
  switch (fill.type) {
    case "solid": {
      const c = faded(dna, fill.color, fill.opacity);
      return `linear-gradient(${c}, ${c})`;
    }
    case "gradient":
      return gradientImage(dna, fill.gradient, fill.opacity);
    case "image":
      return url ? `url("${url}") center / cover` : "none";
    case "pattern": {
      const c = faded(dna, fill.color, fill.opacity);
      switch (fill.pattern) {
        case "dots":
          return `radial-gradient(circle, ${c} 1.5px, transparent 2px) 0 0 / 6px 6px`;
        case "grid":
          return `linear-gradient(${c} 1px, transparent 1px) 0 0 / 6px 6px, linear-gradient(90deg, ${c} 1px, transparent 1px) 0 0 / 6px 6px`;
        case "checks":
          return `repeating-conic-gradient(${c} 0 25%, transparent 0 50%) 0 0 / 8px 8px`;
        case "lines":
          return `repeating-linear-gradient(${fill.angle ?? 45}deg, ${c} 0 1px, transparent 1px 5px)`;
      }
    }
  }
}

export function fillName(fill: Fill, asset?: string | undefined): string {
  switch (fill.type) {
    case "solid":
      return typeof fill.color === "string"
        ? fill.color.slice(0, 7)
        : fill.color.token.slice("color.".length);
    case "gradient":
      return { linear: "Linear", radial: "Radial", conic: "Conic" }[fill.gradient.type];
    case "image":
      return asset ?? "Picture";
    case "pattern":
      return { dots: "Dots", lines: "Lines", grid: "Grid", checks: "Checks" }[fill.pattern];
  }
}

// ── gradients ─────────────────────────────────────────────────────────────────

export type Stop = FillGradient["stops"][number];
export const MAX_STOPS = 8;

export const sorted = (stops: readonly Stop[]): Stop[] => [...stops].sort((a, b) => a.at - b.at);

/** The colour the gradient shows at a place, for a stop added there. */
export function colourAt(dna: VisualDNA, stops: readonly Stop[], at: number): string {
  const list = sorted(stops);
  const next = list.findIndex((s) => s.at >= at);
  const b = list[next < 0 ? list.length - 1 : next];
  const a = list[next <= 0 ? (next < 0 ? list.length - 1 : 0) : next - 1];
  const from = a && parseAny(solidOf(dna, a.color));
  const to = b && parseAny(solidOf(dna, b.color));
  if (!a || !b || !from || !to) return "#808080";
  const t = b.at === a.at ? 0 : (at - a.at) / (b.at - a.at);
  const alpha = from.a + (to.a - from.a) * t;
  const mix = (k: "r" | "g" | "b") =>
    alpha === 0 ? from[k] : (from[k] * from.a * (1 - t) + to[k] * to.a * t) / alpha;
  return hexOf({ r: mix("r"), g: mix("g"), b: mix("b"), a: alpha } satisfies Rgba);
}

export const reversed = (stops: readonly Stop[]): Stop[] =>
  sorted(stops.map((s) => ({ ...s, at: 100 - s.at })));

const byRole = (dna: VisualDNA, role: string) =>
  Object.keys(dna.color).find((k) => dna.color[k]?.role === role);

/** The project's strong colours: the accent first, then the others that are not neutral. */
export function brandColours(dna: VisualDNA): { token: string }[] {
  const accent = byRole(dna, "accent");
  const others = Object.keys(dna.color).filter((k) => {
    const c = parseAny(dna.color[k]?.value ?? "");
    if (!c || k === accent || dna.color[k]?.role === "on-accent") return false;
    return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) > 40;
  });
  const keys = [...(accent ? [accent] : []), ...others];
  const list = keys.length > 0 ? keys : Object.keys(dna.color).slice(0, 1);
  return list.map((k) => ({ token: `color.${k}` }));
}

/** Ready gradients out of the project's own colours. */
export function gradientPresets(dna: VisualDNA): Stop[][] {
  const colours: Colour[] = brandColours(dna).slice(0, 4);
  const [first = "#808080", second] = colours;
  const text = byRole(dna, "text");
  const surface = byRole(dna, "surface") ?? byRole(dna, "bg");
  const pair = (a: Colour, b: Colour): Stop[] => [
    { color: a, at: 0 },
    { color: b, at: 100 },
  ];
  return [
    ...(second ? [pair(first, second)] : []),
    ...(text ? [pair(first, { token: `color.${text}` })] : []),
    ...(surface ? [pair(first, { token: `color.${surface}` })] : []),
    pair(first, "transparent"),
    ...(colours.length > 2
      ? [colours.map((color, i) => ({ color, at: Math.round((i / (colours.length - 1)) * 100) }))]
      : []),
  ].slice(0, 5);
}

/** Changes what a paint is, keeping the colours it already has. */
export function convertFill(dna: VisualDNA, from: Fill, to: string): Fill | null {
  const colour: Colour =
    from.type === "gradient"
      ? (from.gradient.stops[0]?.color ?? "#808080")
      : from.type === "image"
        ? (brandColours(dna)[0] ?? "#808080")
        : from.color;
  const kept = {
    ...(from.hidden && { hidden: true }),
    ...(from.blend && { blend: from.blend }),
  };
  switch (to) {
    case "solid":
      return { type: "solid", color: colour, ...kept };
    case "linear":
    case "radial":
    case "conic": {
      const stops: Stop[] =
        from.type === "gradient"
          ? from.gradient.stops
          : [
              { color: colour, at: 0 },
              { color: brandColours(dna).find((c) => !alike(c, colour)) ?? "transparent", at: 100 },
            ];
      const angle = from.type === "gradient" ? from.gradient.angle : undefined;
      return {
        type: "gradient",
        gradient: { type: to, stops, ...(to !== "radial" && { angle: angle ?? 180 }) },
        ...kept,
      };
    }
    case "pattern":
      return { type: "pattern", pattern: "dots", color: colour, size: 24, weight: 2, ...kept };
    default:
      return null;
  }
}

// ── moods ─────────────────────────────────────────────────────────────────────

export interface Mood {
  id: string;
  label: string;
  layers: Fill[];
}

/** Quiet backgrounds from the project's colours. Text that read well before still does. */
export function moodsOf(dna: VisualDNA): Mood[] {
  const [first = { token: "" }, second = first] = brandColours(dna);
  if (!first.token) return [];
  const glow = (color: Colour, x: number, y: number, opacity: number): Fill => ({
    type: "gradient",
    opacity,
    gradient: {
      type: "radial",
      x,
      y,
      stops: [
        { color, at: 0 },
        { color: "transparent", at: 62 },
      ],
    },
  });
  const mark = (pattern: "dots" | "grid" | "lines", size: number, weight: number): Fill => ({
    type: "pattern",
    pattern,
    color: first,
    size,
    weight,
    opacity: 0.16,
  });
  return [
    { id: "plain", label: "Plain", layers: [] },
    { id: "tint", label: "Tint", layers: [{ type: "solid", color: first, opacity: 0.08 }] },
    { id: "dawn", label: "Dawn", layers: [glow(first, 50, 0, 0.22)] },
    {
      id: "aurora",
      label: "Aurora",
      layers: [glow(first, 0, 0, 0.22), glow(second, 100, 100, 0.2)],
    },
    { id: "dots", label: "Dots", layers: [mark("dots", 22, 1.5)] },
    { id: "grid", label: "Grid", layers: [glow(first, 50, 0, 0.12), mark("grid", 40, 1)] },
  ];
}

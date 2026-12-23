/** An element's effects as one list, whichever style properties hold them. */
import {
  isTokenRef,
  resolveToken,
  type StyleKey,
  type StyleProps,
  type VisualDNA,
} from "@rune/document";
import type { StyleChange } from "../inspector/style-context.tsx";
import { alike } from "./alike.ts";
import { hexOf, parseAny } from "./maths.ts";

export type Layer = Extract<NonNullable<StyleProps["boxShadow"]>, unknown[]>[number];
export type Filter = NonNullable<StyleProps["filter"]>;
export type Clip = NonNullable<StyleProps["clipShape"]>;

export const EFFECT_KEYS = [
  "boxShadow",
  "filter",
  "backdropBlur",
  "clipShape",
  "hiddenEffects",
] as const satisfies readonly StyleKey[];
/** What "Copy effects" takes along. */
export const COPIED_KEYS = [
  ...EFFECT_KEYS,
  "opacity",
  "mixBlendMode",
] as const satisfies readonly StyleKey[];

export const ADJUSTMENTS = [
  "brightness",
  "contrast",
  "saturate",
  "grayscale",
  "hueRotate",
] as const;
export type Adjustments = Pick<Filter, (typeof ADJUSTMENTS)[number]>;

export type Effect = { hidden: boolean } & (
  | { kind: "brand"; token: string }
  | { kind: "depth"; depth: Depth }
  | { kind: "drop" | "inner" | "glow"; index: number; layer: Layer }
  | { kind: "shape"; value: NonNullable<Filter["dropShadow"]> }
  | { kind: "blur"; value: number }
  | { kind: "backdrop"; value: number }
  | { kind: "adjust"; value: Adjustments }
  | { kind: "mask"; value: Clip }
);
export type EffectKind = Effect["kind"];

// ── depth: a soft shadow in several layers from one height ────────────────────

export interface Depth {
  /** How far the element floats, in pixels. */
  height: number;
  /** Where the light comes from: 0 is above, 90 the right. */
  light: number;
  /** Darkness of each layer in percent. */
  strength: number;
  /** Six-digit hex. */
  colour: string;
}
export const FIRST_DEPTH: Depth = { height: 16, light: 0, strength: 7, colour: "#000000" };
const PARTS = [0.125, 0.25, 0.5, 1];

const near = (n: number) => Math.round(n * 100) / 100 || 0;

export function depthLayers({ height, light, strength, colour }: Depth): Layer[] {
  if (height <= 0) return [];
  const a = (light * Math.PI) / 180;
  const c = parseAny(colour) ?? { r: 0, g: 0, b: 0, a: 1 };
  const color = hexOf({ ...c, a: Math.min(0.99, strength / 100) });
  return PARTS.map((part) => {
    const d = height * part;
    return {
      x: near(-Math.sin(a) * d),
      y: near(Math.cos(a) * d),
      blur: near(d * 1.8),
      spread: near(-d * 0.12),
      color,
    };
  });
}

/** The depth that made these layers, or null when something else did. */
export function readDepth(layers: readonly Layer[]): Depth | null {
  const last = layers.at(-1);
  if (layers.length !== PARTS.length || !last) return null;
  const c = parseAny(last.color);
  if (!c) return null;
  const depth: Depth = {
    height: Math.round(Math.hypot(last.x, last.y)),
    light: (Math.round((Math.atan2(-last.x, last.y) * 180) / Math.PI) + 360) % 360,
    strength: Math.round(c.a * 100),
    colour: hexOf({ ...c, a: 1 }),
  };
  const bare = layers.map(({ hidden: _hidden, ...l }) => l);
  return alike(bare, depthLayers(depth)) ? depth : null;
}

// ── reading ───────────────────────────────────────────────────────────────────

const kindOf = (l: Layer) =>
  l.inset ? "inner" : l.x === 0 && l.y === 0 && l.blur > 0 ? "glow" : "drop";

const adjustmentsIn = (f: Filter | undefined): Adjustments | null => {
  const found = Object.fromEntries(
    ADJUSTMENTS.flatMap((k) => (f?.[k] === undefined ? [] : [[k, f[k]]])),
  );
  return Object.keys(found).length > 0 ? found : null;
};

export function readEffects(style: StyleProps): Effect[] {
  const out: Effect[] = [];
  const shadow = style.boxShadow;
  if (isTokenRef(shadow)) out.push({ kind: "brand", token: shadow.token, hidden: false });
  else if (Array.isArray(shadow)) {
    // Depth stands below shadows added on top of it.
    const from = shadow.length - PARTS.length;
    const depth = from >= 0 ? readDepth(shadow.slice(from)) : null;
    shadow.slice(0, depth ? from : undefined).forEach((layer, index) => {
      out.push({ kind: kindOf(layer), index, layer, hidden: layer.hidden === true });
    });
    if (depth) out.push({ kind: "depth", depth, hidden: shadow.at(-1)?.hidden === true });
  }
  const off = style.hiddenEffects;
  for (const [filter, hidden] of [
    [style.filter, false],
    [off?.filter, true],
  ] as const) {
    if (filter?.dropShadow) out.push({ kind: "shape", value: filter.dropShadow, hidden });
    if (filter?.blur) out.push({ kind: "blur", value: filter.blur, hidden });
    const value = adjustmentsIn(filter);
    if (value) out.push({ kind: "adjust", value, hidden });
  }
  if (style.backdropBlur) out.push({ kind: "backdrop", value: style.backdropBlur, hidden: false });
  if (off?.backdropBlur) out.push({ kind: "backdrop", value: off.backdropBlur, hidden: true });
  if (style.clipShape && style.clipShape.type !== "none") {
    out.push({ kind: "mask", value: style.clipShape, hidden: false });
  }
  if (off?.clipShape) out.push({ kind: "mask", value: off.clipShape, hidden: true });
  return out;
}

// ── writing ───────────────────────────────────────────────────────────────────

/** Shadow layers from the list, in its order. Depth always comes last. */
function shadowsOf(effects: readonly Effect[]): Layer[] {
  const layers: Layer[] = [];
  let depth: Layer[] = [];
  for (const e of effects) {
    const mark = e.hidden ? { hidden: true } : {};
    if (e.kind === "depth") depth = depthLayers(e.depth).map((l) => ({ ...l, ...mark }));
    else if (e.kind === "drop" || e.kind === "inner" || e.kind === "glow") {
      const { hidden: _hidden, ...layer } = e.layer;
      layers.push({ ...layer, ...mark });
    }
  }
  return [...layers, ...depth];
}

/** The change that gives an element these effects; `wider` as for fills. */
export function writeEffects(effects: readonly Effect[], wider: StyleProps | null): StyleChange {
  const set: StyleProps = {};
  const filter: Filter = {};
  const off: NonNullable<StyleProps["hiddenEffects"]> = {};
  const offFilter: Filter = {};
  const brand = effects.find((e) => e.kind === "brand");
  const layers = shadowsOf(effects);
  if (layers.length > 0) set.boxShadow = layers.slice(0, 10);
  else if (brand?.kind === "brand") set.boxShadow = { token: brand.token };
  else if (wider?.boxShadow !== undefined && wider.boxShadow !== "none") set.boxShadow = "none";
  for (const e of effects) {
    const f = e.hidden ? offFilter : filter;
    const top = e.hidden ? off : set;
    if (e.kind === "shape") f.dropShadow = e.value;
    if (e.kind === "blur") f.blur = e.value;
    if (e.kind === "adjust") Object.assign(f, e.value);
    if (e.kind === "backdrop") top.backdropBlur = e.value;
    if (e.kind === "mask") top.clipShape = e.value;
  }
  if (Object.keys(filter).length > 0) set.filter = filter;
  else if (wider?.filter) set.filter = { blur: 0 };
  if (set.backdropBlur === undefined && wider?.backdropBlur) set.backdropBlur = 0;
  if (!set.clipShape && wider?.clipShape) set.clipShape = { type: "none" };
  if (Object.keys(offFilter).length > 0) off.filter = offFilter;
  if (Object.keys(off).length > 0 || wider?.hiddenEffects) set.hiddenEffects = off;
  const unset = EFFECT_KEYS.filter((k) => !(k in set));
  return { ...(Object.keys(set).length > 0 && { set }), unset };
}

/** A brand shadow as layers of the element's own, to change it or add to it. */
export function ownShadow(dna: VisualDNA, effects: readonly Effect[]): Effect[] {
  return effects.flatMap((e): Effect[] => {
    if (e.kind !== "brand") return [e];
    const layers = resolveToken(dna, e.token);
    return Array.isArray(layers) ? readEffects({ boxShadow: layers as Layer[] }) : [];
  });
}

export const NAMES: Record<EffectKind, string> = {
  brand: "Brand shadow",
  depth: "Depth",
  drop: "Drop shadow",
  inner: "Inner shadow",
  glow: "Glow",
  shape: "Shape shadow",
  blur: "Blur",
  backdrop: "Background blur",
  adjust: "Adjust",
  mask: "Mask",
};

/** A new effect that can be seen at once. `accent` colours a glow. */
export function newEffect(kind: EffectKind, accent: string): Effect | null {
  const hidden = false;
  const layer = { x: 0, y: 4, blur: 12, spread: 0, color: "#00000040" };
  switch (kind) {
    case "depth":
      return { kind, depth: FIRST_DEPTH, hidden };
    case "drop":
      return { kind, index: 0, layer, hidden };
    case "inner":
      return { kind, index: 0, layer: { ...layer, y: 2, blur: 6, inset: true }, hidden };
    case "glow": {
      const c = parseAny(accent) ?? { r: 61, g: 90, b: 254, a: 1 };
      const color = hexOf({ ...c, a: 0.6 });
      return { kind, index: 0, layer: { x: 0, y: 0, blur: 32, spread: 0, color }, hidden };
    }
    case "shape":
      return { kind, value: { x: 0, y: 4, blur: 8, color: "#00000059" }, hidden };
    case "blur":
      return { kind, value: 6, hidden };
    case "backdrop":
      return { kind, value: 16, hidden };
    case "adjust":
      return { kind, value: { brightness: 1.05, contrast: 1.05, saturate: 1.15 }, hidden };
    case "mask":
      return { kind, value: { type: "circle", radius: 50, x: 50, y: 50 }, hidden };
    case "brand":
      return null;
  }
}

/** Shadow looks to start from, next to the project's own. */
export function shadowPresets(accent: string): { name: string; layers: Layer[] }[] {
  const depth = (height: number, strength: number) =>
    depthLayers({ ...FIRST_DEPTH, height, strength });
  const c = parseAny(accent) ?? { r: 61, g: 90, b: 254, a: 1 };
  const tint = (a: number) => hexOf({ ...c, a });
  return [
    { name: "Resting", layers: depth(6, 5) },
    { name: "Raised", layers: depth(18, 6) },
    { name: "Floating", layers: depth(48, 7) },
    {
      name: "Crisp",
      layers: [
        { x: 0, y: 0, blur: 0, spread: 1, color: "#00000014" },
        { x: 0, y: 2, blur: 4, spread: 0, color: "#0000001f" },
      ],
    },
    {
      name: "Tinted",
      layers: [{ x: 0, y: 12, blur: 28, spread: -6, color: tint(0.55) }],
    },
    { name: "Halo", layers: [{ x: 0, y: 0, blur: 36, spread: 2, color: tint(0.5) }] },
    {
      name: "Pressed",
      layers: [
        { x: 0, y: 2, blur: 5, spread: 0, color: "#00000033", inset: true },
        { x: 0, y: -1, blur: 0, spread: 0, color: "#ffffff40", inset: true },
      ],
    },
    { name: "Block", layers: [{ x: 5, y: 5, blur: 0, spread: 0, color: "#000000" }] },
  ];
}

export const shadowCss = (layers: readonly Layer[]): string =>
  layers
    .filter((l) => !l.hidden)
    .map((l) => `${l.inset ? "inset " : ""}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px ${l.color}`)
    .join(", ") || "none";

export const LOOKS: { name: string; value: Adjustments }[] = [
  { name: "Vivid", value: { saturate: 1.5, contrast: 1.08 } },
  { name: "Soft", value: { contrast: 0.85, brightness: 1.08, saturate: 0.9 } },
  { name: "Mono", value: { grayscale: 1, contrast: 1.1 } },
  { name: "Faded", value: { saturate: 0.55, contrast: 0.9, brightness: 1.1 } },
  { name: "Warm", value: { hueRotate: -14, saturate: 1.15, brightness: 1.03 } },
  { name: "Cool", value: { hueRotate: 16, saturate: 0.95 } },
  { name: "Stark", value: { contrast: 1.6, saturate: 1.1 } },
  { name: "Night", value: { brightness: 0.75, saturate: 0.85, contrast: 1.1 } },
];

export const adjustCss = (a: Adjustments): string =>
  [
    ...(["brightness", "contrast", "saturate", "grayscale"] as const).flatMap((k) =>
      a[k] === undefined ? [] : [`${k}(${a[k]})`],
    ),
    ...(a.hueRotate === undefined ? [] : [`hue-rotate(${a.hueRotate}deg)`]),
  ].join(" ") || "none";

const poly = (...points: [number, number][]): Clip => ({ type: "polygon", points });
export const MASKS: { name: string; value: Clip }[] = [
  { name: "Circle", value: { type: "circle", radius: 50, x: 50, y: 50 } },
  { name: "Ellipse", value: { type: "ellipse", radiusX: 50, radiusY: 35, x: 50, y: 50 } },
  { name: "Inset", value: { type: "inset", top: 8, right: 8, bottom: 8, left: 8, round: 12 } },
  { name: "Triangle", value: poly([50, 0], [100, 100], [0, 100]) },
  { name: "Diamond", value: poly([50, 0], [100, 50], [50, 100], [0, 50]) },
  { name: "Hexagon", value: poly([25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]) },
  { name: "Slant", value: poly([12, 0], [100, 0], [88, 100], [0, 100]) },
  { name: "Arrow", value: poly([0, 0], [80, 0], [100, 50], [80, 100], [0, 100], [20, 50]) },
];

export function maskCss(clip: Clip): string {
  switch (clip.type) {
    case "circle":
      return `circle(${clip.radius}% at ${clip.x}% ${clip.y}%)`;
    case "ellipse":
      return `ellipse(${clip.radiusX}% ${clip.radiusY}% at ${clip.x}% ${clip.y}%)`;
    case "inset":
      return `inset(${clip.top}% ${clip.right}% ${clip.bottom}% ${clip.left}%)`;
    case "polygon":
      return `polygon(${clip.points.map(([x, y]) => `${x}% ${y}%`).join(", ")})`;
    case "none":
      return "none";
  }
}

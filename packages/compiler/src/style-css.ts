import {
  ALIGN_CONTENT_VALUES,
  BLEND_MODE_VALUES,
  BORDER_STYLE_VALUES,
  isTokenRef,
  JUSTIFY_ITEMS_VALUES,
  JUSTIFY_SELF_VALUES,
  LIST_STYLE_POSITION_VALUES,
  LIST_STYLE_TYPE_VALUES,
  OVERFLOW_WRAP_VALUES,
  PIN_VALUES,
  parseTokenPath,
  type RuneNode,
  type StyleProps,
  TEXT_WRAP_VALUES,
  TRANSITION_PROPERTIES,
  WHITE_SPACE_VALUES,
  WORD_BREAK_VALUES,
} from "@rune/document";
import { backgroundDecls } from "./fill-css.ts";
import { gradientTextDecls, textDecls } from "./text.ts";
import { tokenVar } from "./tokens-css.ts";

export interface StyleContext {
  /** Declarations that put an element and what is in it into its token modes. */
  modes?: ((node: RuneNode) => string[]) | undefined;
  /** A node by id, for rules that depend on the component an instance shows. */
  node?: ((nodeId: string) => RuneNode | undefined) | undefined;
  /** Pixel size of an image asset, for crop and turn. */
  assetSize?: ((assetId: string) => { width: number; height: number } | undefined) | undefined;
  /** Resolve an asset id to a URL. Return undefined to skip the asset. */
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
}

const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const LENGTH = /^(?:-?\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh|svh|dvh)|auto)$/;

export function tokenOf(value: unknown, group: string): string | null {
  if (!isTokenRef(value)) return null;
  const parsed = parseTokenPath(value.token);
  return parsed && parsed.group === group ? tokenVar(value.token) : null;
}

export function cssColor(value: unknown): string | null {
  return color(value);
}

function color(value: unknown): string | null {
  if (typeof value === "string") return value === "transparent" || HEX.test(value) ? value : null;
  return tokenOf(value, "color");
}

function length(value: unknown, group?: string): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? `${value}px` : null;
  if (typeof value === "string") return LENGTH.test(value) ? value : null;
  return group ? tokenOf(value, group) : null;
}

/** Only these URL forms may reach a stylesheet. Returns the escaped CSS string body, or null. */
export function safeCssUrl(raw: string): string | null {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control chars is the point
  if (raw.length === 0 || raw.length > 4096 || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  const lower = raw.toLowerCase();
  const hasScheme = /^[a-z][a-z0-9+.-]*:/.test(lower);
  const allowed = hasScheme
    ? lower.startsWith("https:") ||
      lower.startsWith("blob:") ||
      lower.startsWith("data:image/") ||
      lower.startsWith("data:font/")
    : !raw.startsWith("//");
  if (!allowed) return null;
  return raw.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("<", "\\3c ");
}

type Kind = "raw" | "num" | "px" | "length" | "space" | "radius" | "color" | "enum";
type Decl = readonly [key: keyof StyleProps, prop: string, kind: Kind];

/** Allow-lists for `enum` declarations: the value must be one of these exact keywords. */
const ENUMS: Partial<Record<keyof StyleProps, readonly string[]>> = {
  overflowWrap: OVERFLOW_WRAP_VALUES,
  wordBreak: WORD_BREAK_VALUES,
  whiteSpace: WHITE_SPACE_VALUES,
  textWrap: TEXT_WRAP_VALUES,
  listStyleType: LIST_STYLE_TYPE_VALUES,
  listStylePosition: LIST_STYLE_POSITION_VALUES,
  alignContent: ALIGN_CONTENT_VALUES,
  justifyItems: JUSTIFY_ITEMS_VALUES,
  justifySelf: JUSTIFY_SELF_VALUES,
  mixBlendMode: BLEND_MODE_VALUES,
  borderTopStyle: BORDER_STYLE_VALUES,
  borderRightStyle: BORDER_STYLE_VALUES,
  borderBottomStyle: BORDER_STYLE_VALUES,
  borderLeftStyle: BORDER_STYLE_VALUES,
  outlineStyle: BORDER_STYLE_VALUES,
};

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const d = (key: keyof StyleProps, kind: Kind, prop = kebab(key)): Decl => [key, prop, kind];

/** Explicit property table. Order here is the emission order; unknown style keys are never emitted. */
const BEFORE_BACKGROUND: Decl[] = [
  d("display", "raw"),
  d("flexDirection", "raw"),
  d("flexWrap", "raw"),
  d("justifyContent", "raw"),
  d("alignItems", "raw"),
  d("alignSelf", "raw"),
  d("alignContent", "enum"),
  d("justifyItems", "enum"),
  d("justifySelf", "enum"),
  d("order", "num"),
  d("flexGrow", "num"),
  d("flexShrink", "num"),
  // gridColumns / gridColumnSpan handled separately
  d("gap", "space"),
  d("rowGap", "space"),
  d("columnGap", "space"),
  d("width", "length"),
  d("height", "length"),
  d("minWidth", "length"),
  d("minHeight", "length"),
  d("maxWidth", "length"),
  d("maxHeight", "length"),
  d("paddingTop", "space"),
  d("paddingRight", "space"),
  d("paddingBottom", "space"),
  d("paddingLeft", "space"),
  d("marginTop", "space"),
  d("marginRight", "space"),
  d("marginBottom", "space"),
  d("marginLeft", "space"),
  d("position", "raw"),
  d("top", "length"),
  d("right", "length"),
  d("bottom", "length"),
  d("left", "length"),
  d("zIndex", "num"),
  d("overflow", "raw"),
  d("backgroundColor", "color"),
];

const AFTER_TEXT_STYLE: Decl[] = [
  d("fontSize", "px"),
  d("fontWeight", "num"),
  d("lineHeight", "num"),
  // letterSpacing handled separately (em)
  d("textTransform", "raw"),
  d("textAlign", "raw"),
  d("textDecoration", "raw"),
  d("fontStyle", "raw"),
  d("overflowWrap", "enum"),
  d("wordBreak", "enum"),
  d("whiteSpace", "enum"),
  d("textWrap", "enum"),
  d("listStyleType", "enum"),
  d("listStylePosition", "enum"),
  d("color", "color"),
  d("borderWidth", "px"),
  d("borderStyle", "raw"),
  d("borderColor", "color"),
  d("borderRadius", "radius"),
  // Longhands come after the shorthands above so they override them.
  d("borderTopWidth", "px"),
  d("borderRightWidth", "px"),
  d("borderBottomWidth", "px"),
  d("borderLeftWidth", "px"),
  d("borderTopStyle", "enum"),
  d("borderRightStyle", "enum"),
  d("borderBottomStyle", "enum"),
  d("borderLeftStyle", "enum"),
  d("borderTopColor", "color"),
  d("borderRightColor", "color"),
  d("borderBottomColor", "color"),
  d("borderLeftColor", "color"),
  d("borderTopLeftRadius", "radius"),
  d("borderTopRightRadius", "radius"),
  d("borderBottomRightRadius", "radius"),
  d("borderBottomLeftRadius", "radius"),
  d("outlineWidth", "px"),
  d("outlineStyle", "enum"),
  d("outlineColor", "color"),
  d("outlineOffset", "px"),
  // boxShadow handled separately
  d("opacity", "num"),
  d("objectFit", "raw"),
  d("mixBlendMode", "enum"),
];

function decl(props: StyleProps, [key, prop, kind]: Decl): string | null {
  const v = props[key] as unknown;
  if (v === undefined || v === null) return null;
  let out: string | null = null;
  switch (kind) {
    case "raw":
      out = typeof v === "string" && /^[a-z-]+$/.test(v) ? v : null;
      break;
    case "num":
      out = typeof v === "number" && Number.isFinite(v) ? String(v) : null;
      break;
    case "px":
      out = typeof v === "number" && Number.isFinite(v) ? `${v}px` : null;
      break;
    case "length":
      out = length(v);
      break;
    case "space":
      out = length(v, "space");
      break;
    case "radius":
      out = length(v, "radius");
      break;
    case "color":
      out = color(v);
      break;
    case "enum":
      out = typeof v === "string" && ENUMS[key]?.includes(v) ? v : null;
      break;
  }
  return out === null ? null : `${prop}:${out}`;
}

const TRACK_LENGTH = /^(?:\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh|svh|dvh)|auto)$/;

function trackLength(v: unknown): string | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? `${v}px` : null;
  return typeof v === "string" && TRACK_LENGTH.test(v) ? v : null;
}

function fr(v: unknown): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const n = (v as { fr?: unknown }).fr;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? `${n}fr` : null;
}

function gridTrack(v: unknown): string | null {
  if (typeof v === "object" && v !== null && !Array.isArray(v) && "min" in v) {
    const { min, max } = v as { min?: unknown; max?: unknown };
    const lo = trackLength(min);
    const hi = fr(max) ?? trackLength(max);
    return lo !== null && hi !== null ? `minmax(${lo}, ${hi})` : null;
  }
  return fr(v) ?? trackLength(v);
}

/** Value for grid tracks in either direction, or null when absent/invalid/empty. Invalid tracks drop the whole list. */
function trackList(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 12) return null;
  const tracks = v.map(gridTrack);
  return tracks.every((t): t is string => t !== null) ? tracks.join(" ") : null;
}

const TRANSITION_PROPS: readonly string[] = TRANSITION_PROPERTIES;
/** A curve's four numbers as `cubic-bezier()`, or null when any is not a number. */
function curve(v: unknown): string | null {
  return Array.isArray(v) && v.length === 4 && v.every(finite)
    ? `cubic-bezier(${v.join(", ")})`
    : null;
}
const EASING_KEYWORDS = ["linear", "ease", "ease-in", "ease-out", "ease-in-out"];

function time(v: unknown): string | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? `${v}ms` : null;
  return tokenOf(v, "duration");
}

function transitionList(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 8) return null;
  const items: string[] = [];
  for (const t of v as Record<string, unknown>[]) {
    if (typeof t !== "object" || t === null) continue;
    const prop = typeof t.property === "string" && TRANSITION_PROPS.includes(t.property);
    const duration = time(t.duration);
    const easing =
      typeof t.easing === "string"
        ? EASING_KEYWORDS.includes(t.easing)
          ? t.easing
          : null
        : (curve(t.easing) ?? tokenOf(t.easing, "easing"));
    if (!prop || duration === null || easing === null) continue;
    const delay = t.delay === undefined ? null : time(t.delay);
    items.push(`${t.property} ${duration} ${easing}${delay === null ? "" : ` ${delay}`}`);
  }
  return items.length > 0 ? items.join(", ") : null;
}

function transformString(v: unknown): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const t = v as Record<string, unknown>;
  const parts: string[] = [];
  for (const [key, fn] of [
    ["translateX", "translateX"],
    ["translateY", "translateY"],
  ] as const) {
    const l = t[key] === undefined ? null : length(t[key]);
    if (l !== null && l !== "auto") parts.push(`${fn}(${l})`);
  }
  const inRange = (x: unknown, lo: number, hi: number): x is number =>
    typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
  const size = inRange(t.scale, 0.1, 4) ? t.scale : null;
  if (t.flipX === true || t.flipY === true) {
    const by = size ?? 1;
    parts.push(`scale(${t.flipX === true ? -by : by}, ${t.flipY === true ? -by : by})`);
  } else if (size !== null) parts.push(`scale(${size})`);
  if (inRange(t.rotate, -360, 360)) parts.push(`rotate(${t.rotate}deg)`);
  return parts.length > 0 ? parts.join(" ") : null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function filterString(v: StyleProps["filter"]): string | null {
  if (typeof v !== "object" || v === null) return null;
  const parts: string[] = [];
  if (finite(v.blur)) parts.push(`blur(${v.blur}px)`);
  for (const fn of ["brightness", "contrast", "saturate", "grayscale"] as const) {
    if (finite(v[fn])) parts.push(`${fn}(${v[fn]})`);
  }
  if (finite(v.hueRotate)) parts.push(`hue-rotate(${v.hueRotate}deg)`);
  const s = v.dropShadow;
  if (s && [s.x, s.y, s.blur].every(finite)) {
    const paint = color(s.color);
    if (paint !== null) parts.push(`drop-shadow(${s.x}px ${s.y}px ${s.blur}px ${paint})`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}

function clipPath(v: StyleProps["clipShape"]): string | null {
  if (typeof v !== "object" || v === null) return null;
  const pct = (...values: unknown[]) => (values.every(finite) ? values.map((n) => `${n}%`) : null);
  switch (v.type) {
    case "none":
      return "none";
    case "circle": {
      const p = pct(v.radius, v.x, v.y);
      return p && `circle(${p[0]} at ${p[1]} ${p[2]})`;
    }
    case "ellipse": {
      const p = pct(v.radiusX, v.radiusY, v.x, v.y);
      return p && `ellipse(${p[0]} ${p[1]} at ${p[2]} ${p[3]})`;
    }
    case "inset": {
      const p = pct(v.top, v.right, v.bottom, v.left);
      return p && `inset(${p.join(" ")}${finite(v.round) ? ` round ${v.round}px` : ""})`;
    }
    case "polygon": {
      const points = v.points.map(([x, y]) => pct(x, y));
      return points.every((p) => p !== null)
        ? `polygon(${points.map((p) => p.join(" ")).join(", ")})`
        : null;
    }
    default:
      return null;
  }
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`;
const percent = (v: number, of: number) => `${Math.round((v / of) * 100000) / 1000}%`;

/**
 * One axis of a pinned element. The stored pixels were measured in a parent of size `parent`;
 * what comes out keeps the chosen distances in a parent of any size. Null leaves them as they are.
 */
function pinned(pin: unknown, start: unknown, size: unknown, parent: unknown) {
  if (!PIN_VALUES.some((v) => v === pin) || !finite(start) || !finite(parent) || parent <= 0) {
    return null;
  }
  const from = (edge: string, offset: number) =>
    offset === 0 ? edge : `calc(${edge} ${offset < 0 ? "-" : "+"} ${px(Math.abs(offset))})`;
  switch (pin) {
    case "end":
      return { start: from("100%", start - parent), size: null };
    case "center":
      return { start: from("50%", start - parent / 2), size: null };
    case "both":
      return { start: px(start), size: finite(size) ? from("100%", size - parent) : null };
    case "scale":
      return { start: percent(start, parent), size: finite(size) ? percent(size, parent) : null };
    default:
      return null;
  }
}

/** Declarations that replace the plain ones of a pinned element, so they come after them. */
function pinDecls(props: StyleProps): string[] {
  const { pin } = props;
  if (!pin) return [];
  const x = pinned(pin.x, props.left, props.width, pin.parentWidth);
  const y = pinned(pin.y, props.top, props.height, pin.parentHeight);
  return [
    ...(x ? [`left:${x.start}`, ...(x.size ? [`width:${x.size}`] : [])] : []),
    ...(y ? [`top:${y.start}`, ...(y.size ? [`height:${y.size}`] : [])] : []),
  ];
}

function textStyleDecls(ref: unknown): string[] {
  if (!isTokenRef(ref)) return [];
  const parsed = parseTokenPath(ref.token);
  if (parsed?.group !== "text") return [];
  const k = parsed.key;
  return [
    `font-family:var(--text-${k}-font)`,
    `font-size:var(--text-${k}-size)`,
    `line-height:var(--text-${k}-line)`,
    `font-weight:var(--text-${k}-weight)`,
    `letter-spacing:var(--text-${k}-tracking)`,
    `text-transform:var(--text-${k}-transform)`,
  ];
}

/** Compile a StyleProps object to `prop:value` declarations (no trailing semicolons). */
export function compileStyleProps(props: StyleProps, ctx: StyleContext = {}): string[] {
  const out: string[] = [];
  const push = (s: string | null) => {
    if (s !== null) out.push(s);
  };
  for (const row of BEFORE_BACKGROUND) push(decl(props, row));
  out.push(...pinDecls(props));
  // `gridTemplateColumns` wins over `gridColumns`: only one grid-template-columns is emitted.
  const tracks = trackList(props.gridTemplateColumns);
  if (tracks !== null) out.push(`grid-template-columns:${tracks}`);
  else if (typeof props.gridColumns === "number") {
    out.push(`grid-template-columns:repeat(${props.gridColumns}, minmax(0, 1fr))`);
  }
  if (typeof props.gridColumnSpan === "number")
    out.push(`grid-column:span ${props.gridColumnSpan}`);
  const rows = trackList(props.gridTemplateRows);
  if (rows !== null) out.push(`grid-template-rows:${rows}`);
  if (typeof props.gridRowSpan === "number") out.push(`grid-row:span ${props.gridRowSpan}`);
  if (props.aspectRatio !== undefined && /^(?:\d{1,4}\/\d{1,4}|auto)$/.test(props.aspectRatio)) {
    out.push(`aspect-ratio:${props.aspectRatio}`);
  }
  const paints = backgroundDecls(props, {
    color,
    url: (id) => {
      const url = ctx.assetUrl?.(id);
      return url === undefined ? null : safeCssUrl(url);
    },
  });
  out.push(...gradientTextDecls(props, paints, color));
  // Typography: the composite text style first so explicit properties override it.
  out.push(...textStyleDecls(props.textStyle));
  const family = tokenOf(props.fontFamily, "font");
  if (family !== null) out.push(`font-family:${family}`);
  for (const row of AFTER_TEXT_STYLE.slice(0, 3)) push(decl(props, row));
  if (typeof props.letterSpacing === "number") out.push(`letter-spacing:${props.letterSpacing}em`);
  for (const row of AFTER_TEXT_STYLE.slice(3)) push(decl(props, row));
  out.push(...textDecls(props, color));
  const transition = transitionList(props.transition);
  if (transition !== null) out.push(`transition:${transition}`);
  const transform = transformString(props.transform);
  if (transform !== null) out.push(`transform:${transform}`);
  const filter = filterString(props.filter);
  if (filter !== null) out.push(`filter:${filter}`);
  if (finite(props.backdropBlur)) {
    out.push(`-webkit-backdrop-filter:blur(${props.backdropBlur}px)`);
    out.push(`backdrop-filter:blur(${props.backdropBlur}px)`);
  }
  const clip = clipPath(props.clipShape);
  if (clip !== null) out.push(`clip-path:${clip}`);
  if (props.objectPosition && finite(props.objectPosition.x) && finite(props.objectPosition.y)) {
    out.push(`object-position:${props.objectPosition.x}% ${props.objectPosition.y}%`);
  }
  if (props.boxShadow === "none") out.push("box-shadow:none");
  else if (Array.isArray(props.boxShadow)) {
    const layers = props.boxShadow.flatMap((l) => {
      if (l.hidden) return [];
      const paint = color(l.color);
      if (paint === null || ![l.x, l.y, l.blur, l.spread].every(finite)) return [];
      return `${l.inset ? "inset " : ""}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px ${paint}`;
    });
    if (layers.length) out.push(`box-shadow:${layers.join(",")}`);
    else if (props.boxShadow.some((l) => l.hidden)) out.push("box-shadow:none");
  } else {
    const shadow = tokenOf(props.boxShadow, "shadow");
    if (shadow !== null) out.push(`box-shadow:${shadow}`);
  }
  return out;
}

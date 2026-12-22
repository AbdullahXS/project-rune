import { isTokenRef, parseTokenPath, type StyleProps } from "@rune/document";
import { tokenVar } from "./tokens-css.ts";

export interface StyleContext {
  /** Resolve an asset id to a URL. Return undefined to skip the asset. */
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
}

const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const LENGTH = /^(?:-?\d{1,5}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh|svh|dvh)|auto)$/;

function tokenOf(value: unknown, group: string): string | null {
  if (!isTokenRef(value)) return null;
  const parsed = parseTokenPath(value.token);
  return parsed && parsed.group === group ? tokenVar(value.token) : null;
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
    ? lower.startsWith("https:") || lower.startsWith("blob:") || lower.startsWith("data:image/")
    : !raw.startsWith("//");
  if (!allowed) return null;
  return raw.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("<", "\\3c ");
}

type Kind = "raw" | "num" | "px" | "length" | "space" | "radius" | "color";
type Decl = readonly [key: keyof StyleProps, prop: string, kind: Kind];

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
  d("color", "color"),
  d("borderWidth", "px"),
  d("borderStyle", "raw"),
  d("borderColor", "color"),
  d("borderRadius", "radius"),
  // boxShadow handled separately
  d("opacity", "num"),
  d("objectFit", "raw"),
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
  }
  return out === null ? null : `${prop}:${out}`;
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

function backgroundDecls(props: StyleProps, ctx: StyleContext): string[] {
  const layers: { image: string; size: string; position: string; repeat: string }[] = [];
  const grad = props.backgroundGradient;
  if (grad) {
    const stops = grad.stops.flatMap((s) => {
      const c = color(s.color);
      return c === null ? [] : [`${c} ${s.at}%`];
    });
    if (stops.length >= 2) {
      const image =
        grad.type === "linear"
          ? `linear-gradient(${grad.angle ?? 180}deg, ${stops.join(", ")})`
          : `radial-gradient(circle, ${stops.join(", ")})`;
      layers.push({ image, size: "auto", position: "center", repeat: "no-repeat" });
    }
  }
  const asset = props.backgroundAsset;
  if (asset) {
    const url = ctx.assetUrl?.(asset.assetId);
    const safe = url === undefined ? null : safeCssUrl(url);
    if (safe !== null) {
      layers.push({
        image: `url("${safe}")`,
        size: asset.size ?? "cover",
        position: asset.position ?? "center",
        repeat: asset.repeat ? "repeat" : "no-repeat",
      });
    }
  }
  if (layers.length === 0) return [];
  const join = (f: (l: (typeof layers)[number]) => string) => layers.map(f).join(", ");
  return [
    `background-image:${join((l) => l.image)}`,
    `background-size:${join((l) => l.size)}`,
    `background-position:${join((l) => l.position)}`,
    `background-repeat:${join((l) => l.repeat)}`,
  ];
}

/** Compile a StyleProps object to `prop:value` declarations (no trailing semicolons). */
export function compileStyleProps(props: StyleProps, ctx: StyleContext = {}): string[] {
  const out: string[] = [];
  const push = (s: string | null) => {
    if (s !== null) out.push(s);
  };
  for (const row of BEFORE_BACKGROUND) push(decl(props, row));
  if (typeof props.gridColumns === "number") {
    out.push(`grid-template-columns:repeat(${props.gridColumns}, minmax(0, 1fr))`);
  }
  if (typeof props.gridColumnSpan === "number")
    out.push(`grid-column:span ${props.gridColumnSpan}`);
  if (props.aspectRatio !== undefined && /^(?:\d{1,4}\/\d{1,4}|auto)$/.test(props.aspectRatio)) {
    out.push(`aspect-ratio:${props.aspectRatio}`);
  }
  out.push(...backgroundDecls(props, ctx));
  // Typography: the composite text style first so explicit properties override it.
  out.push(...textStyleDecls(props.textStyle));
  const family = tokenOf(props.fontFamily, "font");
  if (family !== null) out.push(`font-family:${family}`);
  for (const row of AFTER_TEXT_STYLE.slice(0, 3)) push(decl(props, row));
  if (typeof props.letterSpacing === "number") out.push(`letter-spacing:${props.letterSpacing}em`);
  for (const row of AFTER_TEXT_STYLE.slice(3)) push(decl(props, row));
  if (props.boxShadow === "none") out.push("box-shadow:none");
  else {
    const shadow = tokenOf(props.boxShadow, "shadow");
    if (shadow !== null) out.push(`box-shadow:${shadow}`);
  }
  return out;
}

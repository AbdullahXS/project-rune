/**
 * Reads an untrusted SVG into shapes, live text and pictures. Only an allow-list of elements and
 * presentation values is read; nothing from the source survives as markup, nothing is fetched and
 * nothing is run.
 */
import {
  createId,
  type IdFactory,
  PathDataSchema,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import { outlineStroke } from "./boolean.ts";
import { parseColor, type Rgba, toHex } from "./color.ts";
import { bounds, type Rect, shapeSegments } from "./geometry.ts";
import {
  applyMatrix,
  IDENTITY,
  invert,
  isIdentity,
  type Matrix,
  multiply,
  rotation,
  scaling,
  translation,
} from "./matrix.ts";
import { parsePath, serializePath, toCubicSubpaths, transformSegments } from "./path.ts";
import {
  type Declarations,
  inherits,
  parseDeclarations,
  STYLE_PROPS,
  StyleSheet,
} from "./svg-css.ts";
import { type Cut, cutOf, cutPath, lies } from "./svg-cut.ts";
import { type SvgGradient, type SvgStop, toCssGradient } from "./svg-gradient.ts";
import { parseXml, type XmlElement } from "./xml.ts";

export interface ImportSvgOptions {
  ids?: IdFactory | undefined;
  name?: string | undefined;
  /** Replace the built-in reader (for example with a DOMParser adapter). */
  parseXml?: ((source: string) => XmlElement) | undefined;
  /** What `currentColor` means when the file does not say. Default black. */
  currentColor?: string | { token: string } | undefined;
  /** Default 20 MiB. */
  maxBytes?: number | undefined;
}

type Paint = NonNullable<VectorNode["fill"]>;
type Leaf = Exclude<VectorNode, { type: "group" }>;

/** Letters of one look. A run without `x` or `y` goes on where the one before it ended. */
export interface SvgRun {
  text: string;
  x?: number;
  y?: number;
  dx: number;
  dy: number;
  size: number;
  family: string;
  weight: number;
  italic: boolean;
  fill: string;
  stroke?: { color: string; width: number };
  spacing: number;
  anchor: "start" | "middle" | "end";
  /** The y of the run is this line of the letters. */
  line: "alphabetic" | "middle" | "top" | "bottom";
  underline: boolean;
  strike: boolean;
  script?: "super" | "sub";
  href?: string;
}

export interface SvgEffects {
  blend?: string;
  shadow?: { x: number; y: number; blur: number; color: string };
  blur?: number;
}

export type SvgPiece =
  /** One shape or group, by its id in `nodes`. */
  | { kind: "shape"; id: string }
  | {
      kind: "text";
      matrix: Matrix;
      runs: SvgRun[];
      opacity: number;
      cuts: readonly Cut[];
      name: string;
    }
  | {
      kind: "picture";
      /** The picture lies in this box before the matrix. */
      box: Rect;
      matrix: Matrix;
      bytes: Uint8Array;
      /** `slice` fills the box and cuts off what is over, `none` stretches. */
      fit: "meet" | "slice" | "none";
      opacity: number;
      cuts: readonly Cut[];
      name: string;
    }
  | {
      kind: "group";
      name: string;
      opacity: number;
      effects: SvgEffects;
      pieces: SvgPiece[];
    };

export type ReadSvg =
  | {
      ok: true;
      pieces: SvgPiece[];
      nodes: Record<string, VectorNode>;
      viewBox: [number, number, number, number] | null;
      /** The size the file asks to be shown at, in CSS pixels. */
      size: { width: number; height: number } | null;
      title: string;
      warnings: string[];
    }
  | { ok: false; reason: string };

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const CONTAINERS = new Set(["g", "svg", "a", "symbol", "switch"]);
const SILENT = new Set([
  "title",
  "desc",
  "metadata",
  "style",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "pattern",
  "clippath",
  "mask",
  "filter",
  "marker",
  "namedview",
  "sodipodi:namedview",
  "font",
  "font-face",
  "glyph",
]);
const MAX_ELEMENTS = 200_000;
const MAX_DEPTH = 128;
const MAX_NODES = 20_000;
const MAX_EXPANDED = 60_000;
const MAX_USE_DEPTH = 8;
const MAX_CUTS = 3000;
const MAX_TILES = 2500;
const MAX_TEXT = 200_000;
/** Milliseconds after which shapes are no longer cut, only counted. */
const CUT_TIME = 15_000;
const LIMIT = 1e6;
export const MAX_SVG_BYTES = 20 * 1024 * 1024;

const NUM = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
const numbers = (s: string | undefined): number[] =>
  (s?.match(NUM) ?? []).map(Number).filter(Number.isFinite);

const UNITS: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  rem: 16,
};

/** A length in user units; percentages and junk give the fallback. */
function length(value: string | undefined, fallback: number, em = 16): number {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z]*)\s*$/.exec(value ?? "");
  if (!m) return fallback;
  const unit = (m[2] as string).toLowerCase();
  const factor = unit === "em" ? em : unit === "ex" ? em / 2 : UNITS[unit];
  const n = factor === undefined ? Number.NaN : Number(m[1]) * factor;
  return Number.isFinite(n) ? Math.max(-LIMIT, Math.min(LIMIT, n)) : fallback;
}
/** As `length`, with percentages of `whole`. */
const share = (value: string | undefined, fallback: number, whole: number): number =>
  /^\s*[+-]?[\d.]+\s*%\s*$/.test(value ?? "")
    ? (Number.parseFloat(value as string) / 100) * whole
    : length(value, fallback);

const keyword = <T extends string>(value: string | undefined, allowed: readonly T[]) =>
  allowed.find((a) => a === value?.trim().toLowerCase());

function parseTransform(value: string | undefined): Matrix {
  let m: Matrix = IDENTITY;
  if (!value) return m;
  for (const [, name, args] of value.matchAll(/([a-zA-Z]+)\s*\(([^()]*)\)/g)) {
    const n = numbers(args);
    const [a = 0, b, c] = n;
    let next: Matrix | null = null;
    switch (name) {
      case "matrix":
        if (n.length === 6) next = n as unknown as Matrix;
        break;
      case "translate":
        next = translation(a, b ?? 0);
        break;
      case "scale":
        next = scaling(a, b ?? a);
        break;
      case "rotate":
        next =
          b === undefined || c === undefined
            ? rotation(a)
            : multiply(multiply(translation(b, c), rotation(a)), translation(-b, -c));
        break;
      case "skewX":
        next = [1, 0, Math.tan((a * Math.PI) / 180), 1, 0, 0];
        break;
      case "skewY":
        next = [1, Math.tan((a * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    if (next) m = multiply(m, next);
  }
  return m;
}

/** Places a frame with a view box into a box of `width` by `height`. */
function fitted(viewBox: string | undefined, width: number, height: number, how = "xMidYMid") {
  const [vx, vy, vw, vh] = numbers(viewBox);
  if (!(vw && vh && vw > 0 && vh > 0) || vx === undefined || vy === undefined) return null;
  let sx = width / vw;
  let sy = height / vh;
  let x = 0;
  let y = 0;
  if (!/none/.test(how)) {
    const s = /slice/.test(how) ? Math.max(sx, sy) : Math.min(sx, sy);
    const rest = (gap: number, min: RegExp, max: RegExp) =>
      min.test(how) ? 0 : max.test(how) ? gap : gap / 2;
    x = rest(width - vw * s, /xMin/, /xMax/);
    y = rest(height - vh * s, /YMin/, /YMax/);
    sx = s;
    sy = s;
  }
  return multiply(translation(x, y), multiply(scaling(sx, sy), translation(-vx, -vy)));
}

interface Context {
  style: Declarations;
  matrix: Matrix;
  useDepth: number;
  used: ReadonlySet<XmlElement>;
  cuts: readonly Cut[];
}

/** Element name without namespace prefix, lower case. */
const local = (el: XmlElement) => el.name.slice(el.name.indexOf(":") + 1).toLowerCase();
const hrefOf = (el: XmlElement): string => (el.attrs.href ?? el.attrs["xlink:href"] ?? "").trim();
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const empty = { nodes: {} } as VectorAsset;
/** Names a program gave by itself say nothing to a person. */
const DULL =
  /^(?:g|svg|path|rect|text|use|image|layer|group|frame|clip|surface|patch|figure|axes|line2d|xtick|ytick)?[\s_-]*\d*(?:_\d+)*$/i;
const nameOf = (el: XmlElement): string => {
  const name =
    el.attrs["inkscape:label"] ??
    el.attrs["data-name"] ??
    el.attrs.id?.replace(/_x([0-9A-F]{2})_/g, (_, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16)),
    );
  return name && !DULL.test(name) ? name.replaceAll("_", " ").trim().slice(0, 80) : "";
};

const WEIGHTS: Record<string, number> = { normal: 400, bold: 700, bolder: 700, lighter: 300 };
const weightOf = (value: string | undefined): number => {
  const n = WEIGHTS[value?.trim().toLowerCase() ?? ""] ?? Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) ? Math.max(100, Math.min(900, Math.round(n / 100) * 100)) : 400;
};
const SIZES: Record<string, number> = {
  "xx-small": 9,
  "x-small": 10,
  small: 13,
  medium: 16,
  large: 18,
  "x-large": 24,
  "xx-large": 32,
};

/** The bytes of a `data:` address, or null when it is anything else. */
function dataBytes(href: string): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+)?((?:;[a-z0-9=._-]+)*?)(;base64)?,/i.exec(
    href.slice(0, 200),
  );
  if (!m) return null;
  const body = href.slice(m[0].length);
  try {
    if (m[3]) {
      const text = atob(
        body
          .replace(/%([0-9A-F]{2})/gi, (_, h: string) =>
            String.fromCharCode(Number.parseInt(h, 16)),
          )
          .replace(/\s+/g, ""),
      );
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return { mime: (m[1] ?? "").toLowerCase(), bytes };
    }
    return {
      mime: (m[1] ?? "").toLowerCase(),
      bytes: new TextEncoder().encode(decodeURIComponent(body)),
    };
  } catch {
    return null;
  }
}

/** `whole` also reads text and pictures; without it only shapes are kept and the rest is named. */
export function readSvg(
  source: string,
  options: ImportSvgOptions & { whole?: boolean } = {},
): ReadSvg {
  const maxBytes = options.maxBytes ?? MAX_SVG_BYTES;
  if (typeof source !== "string" || source.length === 0) return { ok: false, reason: "Empty file" };
  if (source.length > maxBytes || new TextEncoder().encode(source).length > maxBytes) {
    const size =
      maxBytes < 1024 * 1024
        ? `${Math.round(maxBytes / 1024)} KiB`
        : `${Math.round(maxBytes / 1024 / 1024)} MB`;
    return { ok: false, reason: `SVG is larger than ${size}` };
  }
  let root: XmlElement;
  try {
    root = (
      options.parseXml ?? ((s) => parseXml(s, { maxElements: MAX_ELEMENTS, maxDepth: MAX_DEPTH }))
    )(source.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { ok: false, reason: `Not a readable SVG: ${(error as Error).message}` };
  }
  try {
    return convert(root, options);
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
}

function convert(root: XmlElement, options: ImportSvgOptions & { whole?: boolean }): ReadSvg {
  if (local(root) !== "svg") return { ok: false, reason: "The root element is not <svg>" };
  const ids = options.ids ?? createId;
  const { whole = false } = options;
  const warnings = new Set<string>();
  const warn = (w: string) => warnings.add(w);
  const byId = new Map<string, XmlElement>();
  const sheet = new StyleSheet();
  let title = "";
  const index = (el: XmlElement) => {
    const id = el.attrs.id;
    if (id && !byId.has(id)) byId.set(id, el);
    const name = local(el);
    if (name === "style") sheet.add(el.text, warn);
    for (const child of el.children) index(child);
  };
  index(root);
  title = (root.children.find((c) => local(c) === "title")?.text ?? "").trim().slice(0, 200);

  const looked = new Map<XmlElement, Declarations>();
  const declarations = (el: XmlElement): Declarations => {
    const known = looked.get(el);
    if (known) return known;
    const out: Declarations = {};
    for (const prop of STYLE_PROPS) {
      const value = el.attrs[prop];
      if (value !== undefined) out[prop] = value.trim();
    }
    if (el.attrs.font) Object.assign(out, parseDeclarations(`font:${el.attrs.font}`));
    Object.assign(out, sheet.of(el, local(el)), parseDeclarations(el.attrs.style ?? ""));
    looked.set(el, out);
    return out;
  };

  const rootBox = numbers(root.attrs.viewBox);
  const rootSize = {
    width: share(root.attrs.width, 0, rootBox[2] ?? 0),
    height: share(root.attrs.height, 0, rootBox[3] ?? 0),
  };
  const view = {
    width: rootBox[2] && rootBox[2] > 0 ? rootBox[2] : rootSize.width || 100,
    height: rootBox[3] && rootBox[3] > 0 ? rootBox[3] : rootSize.height || 100,
  };

  const nodes: Record<string, VectorNode> = {};
  let nodeCount = 0;
  let expanded = 0;
  let cutCount = 0;
  let cutTime = 0;
  let textLength = 0;
  const add = <T extends VectorNode>(node: T): T => {
    if (++nodeCount > MAX_NODES) throw new Error("The drawing has too many shapes");
    nodes[node.id] = node;
    return node;
  };

  /** A gradient or pattern followed by the ones it borrows attributes and contents from. */
  const chainOf = (el: XmlElement): XmlElement[] => {
    const chain = [el];
    for (let next: XmlElement | undefined = el; chain.length < MAX_USE_DEPTH; ) {
      const href = hrefOf(next);
      next = href.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      if (!next || chain.includes(next)) break;
      chain.push(next);
    }
    return chain;
  };
  const target = (value: string | undefined): XmlElement | null => {
    const ref = /^url\(\s*["']?#([^"')\s]+)/i.exec(value?.trim() ?? "");
    return (ref && byId.get(ref[1] as string)) || null;
  };
  const gradientTarget = (value: string): XmlElement | null => {
    const found = target(value);
    return found && /gradient$/.test(local(found)) ? found : null;
  };

  const withAlpha = (color: Rgba, opacity: number): string =>
    toHex({ ...color, a: color.a * Math.max(0, Math.min(1, opacity)) });
  const opacityOf = (value: string | undefined): number => {
    if (value === undefined) return 1;
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(0, Math.min(1, value.endsWith("%") ? n / 100 : n));
  };

  const paint = (value: string, style: Declarations, opacity: number, on = "outlines"): Paint => {
    let text = value.trim();
    if (text === "none") return "none";
    if (/^context-(?:fill|stroke)$/.test(text)) text = style["context-stroke"] ?? "#000000";
    if (/^url\(/i.test(text)) {
      const ref = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)\s*(.*)$/i.exec(text);
      const found = ref ? byId.get(ref[1] as string) : undefined;
      const stop = found && gradientTarget(text) ? stopsOf(found)[0] : undefined;
      if (stop) {
        warn(`Gradients on ${on} are approximated by their first colour`);
        text = toHex(stop.color);
      } else {
        warn(
          ref
            ? "Patterns and missing paint references were dropped"
            : "External references were removed",
        );
        text = ref?.[2] || "none";
        if (text === "none") return "none";
      }
    }
    if (/^currentcolor$/i.test(text)) {
      const own = style.color;
      if (own && !/^(?:currentcolor|inherit)$/i.test(own)) text = own;
      else {
        const fallback = options.currentColor ?? "#000000";
        if (typeof fallback !== "string") return fallback;
        text = fallback;
      }
    }
    const color = parseColor(text);
    if (!color) {
      warn(`Unsupported colour "${text.slice(0, 40)}" replaced with black`);
      return withAlpha({ r: 0, g: 0, b: 0, a: 1 }, opacity);
    }
    return color.a === 0 ? "transparent" : withAlpha(color, opacity);
  };
  /** Text and shadows have no use for tokens or "none". */
  const plain = (value: Paint): string => (typeof value === "string" ? value : "#000000");

  const stopsOf = (el: XmlElement): SvgStop[] => {
    const owner = chainOf(el).find((g) => g.children.some((c) => local(c) === "stop"));
    let last = 0;
    return (owner?.children ?? []).flatMap((child) => {
      if (local(child) !== "stop") return [];
      const d = declarations(child);
      const raw = (child.attrs.offset ?? "0").trim();
      const n = Number.parseFloat(raw);
      last = Math.max(last, Math.min(1, raw.endsWith("%") ? n / 100 : n) || 0);
      let text = d["stop-color"] ?? "#000000";
      if (/^currentcolor$/i.test(text)) {
        const own = d.color ?? options.currentColor;
        text = typeof own === "string" ? own : "#000000";
      }
      const color = parseColor(text) ?? { r: 0, g: 0, b: 0, a: 1 };
      return [{ offset: last, color: { ...color, a: color.a * opacityOf(d["stop-opacity"]) } }];
    });
  };

  /**
   * The gradient a paint points at, converted for this shape. `shape` is the geometry before the
   * matrix and `placed` the node that is kept.
   */
  const gradientFor = (
    value: string,
    shape: Leaf,
    placed: Leaf,
    matrix: Matrix,
    opacity: number,
  ): { gradient: VectorNode["fillGradient"] | null; first: Paint } | null => {
    const found = gradientTarget(value);
    if (!found) return null;
    const stops = stopsOf(found).map((s) => ({
      offset: s.offset,
      color: { ...s.color, a: s.color.a * opacity },
    }));
    const head = stops[0];
    if (!head) return null;
    const chain = chainOf(found);
    const attr = (name: string) => chain.find((g) => g.attrs[name] !== undefined)?.attrs[name];
    const userSpace = attr("gradientUnits") === "userSpaceOnUse";
    const coordinate = (name: string, fallback: string, all: number) => {
      const text = (attr(name) ?? fallback).trim();
      if (text.endsWith("%")) {
        return ((Number.parseFloat(text) || 0) / 100) * (userSpace ? all : 1);
      }
      return length(text, 0);
    };
    const inner: Rect | null = bounds(shape, empty);
    const kept = bounds(placed, empty);
    if (!inner || !kept) return null;
    let space = matrix;
    if (!userSpace) {
      space = multiply(
        space,
        multiply(translation(inner.x, inner.y), scaling(inner.width, inner.height)),
      );
    }
    space = multiply(space, parseTransform(attr("gradientTransform")));
    const source: SvgGradient = {
      type: local(found) === "radialgradient" ? "radial" : "linear",
      stops,
      x1: coordinate("x1", "0%", view.width),
      y1: coordinate("y1", "0%", view.height),
      x2: coordinate("x2", "100%", view.width),
      y2: coordinate("y2", "0%", view.height),
      cx: coordinate("cx", "50%", view.width),
      cy: coordinate("cy", "50%", view.height),
      r: coordinate("r", "50%", Math.hypot(view.width, view.height) / Math.SQRT2),
    };
    if (attr("spreadMethod") && attr("spreadMethod") !== "pad") {
      warn("Repeating gradients are drawn once");
    }
    return { gradient: toCssGradient(source, space, kept, warn), first: toHex(head.color) };
  };

  /** A rect/ellipse/line/path node in local coordinates, before transforms and paint. */
  const geometry = (el: XmlElement, id: string): Leaf | null => {
    const a = el.attrs;
    const n = (key: string, fallback = 0) => length(a[key], fallback);
    const across = (key: string, fallback = 0) => share(a[key], fallback, view.width);
    const down = (key: string, fallback = 0) => share(a[key], fallback, view.height);
    switch (local(el)) {
      case "rect": {
        const width = across("width");
        const height = down("height");
        if (!(width > 0 && height > 0)) return null;
        const rx = Math.max(0, n("rx", n("ry")));
        return {
          id,
          type: "rect",
          x: across("x"),
          y: down("y"),
          width,
          height,
          ...(rx > 0 && { rx }),
        };
      }
      case "circle": {
        const r = n("r");
        return r > 0
          ? { id, type: "ellipse", cx: across("cx"), cy: down("cy"), rx: r, ry: r }
          : null;
      }
      case "ellipse": {
        const rx = across("rx");
        const ry = down("ry");
        return rx > 0 && ry > 0
          ? { id, type: "ellipse", cx: across("cx"), cy: down("cy"), rx, ry }
          : null;
      }
      case "line":
        return {
          id,
          type: "line",
          x1: across("x1"),
          y1: down("y1"),
          x2: across("x2"),
          y2: down("y2"),
        };
      case "polyline":
      case "polygon": {
        const v = numbers(a.points).map((x) => Math.max(-LIMIT, Math.min(LIMIT, x)));
        if (v.length < 4) return null;
        const segments = [];
        for (let i = 0; i + 1 < v.length; i += 2) {
          segments.push({
            type: i === 0 ? ("M" as const) : ("L" as const),
            x: v[i] as number,
            y: v[i + 1] as number,
          });
        }
        const d = serializePath(segments) + (local(el) === "polygon" ? "Z" : "");
        return { id, type: "path", d };
      }
      default: {
        const d = serializePath(parsePath(a.d ?? ""));
        return d ? { id, type: "path", d } : null;
      }
    }
  };

  /** Keep the primitive where the matrix allows it; otherwise bake the matrix into path data. */
  const place = (node: Leaf, m: Matrix): Leaf => {
    if (isIdentity(m)) return node;
    const [a, b, c, d] = m;
    if (Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9 && a > 0 && d > 0) {
      const p = (x: number, y: number) => applyMatrix(m, { x, y });
      if (node.type === "rect" && (node.rx === undefined || Math.abs(a - d) < 1e-9)) {
        const at = p(node.x, node.y);
        return {
          ...node,
          x: at.x,
          y: at.y,
          width: node.width * a,
          height: node.height * d,
          ...(node.rx !== undefined && { rx: node.rx * a }),
        };
      }
      if (node.type === "ellipse") {
        const at = p(node.cx, node.cy);
        return { ...node, cx: at.x, cy: at.y, rx: node.rx * a, ry: node.ry * d };
      }
      if (node.type === "line") {
        const from = p(node.x1, node.y1);
        const to = p(node.x2, node.y2);
        return { ...node, x1: from.x, y1: from.y, x2: to.x, y2: to.y };
      }
    }
    const d2 = serializePath(transformSegments(shapeSegments(node), m));
    return { id: node.id, type: "path", d: d2 };
  };

  // ── cutting ────────────────────────────────────────────────────────────────
  /** The outline a clip path or a plain mask stands for. Null: there is nothing to cut with. */
  const cutFrom = (el: XmlElement, box: Rect | null, matrix: Matrix, depth = 0): Cut | null => {
    const units = el.attrs.clipPathUnits ?? el.attrs.maskContentUnits;
    let space = multiply(matrix, parseTransform(el.attrs.transform));
    if (units === "objectBoundingBox" && box) {
      space = multiply(space, multiply(translation(box.x, box.y), scaling(box.width, box.height)));
    }
    const ds: string[] = [];
    let evenodd = false;
    const collect = (from: XmlElement, m: Matrix, level: number) => {
      if (level > MAX_USE_DEPTH || ++expanded > MAX_EXPANDED) return;
      const own = multiply(m, parseTransform(from.attrs.transform));
      const name = local(from);
      if (declarations(from).display === "none") return;
      if (name === "use") {
        const href = hrefOf(from);
        const next = href.startsWith("#") ? byId.get(href.slice(1)) : undefined;
        const at = multiply(own, translation(length(from.attrs.x, 0), length(from.attrs.y, 0)));
        if (next) collect(next, at, level + 1);
      } else if (name === "g") for (const c of from.children) collect(c, own, level + 1);
      else if (SHAPES.has(name)) {
        const shape = geometry(from, "v");
        if (!shape) return;
        const style = declarations(from);
        const rule = style["clip-rule"] ?? (local(el) === "mask" ? style["fill-rule"] : undefined);
        if (rule === "evenodd") evenodd = true;
        ds.push(serializePath(transformSegments(shapeSegments(shape), own)));
      } else if (name === "text") warn("Cutting to the shape of letters was left out");
    };
    for (const child of el.children) collect(child, space, depth);
    return ds.length > 0 ? cutOf(ds.join(""), evenodd && ds.length === 1) : null;
  };
  /** A mask that is one plain white area shows what a clip path would. */
  const isPlainMask = (el: XmlElement): boolean => {
    const leaves: XmlElement[] = [];
    const walk = (from: XmlElement, depth: number) => {
      if (depth > MAX_USE_DEPTH) return;
      if (local(from) === "use") {
        const next = hrefOf(from).startsWith("#") ? byId.get(hrefOf(from).slice(1)) : undefined;
        if (next) walk(next, depth + 1);
      } else if (from.children.length > 0 || local(from) === "mask" || local(from) === "g") {
        for (const c of from.children) walk(c, depth + 1);
      } else leaves.push(from);
    };
    walk(el, 0);
    const alpha = /alpha/.test(el.attrs["mask-type"] ?? el.attrs.style ?? "");
    const group = declarations(el);
    return (
      leaves.length > 0 &&
      leaves.every((leaf) => {
        const d = { ...group, ...declarations(leaf) };
        if (!SHAPES.has(local(leaf)) || (d.stroke && d.stroke !== "none")) return false;
        if (opacityOf(d.opacity) * opacityOf(d["fill-opacity"]) < 0.99) return false;
        const color = parseColor(d.fill ?? "#000000");
        if (!color || color.a < 0.99) return false;
        return alpha || Math.min(color.r, color.g, color.b) > 250;
      })
    );
  };

  /** A shape as it is after all cuts: itself, one or two filled outlines, or nothing. */
  const trim = (node: Leaf, cuts: readonly Cut[]): Leaf[] => {
    if (cuts.length === 0) return [node];
    const box = bounds(node, empty);
    if (!box) return [node];
    const stroked = node.stroke !== undefined && node.stroke !== "none";
    const grow = stroked ? (node.strokeWidth ?? 1) / 2 : 0;
    const whole = {
      x: box.x - grow,
      y: box.y - grow,
      width: box.width + 2 * grow,
      height: box.height + 2 * grow,
    };
    // A hair over the edge is rounding, not something to cut.
    const slack = Math.min(0.05 * Math.min(whole.width, whole.height), view.width / 2000);
    const across: Cut[] = [];
    for (const cut of cuts) {
      const how = lies(whole, cut, slack);
      if (how === "outside") return [];
      if (how === "across") across.push(cut);
    }
    if (across.length === 0) return [node];
    if (cutCount > MAX_CUTS || cutTime > CUT_TIME) {
      warn("Some shapes are no longer cut at the edge of their frame");
      return [node];
    }
    cutCount++;
    const began = performance.now();
    try {
      const out: Leaf[] = [];
      const {
        stroke,
        strokeWidth: _w,
        strokeDash: _d,
        strokeLinecap: _c,
        strokeLinejoin: _j,
        ...rest
      } = node;
      const base = { opacity: node.opacity };
      if (node.type !== "line" && ((node.fill ?? "#000000") !== "none" || node.fillGradient)) {
        const d = cutPath(serializePath(shapeSegments(node)), node.fillRule === "evenodd", across);
        if (d) {
          const { fill, fillGradient, opacity } = rest;
          const piece: Leaf = {
            id: node.id,
            type: "path",
            d,
            ...(fill !== undefined && { fill }),
            ...(opacity !== undefined && { opacity }),
          };
          if (fillGradient) piece.fillGradient = reframed(fillGradient, box, bounds(piece, empty));
          out.push(piece);
        }
      }
      if (stroked && stroke !== undefined) {
        const area = outlineStroke({
          ...node,
          strokeLinecap: node.strokeLinecap ?? "butt",
          strokeLinejoin: node.strokeLinejoin ?? "miter",
        });
        const d = area && cutPath(area, false, across);
        if (d) {
          out.push({
            id: out.length ? ids("v") : node.id,
            type: "path",
            d,
            fill: stroke,
            ...(base.opacity !== undefined && base),
          });
        }
      }
      return out;
    } catch {
      warn("Some shapes are no longer cut at the edge of their frame");
      return [node];
    } finally {
      cutTime += performance.now() - began;
    }
  };

  /** A gradient made for one box, for a shape that has become smaller. */
  const reframed = (
    g: NonNullable<VectorNode["fillGradient"]>,
    from: Rect,
    to: Rect | null,
  ): NonNullable<VectorNode["fillGradient"]> => {
    if (!to || g.type !== "linear") return g;
    const angle = (((g.angle ?? 180) - 90) * Math.PI) / 180;
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    const line = (r: Rect) => {
      const half = (Math.abs(r.width * ux) + Math.abs(r.height * uy)) / 2;
      const middle = (r.x + r.width / 2) * ux + (r.y + r.height / 2) * uy;
      return { start: middle - half, size: half * 2 || 1 };
    };
    const a = line(from);
    const b = line(to);
    const color = (hex: unknown): Rgba =>
      (typeof hex === "string" && parseColor(hex)) || { r: 0, g: 0, b: 0, a: 0 };
    const stops = g.stops.map((s) => ({
      offset: (((s.at / 100) * a.size + a.start - b.start) / b.size) * 1,
      color: color(s.color),
    }));
    const [ax, ay] = [to.x + to.width / 2, to.y + to.height / 2];
    const at = (t: number) => {
      const along = b.start + t * b.size - (ax * ux + ay * uy);
      return { x: ax + along * ux, y: ay + along * uy };
    };
    const start = at(0);
    const end = at(1);
    return (
      toCssGradient(
        {
          type: "linear",
          stops,
          x1: start.x,
          y1: start.y,
          x2: end.x,
          y2: end.y,
          cx: 0,
          cy: 0,
          r: 0,
        },
        IDENTITY,
        to,
        () => {},
      ) ?? g
    );
  };

  // ── effects ────────────────────────────────────────────────────────────────
  const effectsOf = (own: Declarations, matrix: Matrix): SvgEffects => {
    const out: SvgEffects = {};
    const blend = own["mix-blend-mode"];
    if (blend && blend !== "normal") {
      if (whole) out.blend = blend;
      else warn("Blend modes were dropped");
    }
    if (own.filter && own.filter !== "none") {
      const found = target(own.filter);
      const made = whole && found ? readFilter(found, scaleOf(matrix)) : null;
      if (made) Object.assign(out, made);
      else if (!found || found.children.length > 0) warn("Filter effects were dropped");
    }
    return out;
  };
  /** The two filters that design programs write: a soft shadow below, and a plain blur. */
  const readFilter = (el: XmlElement, scale: number): SvgEffects | null => {
    const steps = el.children.map((c) => ({ name: local(c), a: c.attrs, el: c }));
    const real = steps.filter(
      (s) => !["feflood", "feblend", "femerge", "fecomposite"].includes(s.name),
    );
    const deviation = (s: (typeof steps)[number]) => numbers(s.a.stdDeviation)[0] ?? 0;
    const drop = steps.find((s) => s.name === "fedropshadow");
    if (drop && real.length === 1) {
      const d = declarations(drop.el);
      const flood = parseColor(drop.a["flood-color"] ?? "black") ?? { r: 0, g: 0, b: 0, a: 1 };
      return {
        shadow: {
          x: length(drop.a.dx, 2) * scale,
          y: length(drop.a.dy, 2) * scale,
          blur: deviation(drop) * 2 * scale,
          color: withAlpha(flood, opacityOf(drop.a["flood-opacity"] ?? d["flood-opacity"])),
        },
      };
    }
    const blurs = real.filter((s) => s.name === "fegaussianblur");
    const offsets = real.filter((s) => s.name === "feoffset");
    const colours = real.filter((s) => s.name === "fecolormatrix");
    const inner = steps.some((s) => s.name === "fecomposite" && s.a.operator === "arithmetic");
    if (inner || real.length !== blurs.length + offsets.length + colours.length) return null;
    if (offsets.length === 1 && blurs.length <= 1) {
      // The last colour matrix gives the shadow its colour and strength.
      const v = numbers(colours.at(-1)?.a.values);
      const channel = (i: number) => Math.round(Math.max(0, Math.min(1, v[i] ?? 0)) * 255);
      return {
        shadow: {
          x: length(offsets[0]?.a.dx, 0) * scale,
          y: length(offsets[0]?.a.dy, 0) * scale,
          blur: (blurs[0] ? deviation(blurs[0]) : 0) * 2 * scale,
          color: toHex({
            r: channel(4),
            g: channel(9),
            b: channel(14),
            a: v.length === 20 ? Math.max(0, Math.min(1, v[18] ?? 1)) : 0.5,
          }),
        },
      };
    }
    if (blurs.length === 1 && offsets.length === 0 && colours.length === 0) {
      return { blur: deviation(blurs[0] as (typeof steps)[number]) * scale };
    }
    return null;
  };

  // ── patterns ───────────────────────────────────────────────────────────────
  /** The pieces a pattern puts into a shape, or null when it cannot be drawn that way. */
  const tiled = (
    pattern: XmlElement,
    shape: Leaf,
    placed: Leaf,
    ctx: Context,
    matrix: Matrix,
  ): SvgPiece[] | null => {
    if (ctx.used.has(pattern) || ctx.useDepth >= MAX_USE_DEPTH) return null;
    const chain = chainOf(pattern);
    const attr = (name: string) => chain.find((p) => p.attrs[name] !== undefined)?.attrs[name];
    const owner = chain.find((p) => p.children.length > 0);
    const inner = bounds(shape, empty);
    const kept = bounds(placed, empty);
    const outline = cutOf(serializePath(shapeSegments(placed)), placed.fillRule === "evenodd");
    if (!owner || !inner || !kept || !outline) return null;
    const relative = attr("patternUnits") !== "userSpaceOnUse";
    const part = (name: string, all: number) => {
      const v = (attr(name) ?? "0").trim();
      if (!relative) return share(v, 0, all);
      const n = Number.parseFloat(v) || 0;
      return (v.endsWith("%") ? n / 100 : n) * all;
    };
    const w = part("width", relative ? inner.width : view.width);
    const h = part("height", relative ? inner.height : view.height);
    if (!(w > 0 && h > 0)) return null;
    const x = part("x", relative ? inner.width : view.width) + (relative ? inner.x : 0);
    const y = part("y", relative ? inner.height : view.height) + (relative ? inner.y : 0);
    const space = multiply(matrix, parseTransform(attr("patternTransform")));
    const back = invert(space);
    if (!back) return null;
    const corners = [
      [kept.x, kept.y],
      [kept.x + kept.width, kept.y],
      [kept.x, kept.y + kept.height],
      [kept.x + kept.width, kept.y + kept.height],
    ].map(([px, py]) => applyMatrix(back, { x: px as number, y: py as number }));
    // A tile that ends just where the shape ends is not begun again for a rounding error.
    const low = (v: number) => Math.floor(v + 1e-4);
    const high = (v: number) => Math.ceil(v - 1e-4) - 1;
    const i0 = low((Math.min(...corners.map((p) => p.x)) - x) / w);
    const i1 = high((Math.max(...corners.map((p) => p.x)) - x) / w);
    const j0 = low((Math.min(...corners.map((p) => p.y)) - y) / h);
    const j1 = high((Math.max(...corners.map((p) => p.y)) - y) / h);
    const tiles = (i1 - i0 + 1) * (j1 - j0 + 1);
    if (!(tiles > 0) || tiles > MAX_TILES || tiles * owner.children.length > MAX_TILES * 2)
      return null;
    let content: Matrix = IDENTITY;
    const box = attr("viewBox");
    if (box) content = fitted(box, w, h, attr("preserveAspectRatio")) ?? IDENTITY;
    else if (attr("patternContentUnits") === "objectBoundingBox") {
      content = scaling(inner.width, inner.height);
    }
    const inTile = relative || box ? translation(x, y) : IDENTITY;
    const tile = `M${x} ${y}h${w}v${h}h${-w}Z`;
    const out: SvgPiece[] = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const step = multiply(space, translation(i * w, j * h));
        const edge = cutOf(serializePath(transformSegments(parsePath(tile), step)), false);
        const next: Context = {
          style: {},
          matrix: multiply(step, multiply(inTile, content)),
          useDepth: ctx.useDepth + 1,
          used: new Set(ctx.used).add(pattern),
          cuts: edge ? [outline, edge] : [outline],
        };
        for (const child of owner.children) out.push(...visit(child, next));
      }
    }
    return out;
  };

  // ── arrowheads ─────────────────────────────────────────────────────────────
  const markers = (shape: Leaf, style: Declarations, ctx: Context, matrix: Matrix): SvgPiece[] => {
    const wanted = (["marker-start", "marker-mid", "marker-end"] as const).map((k) => {
      const found = target(style[k]);
      return found && local(found) === "marker" && !ctx.used.has(found) ? found : null;
    });
    if (wanted.every((m) => !m) || ctx.useDepth >= MAX_USE_DEPTH) return [];
    const width = length(style["stroke-width"], 1);
    const out: SvgPiece[] = [];
    let budget = 400;
    for (const { curves, closed } of toCubicSubpaths(shapeSegments(shape))) {
      if (curves.length === 0) continue;
      const direction = (c: (typeof curves)[number], end: boolean) => {
        const from = end ? c[3] : c[0];
        const list = end ? [c[2], c[1], c[0]] : [c[1], c[2], c[3]];
        const to = list.find((p) => Math.hypot(p.x - from.x, p.y - from.y) > 1e-9) ?? from;
        const sign = end ? -1 : 1;
        return Math.atan2((to.y - from.y) * sign, (to.x - from.x) * sign);
      };
      const between = (a: number, b: number) =>
        Math.atan2(Math.sin(a) + Math.sin(b), Math.cos(a) + Math.cos(b));
      const count = curves.length;
      for (let i = 0; i <= count && budget > 0; i++) {
        const marker = wanted[i === 0 ? 0 : i === count ? 2 : 1];
        if (!marker) continue;
        budget--;
        const before = i > 0 ? curves[i - 1] : closed ? curves[count - 1] : undefined;
        const after = i < count ? curves[i] : closed ? curves[0] : undefined;
        const point = after?.[0] ?? before?.[3];
        if (!point) continue;
        const angle =
          before && after
            ? between(direction(before, true), direction(after, false))
            : before
              ? direction(before, true)
              : direction(after as (typeof curves)[number], false);
        const orient = marker.attrs.orient ?? "0";
        const turn = /auto/.test(orient)
          ? (angle * 180) / Math.PI + (orient === "auto-start-reverse" && i === 0 ? 180 : 0)
          : Number.parseFloat(orient) || 0;
        const size = marker.attrs.markerUnits === "userSpaceOnUse" ? 1 : width;
        const mw = length(marker.attrs.markerWidth, 3);
        const mh = length(marker.attrs.markerHeight, 3);
        const view = fitted(marker.attrs.viewBox, mw, mh, marker.attrs.preserveAspectRatio);
        const ref = applyMatrix(view ?? IDENTITY, {
          x: length(marker.attrs.refX, 0),
          y: length(marker.attrs.refY, 0),
        });
        const at = multiply(
          multiply(matrix, multiply(translation(point.x, point.y), rotation(turn))),
          multiply(scaling(size, size), translation(-ref.x, -ref.y)),
        );
        const next: Context = {
          style: { "context-stroke": style.stroke ?? "#000000" },
          matrix: multiply(at, view ?? IDENTITY),
          useDepth: ctx.useDepth + 1,
          used: new Set(ctx.used).add(marker),
          cuts: ctx.cuts,
        };
        for (const child of marker.children) out.push(...visit(child, next));
      }
    }
    return out;
  };

  // ── text and pictures ──────────────────────────────────────────────────────
  const readText = (el: XmlElement, ctx: Context, style: Declarations, matrix: Matrix) => {
    const runs: SvgRun[] = [];
    let space = true;
    const walk = (from: XmlElement, given: Declarations, parentSize: number, href: string) => {
      if (++expanded > MAX_EXPANDED) throw new Error("The drawing expands to too many elements");
      const own = from === el ? {} : declarations(from);
      if (own.display === "none") return;
      const now: Declarations = {};
      for (const [k, v] of Object.entries(given)) if (inherits(k)) now[k] = v;
      for (const [k, v] of Object.entries(own)) if (v !== "inherit") now[k] = v;
      if (given["text-decoration"] && !own["text-decoration"])
        now["text-decoration"] = given["text-decoration"];
      const raw = (from === el ? style : own)["font-size"];
      const size = Math.max(
        0.01,
        raw === undefined
          ? parentSize
          : raw.endsWith("%")
            ? (Number.parseFloat(raw) / 100) * parentSize
            : (SIZES[raw] ?? length(raw, parentSize, parentSize)),
      );
      const list = (key: "x" | "y" | "dx" | "dy") =>
        (from.attrs[key] ?? "")
          .trim()
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((v) =>
            v.endsWith("%")
              ? share(v, 0, key.endsWith("x") ? view.width : view.height)
              : length(v, 0, size),
          );
      const xs = list("x");
      const ys = list("y");
      const dx = list("dx")[0] ?? 0;
      const dy = list("dy")[0] ?? 0;
      let first = true;
      const keep =
        /^pre/.test(now["white-space"] ?? "") ||
        (from.attrs["xml:space"] ?? el.attrs["xml:space"]) === "preserve";
      const hidden = now.visibility === "hidden" || now.visibility === "collapse";
      const fillOpacity =
        opacityOf(now["fill-opacity"]) * (from === el ? 1 : opacityOf(own.opacity));
      const fill = paint(now.fill ?? "#000000", now, fillOpacity, "text");
      const outline = paint(now.stroke ?? "none", now, opacityOf(now["stroke-opacity"]), "text");
      const shift = own["baseline-shift"];
      const script = shift === "super" ? "super" : shift === "sub" ? "sub" : undefined;
      const base = now["dominant-baseline"] ?? "";
      const look = {
        size,
        family: now["font-family"] ?? "",
        weight: weightOf(now["font-weight"]),
        italic: /italic|oblique/i.test(now["font-style"] ?? ""),
        fill: fill === "none" ? "transparent" : plain(fill),
        ...(outline !== "none" &&
          length(now["stroke-width"], 1) > 0 && {
            stroke: { color: plain(outline), width: length(now["stroke-width"], 1) },
          }),
        spacing: length(now["letter-spacing"], 0, size),
        anchor: keyword(now["text-anchor"], ["start", "middle", "end"] as const) ?? "start",
        line: /middle|central/.test(base)
          ? ("middle" as const)
          : /hanging|before/.test(base)
            ? ("top" as const)
            : /after|ideographic/.test(base)
              ? ("bottom" as const)
              : ("alphabetic" as const),
        underline: /underline/.test(now["text-decoration"] ?? ""),
        strike: /line-through/.test(now["text-decoration"] ?? ""),
        ...(script && { script }),
        ...(href && { href }),
      } satisfies Partial<SvgRun>;
      const put = (letters: string, x?: number, y?: number) => {
        textLength += letters.length;
        if (textLength > MAX_TEXT) throw new Error("The drawing has too much text");
        runs.push({
          text: letters,
          ...(x !== undefined && { x }),
          ...(y !== undefined && { y }),
          dx: first ? dx : 0,
          dy: first ? dy : 0,
          ...look,
        });
        first = false;
      };
      for (const part of from.content ?? [from.text, ...from.children]) {
        if (typeof part !== "string") {
          const name = local(part);
          if (name === "textpath") warn("Text on a path was set straight");
          if (name === "tspan" || name === "a" || name === "textpath" || name === "tref") {
            const to = name === "a" ? hrefOf(part) : "";
            walk(part, now, size, /^(?:https?:\/\/|mailto:)[^\s<>"']+$/.test(to) ? to : href);
          }
          continue;
        }
        let letters = keep ? part.replace(/[\n\r\t]/g, " ") : part.replace(/\s+/g, " ");
        if (!keep && space) letters = letters.replace(/^ /, "");
        if (!letters || hidden) continue;
        space = letters.endsWith(" ");
        if (first && xs.length > 1) {
          // One place for each letter: words are put together again when the lines are read.
          const chars = [...letters];
          chars.forEach((char, i) => {
            if (i < xs.length) put(char, xs[i], i < ys.length ? ys[i] : undefined);
            else if (i === xs.length) put(chars.slice(i).join(""));
          });
        } else put(letters, first ? xs[0] : undefined, first ? ys[0] : undefined);
      }
      // Places given to an element without letters still move what follows.
      if (first && (xs.length > 0 || ys.length > 0) && from.children.length > 0) {
        const inner = runs.findIndex((r) => r.x === undefined && r.y === undefined);
        const run = runs[inner];
        if (run && inner === 0) {
          if (xs[0] !== undefined) run.x = xs[0];
          if (ys[0] !== undefined) run.y = ys[0];
        }
      }
    };
    walk(el, style, 16, "");
    if (/^(?:tb|vertical)/.test(style["writing-mode"] ?? "")) {
      warn("Vertical text was set from left to right");
    }
    if (!runs.some((r) => r.text.trim())) return null;
    return {
      kind: "text" as const,
      matrix,
      runs,
      opacity: opacityOf(style.opacity),
      cuts: ctx.cuts,
      name: nameOf(el),
    };
  };

  const readPicture = (el: XmlElement, ctx: Context, matrix: Matrix, opacity: number) => {
    const found = dataBytes(hrefOf(el));
    if (!found) {
      warn(
        /^data:/i.test(hrefOf(el))
          ? "A picture that could not be read was dropped"
          : "Pictures that are not in the file were removed",
      );
      return null;
    }
    if (/svg/.test(found.mime)) {
      warn("A drawing inside a picture was dropped");
      return null;
    }
    const width = share(el.attrs.width, 0, view.width);
    const height = share(el.attrs.height, 0, view.height);
    const how = el.attrs.preserveAspectRatio ?? "";
    return {
      kind: "picture" as const,
      box: {
        x: share(el.attrs.x, 0, view.width),
        y: share(el.attrs.y, 0, view.height),
        width,
        height,
      },
      matrix,
      bytes: found.bytes,
      fit: /none/.test(how)
        ? ("none" as const)
        : /slice/.test(how)
          ? ("slice" as const)
          : ("meet" as const),
      opacity,
      cuts: ctx.cuts,
      name: nameOf(el),
    };
  };

  // ── the tree ───────────────────────────────────────────────────────────────
  const visit = (el: XmlElement, ctx: Context): SvgPiece[] => {
    if (++expanded > MAX_EXPANDED) throw new Error("The drawing expands to too many elements");
    const name = local(el);
    for (const attr in el.attrs) if (/^on/i.test(attr)) warn("Event handlers were removed");
    const isText = name === "text";
    const isPicture = name === "image";
    if (whole && name === "a" && hrefOf(el)) warn("Links were left out");
    if (name === "script") warn("Scripts were removed");
    else if (name === "foreignobject") warn("Embedded HTML (foreignObject) was removed");
    else if (isText && !whole) warn("Text was dropped; convert it to paths before importing");
    else if (isPicture && !whole) warn("Embedded and external images were removed");
    else if (
      !SHAPES.has(name) &&
      !CONTAINERS.has(name) &&
      name !== "use" &&
      !isText &&
      !isPicture &&
      !SILENT.has(name)
    ) {
      // What a program keeps for itself, under its own prefix, was never drawn.
      if (!el.name.includes(":") || /^svg:/i.test(el.name)) {
        warn(`Unsupported element <${name.slice(0, 40)}> was dropped`);
      }
    }
    const read = SHAPES.has(name) || CONTAINERS.has(name) || name === "use";
    if (!read && !(whole && (isText || isPicture))) return [];

    const own = declarations(el);
    if (own.display === "none") return [];
    const style: Declarations = {};
    for (const [k, v] of Object.entries(ctx.style)) if (inherits(k)) style[k] = v;
    for (const [k, v] of Object.entries(own)) if (v !== "inherit") style[k] = v;
    let matrix = multiply(ctx.matrix, parseTransform(el.attrs.transform));
    const opacity = opacityOf(own.opacity);
    const effects = effectsOf(own, matrix);

    // What this element is cut to comes before anything in it is drawn.
    let { cuts } = ctx;
    for (const key of ["clip-path", "mask"] as const) {
      const value = own[key];
      if (!value || value === "none") continue;
      const found = target(value);
      if (!found) {
        if (key === "clip-path" && !/^url/.test(value)) warn("A cut-out shape was left out");
        continue;
      }
      if (key === "mask" && !isPlainMask(found)) {
        warn("Soft masks were dropped");
        continue;
      }
      const shape = SHAPES.has(name) ? geometry(el, "v") : null;
      const cut = cutFrom(found, shape && bounds(shape, empty), matrix);
      // A clip path with nothing in it hides everything.
      if (!cut) {
        if (found.children.length === 0) return [];
        continue;
      }
      cuts = [...cuts, cut];
    }
    const here: Context = { ...ctx, style, matrix, cuts };

    if (name === "use") {
      const href = hrefOf(el);
      if (!href.startsWith("#")) {
        warn("External references were removed");
        return [];
      }
      const found = byId.get(href.slice(1));
      if (!found) return [];
      if (ctx.used.has(found) || ctx.useDepth >= MAX_USE_DEPTH) {
        warn("Recursive <use> references were cut");
        return [];
      }
      matrix = multiply(
        matrix,
        translation(share(el.attrs.x, 0, view.width), share(el.attrs.y, 0, view.height)),
      );
      if (local(found) === "symbol") {
        const [, , vw = 0, vh = 0] = numbers(found.attrs.viewBox);
        matrix = multiply(
          matrix,
          fitted(
            found.attrs.viewBox,
            share(el.attrs.width, vw, view.width),
            share(el.attrs.height, vh, view.height),
            found.attrs.preserveAspectRatio,
          ) ?? IDENTITY,
        );
      }
      const used = new Set(ctx.used).add(found);
      const next = { ...here, matrix, useDepth: ctx.useDepth + 1, used };
      return group(visit(found, next), opacity, effects, nameOf(el));
    }

    if (CONTAINERS.has(name)) {
      if (name === "symbol" && ctx.useDepth === 0) return [];
      if (name === "svg" && el !== root) {
        matrix = multiply(
          matrix,
          translation(share(el.attrs.x, 0, view.width), share(el.attrs.y, 0, view.height)),
        );
        const inner = fitted(
          el.attrs.viewBox,
          share(el.attrs.width, view.width, view.width),
          share(el.attrs.height, view.height, view.height),
          el.attrs.preserveAspectRatio,
        );
        if (inner) matrix = multiply(matrix, inner);
      }
      const usable = (c: XmlElement) => {
        const n = local(c);
        return SHAPES.has(n) || CONTAINERS.has(n) || n === "use" || n === "image" || n === "text";
      };
      const children =
        name === "switch" ? [el.children.find(usable) ?? el.children[0]] : el.children;
      const next = { ...here, matrix };
      const pieces: SvgPiece[] = [];
      for (const child of children) if (child) pieces.push(...visit(child, next));
      return group(pieces, el === root ? 1 : opacity, effects, nameOf(el), el === root);
    }

    if (isText) {
      const text = readText(el, here, { ...style, opacity: own.opacity ?? "1" }, matrix);
      return text ? group([text], 1, effects, "") : [];
    }
    if (style.visibility === "hidden" || style.visibility === "collapse") return [];
    if (isPicture) {
      const picture = readPicture(el, here, matrix, opacity);
      return picture ? group([picture], 1, effects, "") : [];
    }
    return group(shapePieces(el, here, style, opacity), 1, effects, nameOf(el));
  };

  const shapePieces = (
    el: XmlElement,
    ctx: Context,
    style: Declarations,
    opacity: number,
  ): SvgPiece[] => {
    const { matrix } = ctx;
    const shape = geometry(el, ids("v"));
    if (!shape) return [];
    const node = place(shape, matrix);
    if (node.type === "path") {
      if (node.d.length > 200_000) node.d = coarser(node.d);
      if (!PathDataSchema.safeParse(node.d).success) {
        warn("A path was too long or invalid and was dropped");
        return [];
      }
    }
    const before: SvgPiece[] = [];
    const after: SvgPiece[] = [];
    const rule = keyword(style["fill-rule"], ["nonzero", "evenodd"] as const);
    const fillOpacity = opacityOf(style["fill-opacity"]);
    const fill = style.fill ?? "";
    const graded = gradientFor(fill, shape, node, matrix, fillOpacity);
    const pattern = target(fill);
    if (graded) {
      node.fill = graded.first;
      if (graded.gradient) node.fillGradient = graded.gradient;
    } else if (pattern && local(pattern) === "pattern") {
      const pieces = tiled(pattern, shape, rule ? { ...node, fillRule: rule } : node, ctx, matrix);
      if (pieces) {
        before.push(...group(pieces, fillOpacity * opacity, {}, "Pattern"));
        node.fill = "none";
      } else node.fill = paint(fill, style, fillOpacity);
    } else node.fill = paint(style.fill ?? "#000000", style, fillOpacity);

    const strokeOpacity = opacityOf(style["stroke-opacity"]);
    const strokeText = style.stroke ?? "none";
    const scale = scaleOf(matrix);
    const width = Math.min(
      1000,
      Math.round(Math.max(0, length(style["stroke-width"], 1)) * scale * 1e4) / 1e4,
    );
    // Stated values are kept, inherited ones included; SVG's own defaults stay unstated.
    const cap = keyword(style["stroke-linecap"], ["butt", "round", "square"] as const);
    const join = keyword(style["stroke-linejoin"], ["miter", "round", "bevel"] as const);
    let strokeDash: number[] | undefined;
    const dashes = style["stroke-dasharray"];
    if (strokeText !== "none" && dashes && dashes !== "none") {
      const given = dashes
        .slice(0, 200)
        .trim()
        .split(/[\s,]+/);
      // An odd list is repeated once, as SVG does.
      const list = given.length % 2 && given.length <= 3 ? [...given, ...given] : given;
      const lengths = list.map((v) =>
        /^\+?(\d+\.?\d*|\.\d+)(px)?$/.test(v) ? Number.parseFloat(v) * scale : Number.NaN,
      );
      const usable = lengths.length <= 6 && lengths.every((v) => v <= 1000);
      if (!usable) warn("Dashed strokes are drawn solid");
      else if (lengths.some((v) => v > 0)) {
        strokeDash = lengths.map((v) => Math.round(v * 1e4) / 1e4);
      }
    }
    // An outline has no gradient of its own here: it becomes a filled shape that has one.
    const outlined = width > 0 ? gradientFor(strokeText, shape, node, matrix, strokeOpacity) : null;
    let edge: Leaf | null = null;
    if (outlined?.gradient) {
      const d = outlineStroke({
        ...place(shape, matrix),
        strokeWidth: width,
        strokeLinecap: cap ?? "butt",
        strokeLinejoin: join ?? "miter",
        ...(strokeDash && { strokeDash }),
      });
      if (d && PathDataSchema.safeParse(d).success) {
        edge = { id: ids("v"), type: "path", d, fill: outlined.first };
        // The colours were laid out for the shape; its outline reaches a little further.
        const [from, to] = [bounds(node, empty), bounds(edge, empty)];
        if (from) edge.fillGradient = reframed(outlined.gradient, from, to);
        warn("Outlines with a gradient became shapes, so that they look the same");
      }
    }
    if (!edge) {
      const stroke = outlined ? outlined.first : paint(strokeText, style, strokeOpacity);
      if (stroke !== "none") {
        node.stroke = stroke;
        node.strokeWidth = width;
        if (strokeDash) node.strokeDash = strokeDash;
      }
    }
    if (opacity < 1) node.opacity = opacity;
    if (rule) node.fillRule = rule;
    if (cap) node.strokeLinecap = cap;
    if (join) node.strokeLinejoin = join;
    const drawn = [
      ...((node.fill === "none" || node.type === "line") && !node.stroke && (before.length || edge)
        ? []
        : [node]),
      ...(edge ? [opacity < 1 ? { ...edge, opacity } : edge] : []),
    ];
    for (const leaf of drawn) {
      for (const kept of trim(leaf, ctx.cuts)) {
        if (kept.type === "path" && !PathDataSchema.safeParse(kept.d).success) {
          warn("A path was too long or invalid and was dropped");
          continue;
        }
        add(kept);
        after.push({ kind: "shape", id: kept.id });
      }
    }
    return [...before, ...after, ...markers(shape, style, ctx, matrix)];
  };

  /** Fewer digits for an outline that is too long to be kept: a hundredth of a unit is enough. */
  const coarser = (d: string): string =>
    d.replace(/-?\d*\.\d+/g, (n) => `${Math.round(Number(n) * 100) / 100}`);

  /**
   * A group is only kept when it matters: it has opacity or an effect, or bundles several shapes.
   * One with text or pictures in it stays only if it has a name, an effect or opacity.
   */
  const group = (
    pieces: SvgPiece[],
    opacity: number,
    effects: SvgEffects,
    name: string,
    isRoot = false,
  ): SvgPiece[] => {
    const plainLook = opacity === 1 && Object.keys(effects).length === 0;
    if (pieces.length === 0 || (isRoot && plainLook)) return pieces;
    if (pieces.length === 1 && plainLook) return pieces;
    if (Object.keys(effects).length === 0 && pieces.every((p) => p.kind === "shape")) {
      const id = ids("v");
      add({
        id,
        type: "group",
        children: pieces.map((p) => (p as { id: string }).id),
        ...(opacity < 1 && { opacity }),
        ...(name && { name }),
      });
      return [{ kind: "shape", id }];
    }
    if (plainLook && !name) return pieces;
    return [{ kind: "group", name, opacity, effects, pieces }];
  };

  const pieces = visit(root, {
    style: {},
    matrix: IDENTITY,
    useDepth: 0,
    used: new Set(),
    cuts: [],
  });
  if (pieces.length === 0) return { ok: false, reason: "No drawable shapes were found" };
  const [bx = 0, by = 0, bw = 0, bh = 0] = rootBox;
  return {
    ok: true,
    pieces,
    nodes,
    viewBox:
      rootBox.length === 4 && bw > 0 && bh > 0
        ? [bx, by, bw, bh]
        : rootSize.width > 0 && rootSize.height > 0
          ? [0, 0, rootSize.width, rootSize.height]
          : null,
    size: rootSize.width > 0 && rootSize.height > 0 ? rootSize : null,
    title,
    warnings: [...warnings],
  };
}

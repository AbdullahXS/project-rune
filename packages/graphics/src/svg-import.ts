import {
  createId,
  type IdFactory,
  PathDataSchema,
  type VectorAsset,
  VectorAssetSchema,
  type VectorNode,
} from "@rune/document";
import { parseColor, type Rgba, toHex } from "./color.ts";
import { assetBounds, bounds, type Rect, shapeSegments } from "./geometry.ts";
import {
  applyMatrix,
  IDENTITY,
  isIdentity,
  type Matrix,
  multiply,
  rotation,
  scaling,
  translation,
} from "./matrix.ts";
import { parsePath, serializePath, transformSegments } from "./path.ts";
import { type SvgGradient, type SvgStop, toCssGradient } from "./svg-gradient.ts";
import { parseXml, type XmlElement } from "./xml.ts";

export interface ImportSvgOptions {
  ids?: IdFactory | undefined;
  name?: string | undefined;
  /** Replace the built-in reader (for example with a DOMParser adapter). */
  parseXml?: ((source: string) => XmlElement) | undefined;
  /** What `currentColor` means when the file does not say. Default black. */
  currentColor?: string | { token: string } | undefined;
  /** Default 1 MiB. */
  maxBytes?: number | undefined;
}

/** What became of the file: each warning is either something changed or something dropped. */
export interface ImportChanges {
  kept: string[];
  changed: string[];
  dropped: string[];
}

export type ImportSvgResult =
  | { ok: true; asset: VectorAsset; warnings: string[]; changes: ImportChanges }
  | { ok: false; reason: string };

const WAS_DROPPED = /dropped|removed|ignored|Only simple class selectors/;

function changesOf(asset: VectorAsset, warnings: readonly string[]): ImportChanges {
  const all = Object.values(asset.nodes);
  const count = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? "" : "s"}`] : []);
  return {
    kept: [
      ...count(all.filter((n) => n.type !== "group").length, "shape"),
      ...count(all.filter((n) => n.type === "group").length, "group"),
      ...count(all.filter((n) => n.fillGradient).length, "gradient"),
    ],
    changed: warnings.filter((w) => !WAS_DROPPED.test(w)),
    dropped: warnings.filter((w) => WAS_DROPPED.test(w)),
  };
}

type Declarations = Record<string, string>;
type Paint = NonNullable<VectorNode["fill"]>;
type Leaf = Exclude<VectorNode, { type: "group" }>;

const STYLE_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "color",
  "display",
  "visibility",
  "fill-rule",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stop-color",
  "stop-opacity",
] as const;
const INHERITED = new Set([
  "fill",
  "stroke",
  "stroke-width",
  "fill-opacity",
  "stroke-opacity",
  "color",
  "visibility",
  "fill-rule",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
]);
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
]);
const MAX_NODES = 5000;
const MAX_EXPANDED = 10000;
const MAX_USE_DEPTH = 8;
const LIMIT = 1e6;

function parseDeclarations(text: string): Declarations {
  const out: Declarations = {};
  for (const part of text.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const value = part
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, "")
      .trim();
    if ((STYLE_PROPS as readonly string[]).includes(key) && value) out[key] = value;
  }
  return out;
}

/** Only `.class` selectors (alone or comma separated) are honoured. */
function parseStyleSheet(css: string, into: Map<string, Declarations>, warn: (w: string) => void) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (source.includes("@")) warn("CSS at-rules were ignored");
  for (const rule of source.split("}")) {
    const brace = rule.indexOf("{");
    if (brace < 0) continue;
    const declarations = parseDeclarations(rule.slice(brace + 1));
    for (const selector of rule.slice(0, brace).split(",")) {
      const name = /^\s*\.([A-Za-z_-][A-Za-z0-9_-]*)\s*$/.exec(selector)?.[1];
      if (name) into.set(name, { ...into.get(name), ...declarations });
      else warn("Only simple class selectors in <style> are supported");
    }
  }
}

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
  em: 16,
  rem: 16,
};

/** A length in user units; percentages and junk give the fallback. */
function length(value: string | undefined, fallback: number): number {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([a-zA-Z]*)\s*$/.exec(value ?? "");
  if (!m) return fallback;
  const factor = UNITS[(m[2] as string).toLowerCase()];
  const n = factor === undefined ? Number.NaN : Number(m[1]) * factor;
  return Number.isFinite(n) ? Math.max(-LIMIT, Math.min(LIMIT, n)) : fallback;
}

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

interface Context {
  style: Declarations;
  matrix: Matrix;
  useDepth: number;
  used: ReadonlySet<XmlElement>;
}

/**
 * Convert untrusted SVG into a Rune vector asset. Only an allow-list of shapes and presentation
 * values is read; nothing from the source survives as markup.
 */
export function importSvg(source: string, options: ImportSvgOptions = {}): ImportSvgResult {
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  if (typeof source !== "string" || source.length === 0) return { ok: false, reason: "Empty file" };
  if (source.length > maxBytes || new TextEncoder().encode(source).length > maxBytes) {
    return { ok: false, reason: `SVG is larger than ${Math.round(maxBytes / 1024)} KiB` };
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    return { ok: false, reason: "Document type and entity declarations are not allowed" };
  }
  let root: XmlElement;
  try {
    root = (options.parseXml ?? parseXml)(source.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { ok: false, reason: `Not a readable SVG: ${(error as Error).message}` };
  }
  try {
    return convert(root, options);
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
}

/** Element name without namespace prefix, lower case. */
const local = (el: XmlElement) => el.name.slice(el.name.indexOf(":") + 1).toLowerCase();

function convert(root: XmlElement, options: ImportSvgOptions): ImportSvgResult {
  if (local(root) !== "svg") return { ok: false, reason: "The root element is not <svg>" };
  const ids = options.ids ?? createId;
  const warnings = new Set<string>();
  const warn = (w: string) => warnings.add(w);
  const byId = new Map<string, XmlElement>();
  const classes = new Map<string, Declarations>();
  const index = (el: XmlElement) => {
    const id = el.attrs.id;
    if (id && !byId.has(id)) byId.set(id, el);
    if (local(el) === "style") parseStyleSheet(el.text, classes, warn);
    for (const child of el.children) index(child);
  };
  index(root);

  const declarations = (el: XmlElement): Declarations => {
    const out: Declarations = {};
    for (const prop of STYLE_PROPS) {
      const value = el.attrs[prop];
      if (value !== undefined) out[prop] = value.trim();
    }
    for (const name of (el.attrs.class ?? "").split(/\s+/)) Object.assign(out, classes.get(name));
    return Object.assign(out, parseDeclarations(el.attrs.style ?? ""));
  };

  const nodes: Record<string, VectorNode> = {};
  let nodeCount = 0;
  let expanded = 0;
  const add = <T extends VectorNode>(node: T): T => {
    if (++nodeCount > MAX_NODES) throw new Error("The drawing has too many shapes");
    nodes[node.id] = node;
    return node;
  };

  /** A gradient element followed by the ones it borrows attributes and stops from. */
  const chainOf = (el: XmlElement): XmlElement[] => {
    const chain = [el];
    for (let next: XmlElement | undefined = el; chain.length < MAX_USE_DEPTH; ) {
      const href: string | undefined = next.attrs.href ?? next.attrs["xlink:href"];
      next = href?.startsWith("#") ? byId.get(href.slice(1)) : undefined;
      if (!next || chain.includes(next)) break;
      chain.push(next);
    }
    return chain;
  };
  const gradientTarget = (value: string): XmlElement | null => {
    const ref = /^url\(\s*["']?#([^"')\s]+)/i.exec(value.trim());
    const target = ref ? byId.get(ref[1] as string) : undefined;
    return target && /gradient$/.test(local(target)) ? target : null;
  };

  const withAlpha = (color: Rgba, opacity: number): string =>
    toHex({ ...color, a: color.a * Math.max(0, Math.min(1, opacity)) });
  const opacityOf = (value: string | undefined): number => {
    if (value === undefined) return 1;
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(0, Math.min(1, value.endsWith("%") ? n / 100 : n));
  };

  const paint = (value: string, style: Declarations, opacity: number): Paint => {
    let text = value.trim();
    if (text === "none") return "none";
    if (/^url\(/i.test(text)) {
      const ref = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)\s*(.*)$/i.exec(text);
      const target = ref ? byId.get(ref[1] as string) : undefined;
      const stop = target && gradientTarget(text) ? stopsOf(target)[0] : undefined;
      if (stop) {
        warn("Gradients on outlines are approximated by their first colour");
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
   * The gradient a fill points at, converted for this shape. `shape` is the geometry before the
   * matrix and `placed` the node that is kept.
   */
  const fillGradient = (
    value: string,
    shape: Leaf,
    placed: Leaf,
    matrix: Matrix,
    opacity: number,
  ): { gradient: VectorNode["fillGradient"] | null; first: Paint } | null => {
    const target = gradientTarget(value);
    if (!target) return null;
    const stops = stopsOf(target).map((s) => ({
      offset: s.offset,
      color: { ...s.color, a: s.color.a * opacity },
    }));
    const head = stops[0];
    if (!head) return null;
    const chain = chainOf(target);
    const attr = (name: string) => chain.find((g) => g.attrs[name] !== undefined)?.attrs[name];
    const userSpace = attr("gradientUnits") === "userSpaceOnUse";
    const box = numbers(root.attrs.viewBox);
    const vw = box[2] ?? length(root.attrs.width, 100);
    const vh = box[3] ?? length(root.attrs.height, 100);
    const coordinate = (name: string, fallback: string, whole: number) => {
      const text = (attr(name) ?? fallback).trim();
      if (text.endsWith("%")) {
        return ((Number.parseFloat(text) || 0) / 100) * (userSpace ? whole : 1);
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
      type: local(target) === "radialgradient" ? "radial" : "linear",
      stops,
      x1: coordinate("x1", "0%", vw),
      y1: coordinate("y1", "0%", vh),
      x2: coordinate("x2", "100%", vw),
      y2: coordinate("y2", "0%", vh),
      cx: coordinate("cx", "50%", vw),
      cy: coordinate("cy", "50%", vh),
      r: coordinate("r", "50%", Math.hypot(vw, vh) / Math.SQRT2),
    };
    if (attr("spreadMethod") && attr("spreadMethod") !== "pad") {
      warn("Repeating gradients are drawn once");
    }
    return { gradient: toCssGradient(source, space, kept, warn), first: toHex(head.color) };
  };

  /** `bounds` only needs an asset for groups. */
  const empty = { nodes: {} } as VectorAsset;

  /** A rect/ellipse/line/path node in local coordinates, before transforms and paint. */
  const geometry = (el: XmlElement, id: string): Leaf | null => {
    const a = el.attrs;
    const n = (key: string, fallback = 0) => length(a[key], fallback);
    switch (local(el)) {
      case "rect": {
        const width = n("width");
        const height = n("height");
        if (!(width > 0 && height > 0)) return null;
        const rx = Math.max(0, n("rx", n("ry")));
        return { id, type: "rect", x: n("x"), y: n("y"), width, height, ...(rx > 0 && { rx }) };
      }
      case "circle": {
        const r = n("r");
        return r > 0 ? { id, type: "ellipse", cx: n("cx"), cy: n("cy"), rx: r, ry: r } : null;
      }
      case "ellipse": {
        const rx = n("rx");
        const ry = n("ry");
        return rx > 0 && ry > 0 ? { id, type: "ellipse", cx: n("cx"), cy: n("cy"), rx, ry } : null;
      }
      case "line":
        return { id, type: "line", x1: n("x1"), y1: n("y1"), x2: n("x2"), y2: n("y2") };
      case "polyline":
      case "polygon": {
        const v = numbers(a.points).map((x) => Math.max(-LIMIT, Math.min(LIMIT, x)));
        if (v.length < 4) return null;
        const segments = [];
        for (let i = 0; i + 1 < v.length; i += 2) {
          segments.push({
            type: i === 0 ? ("M" as const) : ("L" as const),
            x: v[i]!,
            y: v[i + 1]!,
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

  const visit = (el: XmlElement, ctx: Context): string[] => {
    if (++expanded > MAX_EXPANDED) throw new Error("The drawing expands to too many elements");
    const name = local(el);
    for (const attr of Object.keys(el.attrs)) {
      if (/^on/i.test(attr)) warn("Event handlers were removed");
    }
    if (name === "script") warn("Scripts were removed");
    else if (name === "foreignobject") warn("Embedded HTML (foreignObject) was removed");
    else if (name === "text") warn("Text was dropped; convert it to paths before importing");
    else if (name === "image") warn("Embedded and external images were removed");
    else if (!SHAPES.has(name) && !CONTAINERS.has(name) && name !== "use" && !SILENT.has(name)) {
      warn(`Unsupported element <${name.slice(0, 40)}> was dropped`);
    }
    if (!SHAPES.has(name) && !CONTAINERS.has(name) && name !== "use") return [];

    const own = declarations(el);
    if (own.display === "none") return [];
    const style: Declarations = {};
    for (const [k, v] of Object.entries(ctx.style)) if (INHERITED.has(k)) style[k] = v;
    for (const [k, v] of Object.entries(own)) if (v !== "inherit") style[k] = v;
    let matrix = multiply(ctx.matrix, parseTransform(el.attrs.transform));
    const groupOpacity = opacityOf(own.opacity);

    if (name === "use") {
      const href = el.attrs.href ?? el.attrs["xlink:href"] ?? "";
      if (!href.startsWith("#")) {
        warn("External references were removed");
        return [];
      }
      const target = byId.get(href.slice(1));
      if (!target) return [];
      if (ctx.used.has(target) || ctx.useDepth >= MAX_USE_DEPTH) {
        warn("Recursive <use> references were cut");
        return [];
      }
      matrix = multiply(matrix, translation(length(el.attrs.x, 0), length(el.attrs.y, 0)));
      if (local(target) === "symbol") {
        const vb = numbers(target.attrs.viewBox);
        if (vb.length === 4 && (vb[2] as number) > 0 && (vb[3] as number) > 0) {
          const [vx, vy, vw, vh] = vb as [number, number, number, number];
          const s = Math.min(length(el.attrs.width, vw) / vw, length(el.attrs.height, vh) / vh);
          matrix = multiply(matrix, multiply(scaling(s, s), translation(-vx, -vy)));
        }
      }
      const used = new Set(ctx.used).add(target);
      return group(
        visit(target, { style, matrix, useDepth: ctx.useDepth + 1, used }),
        groupOpacity,
      );
    }

    if (CONTAINERS.has(name)) {
      if (name === "symbol" && ctx.useDepth === 0) return [];
      if (name === "svg" && el !== root) {
        matrix = multiply(matrix, translation(length(el.attrs.x, 0), length(el.attrs.y, 0)));
      }
      const children = name === "switch" ? el.children.slice(0, 1) : el.children;
      const next = { ...ctx, style, matrix };
      return group(
        children.flatMap((child) => visit(child, next)),
        el === root ? 1 : groupOpacity,
        el === root,
      );
    }

    if (style.visibility === "hidden" || style.visibility === "collapse") return [];
    const shape = geometry(el, ids("v"));
    if (!shape) return [];
    const node = place(shape, matrix);
    if (node.type === "path" && !PathDataSchema.safeParse(node.d).success) {
      warn("A path was too long or invalid and was dropped");
      return [];
    }
    const fillOpacity = opacityOf(style["fill-opacity"]);
    const graded = fillGradient(style.fill ?? "", shape, node, matrix, fillOpacity);
    if (graded) {
      node.fill = graded.first;
      if (graded.gradient) node.fillGradient = graded.gradient;
    } else node.fill = paint(style.fill ?? "#000000", style, fillOpacity);
    const stroke = paint(style.stroke ?? "none", style, opacityOf(style["stroke-opacity"]));
    if (stroke !== "none") {
      node.stroke = stroke;
      const scale = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
      const width = Math.max(0, length(style["stroke-width"], 1)) * scale;
      node.strokeWidth = Math.min(1000, Math.round(width * 1e4) / 1e4);
      const dashes = style["stroke-dasharray"];
      if (dashes && dashes !== "none") {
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
          node.strokeDash = lengths.map((v) => Math.round(v * 1e4) / 1e4);
        }
      }
    }
    if (groupOpacity < 1) node.opacity = groupOpacity;
    const rule = keyword(style["fill-rule"], ["nonzero", "evenodd"] as const);
    if (rule) node.fillRule = rule;
    // Stated values are kept, inherited ones included; SVG's own defaults stay unstated.
    const cap = keyword(style["stroke-linecap"], ["butt", "round", "square"] as const);
    if (cap) node.strokeLinecap = cap;
    const join = keyword(style["stroke-linejoin"], ["miter", "round", "bevel"] as const);
    if (join) node.strokeLinejoin = join;
    add(node);
    return [node.id];
  };

  /** A group is only kept when it matters: it has opacity, or bundles several shapes. */
  const group = (children: string[], opacity: number, isRoot = false): string[] => {
    if (isRoot || children.length === 0) return children;
    if (children.length === 1 && opacity === 1) return children;
    const id = ids("v");
    add({ id, type: "group", children, ...(opacity < 1 && { opacity }) });
    return [id];
  };

  const rootIds = visit(root, {
    style: {},
    matrix: IDENTITY,
    useDepth: 0,
    used: new Set(),
  });
  if (rootIds.length === 0) return { ok: false, reason: "No drawable shapes were found" };

  const draft: VectorAsset = {
    id: ids("a"),
    kind: "vector",
    name: (options.name ?? "").trim().slice(0, 120) || "Imported SVG",
    viewBox: [0, 0, 0, 0],
    nodes,
    rootIds,
    origin: "imported",
  };
  const box = numbers(root.attrs.viewBox);
  const width = length(root.attrs.width, 0);
  const height = length(root.attrs.height, 0);
  if (box.length === 4 && (box[2] as number) > 0 && (box[3] as number) > 0) {
    draft.viewBox = box as [number, number, number, number];
  } else if (width > 0 && height > 0) draft.viewBox = [0, 0, width, height];
  else {
    const found = assetBounds(draft);
    draft.viewBox = found
      ? [found.x, found.y, Math.max(1, found.width), Math.max(1, found.height)]
      : [0, 0, 100, 100];
  }
  const parsed = VectorAssetSchema.safeParse(draft);
  if (!parsed.success)
    return { ok: false, reason: "The drawing uses values outside the supported range" };
  const list = [...warnings];
  return { ok: true, asset: parsed.data, warnings: list, changes: changesOf(parsed.data, list) };
}

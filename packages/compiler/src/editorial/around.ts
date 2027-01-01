/**
 * What stands in the way of a text, and how much room it leaves on each line. Only elements whose
 * place is known in pixels count; everything is worked out in the text's own box, so a turned
 * picture, a turned text and groups inside groups need no rules of their own.
 */
import type { RuneDocument, RuneNode, StyleProps } from "@rune/document";
import {
  applyMatrix,
  invert,
  type Matrix,
  multiply,
  rotation,
  scaling,
  translation,
} from "@rune/graphics";
import { pictureGeometry } from "../picture.ts";
import { edgesOf, px } from "./measure.ts";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Pixels a line leaves free at its two ends. */
export interface Strip {
  left: number;
  right: number;
}
/** A piece of the text's height in which every line has the same room. */
export interface Band extends Strip {
  height: number;
}

export type ScreenSize = "base" | "tablet" | "mobile";
export const SCREEN_SIZES: readonly ScreenSize[] = ["base", "tablet", "mobile"];

/** Every value that applies at a screen size. */
export const styleAt = (node: RuneNode, size: ScreenSize): StyleProps => ({
  ...node.style.base,
  ...(size !== "base" && node.style.tablet),
  ...(size === "mobile" && node.style.mobile),
});

/** Type settings that an element takes over from the ones around it. */
const INHERITED = [
  "textTransform",
  "fontCaps",
  "fontFeatures",
  "fontAxes",
  "fontStyle",
  "textAlign",
  "paragraphSpacing",
  "whiteSpace",
] as const;
/** The same, but a text style of a nearer element has them all. */
const IN_TEXT_STYLE = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textStyle",
] as const;
/** What browsers make of a heading without a size, in sizes of the text around it. */
const HEADINGS = { 1: 2, 2: 1.5, 3: 1.17, 4: 1, 5: 0.83, 6: 0.67 } as const;

/** Text runs around this element at some screen size. */
export const standsInWay = (node: RuneNode): boolean =>
  SCREEN_SIZES.some((size) => typeof node.style?.[size]?.flowAround === "object");

/** Rounding must not make a picture touch the line above or below it. */
const NEAR = 0.01;

const beside = (rects: readonly Rect[], top: number, height: number) =>
  rects.filter((r) => r.bottom > top + NEAR && r.top < top + height - NEAR);

/**
 * The widest free part of a line, or null where nothing as wide as `least` is left. Text never
 * jumps over a picture: the smaller part beside it stays empty. Of two equal parts it takes the one
 * where the text begins.
 */
export function freeStrip(
  rects: readonly Rect[],
  top: number,
  height: number,
  width: number,
  least: number,
  rtl: boolean,
): Strip | null {
  let best: (Strip & { size: number }) | null = null;
  let from = 0;
  const offer = (to: number) => {
    const size = to - from;
    if (size < least - NEAR) return;
    if (best && (rtl ? size < best.size - NEAR : size <= best.size + NEAR)) return;
    best = { left: from, right: width - to, size };
  };
  for (const r of beside(rects, top, height).sort((a, b) => a.left - b.left)) {
    offer(Math.min(r.left, width));
    from = Math.max(from, r.right);
  }
  offer(width);
  const found = best as (Strip & { size: number }) | null;
  return found && { left: found.left, right: found.right };
}

/** Where the first of the pictures beside this line ends. */
export const below = (rects: readonly Rect[], top: number, height: number): number =>
  Math.min(...beside(rects, top, height).map((r) => r.bottom));

/** The room from the first line down to `end`, for a stylesheet to hold free. */
export function bandsOf(
  rects: readonly Rect[],
  end: number,
  width: number,
  least: number,
  rtl: boolean,
): Band[] {
  const edges = [0, end, ...rects.flatMap((r) => [r.top, r.bottom])]
    .filter((y) => y >= 0 && y <= end)
    .sort((a, b) => a - b);
  const out: Band[] = [];
  for (const [i, bottom] of edges.entries()) {
    const height = bottom - (edges[i - 1] ?? 0);
    if (height <= 2 * NEAR) continue;
    // Where nothing is left the whole line is held, and the words go on below.
    const strip = freeStrip(rects, bottom - height, height, width, least, rtl) ?? {
      left: width,
      right: 0,
    };
    const last = out.at(-1);
    if (last?.left === strip.left && last.right === strip.right) last.height += height;
    else out.push({ height, ...strip });
  }
  while (out.at(-1)?.left === 0 && out.at(-1)?.right === 0) out.pop();
  return out;
}

// ── places ────────────────────────────────────────────────────────────────────

/** One side of a pinned element in a parent that is `real` wide instead of `parent` (style-css.ts). */
function pinned(
  pin: string | undefined,
  start: number | null,
  size: number | null,
  parent: number | undefined,
  real: number | null,
): [start: number | null, size: number | null] {
  if (!pin || pin === "start" || start === null || !parent) return [start, size];
  if (real === null) return [null, null];
  const more = real - parent;
  if (pin === "end") return [start + more, size];
  if (pin === "center") return [start + more / 2, size];
  if (pin === "both") return [start, size === null ? null : size + more];
  return [(start * real) / parent, size === null ? null : (size * real) / parent];
}

export interface Placed {
  left: number | null;
  top: number | null;
  width: number | null;
  height: number | null;
}

/** Where elements lie, as far as the design itself says so. */
export class Places {
  private readonly doc: RuneDocument;
  /** Changes while the document is composed, so it is read again each time. */
  private readonly nodes: Readonly<Record<string, RuneNode>>;
  constructor(doc: RuneDocument, nodes: Readonly<Record<string, RuneNode>>) {
    this.doc = doc;
    this.nodes = nodes;
  }

  /** Room inside the border of an element, which is what its free children are placed in. */
  inside(id: string | null, size: ScreenSize, depth = 0) {
    const node = this.nodes[id ?? ""];
    if (!node || depth > 100) return { width: null, height: null };
    const { width, height } = this.box(node, size, depth + 1);
    const { border } = edgesOf(this.doc, styleAt(node, size));
    return {
      width: width === null ? null : width - border.left - border.right,
      height: height === null ? null : height - border.top - border.bottom,
    };
  }

  box(node: RuneNode, size: ScreenSize, depth = 0): Placed {
    const s = styleAt(node, size);
    let [width, height] = [px(this.doc, s.width), px(this.doc, s.height)];
    if (node.type === "instance") {
      const root = this.nodes[this.doc.components?.[node.props.componentId]?.rootId ?? ""];
      if (root) {
        width ??= px(this.doc, styleAt(root, size).width);
        height ??= px(this.doc, styleAt(root, size).height);
      }
    }
    if (height === null && width !== null) {
      const ratio = this.ratio(node, s);
      if (ratio) height = width / ratio;
    }
    let [left, top] = [px(this.doc, s.left), px(this.doc, s.top)];
    const { pin } = s;
    const margin = (value: unknown) => (value === undefined ? 0 : (px(this.doc, value) ?? 0));
    if (pin && s.position === "absolute") {
      const real = this.inside(node.parentId, size, depth);
      [left, width] = pinned(pin.x, left, width, pin.parentWidth, real.width);
      [top, height] = pinned(pin.y, top, height, pin.parentHeight, real.height);
    }
    // The stylesheet keeps pictures inside their parent (`img{max-width:100%}`).
    const most = s.maxWidth ?? (node.type === "image" ? "100%" : undefined);
    if (most !== undefined && width !== null) {
      const percent = typeof most === "string" ? /^([\d.]+)%$/.exec(most) : null;
      const parent = percent && this.inside(node.parentId, size, depth).width;
      const limit = percent
        ? parent === null
          ? null
          : (parent * Number(percent[1])) / 100
        : px(this.doc, most);
      if (limit !== null) width = Math.min(width, limit);
    }
    return {
      left: left === null ? null : left + margin(s.marginLeft),
      top: top === null ? null : top + margin(s.marginTop),
      width,
      height,
    };
  }

  /**
   * The style of a text at a screen size as the browser sees it: with what it takes over from the
   * elements around it, and its width and height in pixels as far as they are known.
   */
  textStyle(node: RuneNode, size: ScreenSize): StyleProps {
    const out: Record<string, unknown> = {};
    let styled = false;
    for (const own of this.chain(node.id)) {
      const style = own.id === node.id ? styleAt(node, size) : styleAt(own, size);
      if (own.id === node.id) Object.assign(out, style);
      else {
        for (const key of [...INHERITED, ...(styled ? [] : IN_TEXT_STYLE)]) {
          if (out[key] === undefined && style[key] !== undefined) out[key] = style[key];
        }
      }
      if (style.textStyle) styled = true;
      // A heading has a size of its own, whatever is around it.
      if (own.id === node.id && node.type === "heading" && !styled) {
        out.fontSize ??= 16 * HEADINGS[node.props.level as keyof typeof HEADINGS];
      }
    }
    const { width, height } = this.box(node, size);
    if (width !== null) out.width = width;
    if (height !== null) out.height = height;
    return out as StyleProps;
  }

  private ratio(node: RuneNode, s: StyleProps): number | null {
    const [w = 0, h = 0] = (s.aspectRatio ?? "").split("/").map(Number);
    if (w > 0 && h > 0) return w / h;
    const asset = node.type === "image" ? this.doc.assets[node.props.assetId ?? ""] : undefined;
    if (node.type !== "image" || asset?.kind !== "image") return null;
    const { width, height } = pictureGeometry(node.props, asset.storage) ?? asset.storage;
    return width / height;
  }

  /** From the box of a free element to that of its parent, or null when the layout places it. */
  private step(node: RuneNode, size: ScreenSize): Matrix | null {
    const s = styleAt(node, size);
    const { left, top, width, height } = this.box(node, size);
    if (s.position !== "absolute" || left === null || top === null) return null;
    const at = translation(left, top);
    const t = s.transform;
    if (!t || Object.keys(t).length === 0) return at;
    const by = (value: unknown, own: number | null) => {
      if (value === undefined) return 0;
      const percent = typeof value === "string" ? /^(-?[\d.]+)%$/.exec(value) : null;
      if (percent) return own === null ? null : (Number(percent[1]) * own) / 100;
      return px(this.doc, value);
    };
    const x = by(t.translateX, width);
    const y = by(t.translateY, height);
    if (x === null || y === null) return null;
    const moved = multiply(at, translation(x, y));
    const scale = t.scale ?? 1;
    if (!t.rotate && scale === 1 && !t.flipX && !t.flipY) return moved;
    // It turns about its middle, which is not known without its size.
    if (width === null || height === null) return null;
    return [
      translation(width / 2, height / 2),
      scaling(t.flipX ? -scale : scale, t.flipY ? -scale : scale),
      rotation(t.rotate ?? 0),
      translation(-width / 2, -height / 2),
    ].reduce(multiply, moved);
  }

  private chain(id: string): RuneNode[] {
    const out: RuneNode[] = [];
    for (let node = this.nodes[id]; node && out.length < 100; ) {
      out.push(node);
      node = this.nodes[node.parentId ?? ""];
    }
    return out;
  }

  /** The box of `id`, and that box with its distance, from the upper left corner of `textId`. */
  seenFrom(textId: string, id: string, size: ScreenSize): { near: Rect; own: Rect } | null {
    const node = this.nodes[id];
    if (!node) return null;
    const { flowAround } = styleAt(node, size);
    if (typeof flowAround !== "object") return null;
    if (this.chain(id).some((n) => styleAt(n, size).display === "none")) return null;
    const own = this.boxFrom(textId, id, size);
    const d = flowAround.distance;
    return (
      own && {
        own,
        near: {
          left: own.left - d,
          top: own.top - d,
          right: own.right + d,
          bottom: own.bottom + d,
        },
      }
    );
  }

  /** The upright box around `id` in the box of `textId`, or null where the design cannot say. */
  boxFrom(textId: string, id: string, size: ScreenSize): Rect | null {
    const node = this.nodes[id];
    if (!node) return null;
    const { width, height } = this.box(node, size);
    if (width === null || height === null) return null;
    const [mine, others] = [this.chain(textId), this.chain(id)];
    const shared = mine.find((n) => others.includes(n));
    // Nothing runs around what it is in, or around what is in it.
    if (!shared || shared.id === textId || shared.id === id) return null;
    const parts = [mine, others].map((chain) => chain.slice(0, chain.indexOf(shared)));
    const [a, b] = parts.map((part) => part.at(-1)!.fills);
    if (a !== b || parts.some((part) => part.slice(0, -1).some((n) => n.fills))) return null;
    const matrix = (part: readonly RuneNode[]) =>
      part.reduceRight<Matrix | null>(
        (m, n, i) => {
          const own = m && this.step(n, size);
          if (!m || !own) return null;
          const next = multiply(m, own);
          const { border } = edgesOf(this.doc, styleAt(n, size));
          return i === 0 ? next : multiply(next, translation(border.left, border.top));
        },
        translation(0, 0),
      );
    const from = matrix(parts[0]!);
    const back = from && invert(from);
    const to = matrix(parts[1]!);
    if (!back || !to) return null;
    const m = multiply(back, to);
    const corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: 0, y: height },
      { x: width, y: height },
    ].map((p) => applyMatrix(m, p));
    const round = (v: number) => Math.round(v * 100) / 100;
    return {
      left: round(Math.min(...corners.map((c) => c.x))),
      top: round(Math.min(...corners.map((c) => c.y))),
      right: round(Math.max(...corners.map((c) => c.x))),
      bottom: round(Math.max(...corners.map((c) => c.y))),
    };
  }
}

/** There is a text on the page that would run around this element if it lay on it. */
export function textCanRunAround(doc: RuneDocument, id: string, size: ScreenSize): boolean {
  const { nodes } = doc;
  const places = new Places(doc, nodes);
  let root = nodes[id];
  while (root?.parentId && nodes[root.parentId]) root = nodes[root.parentId];
  // What lies on a parent page meets the texts of the pages that follow it.
  if (Object.values(doc.pages).some((p) => p.rootId === root?.id && p.role === "parent")) {
    const { position } = styleAt(nodes[id]!, size);
    return position === "absolute";
  }
  const find = (at: string): boolean => {
    const node = nodes[at];
    if (!node || at === id) return false;
    const words = node.type === "text" || node.type === "heading";
    if (words && places.boxFrom(at, id, size)) return true;
    return node.children.some(find);
  };
  return root !== undefined && find(root.id);
}

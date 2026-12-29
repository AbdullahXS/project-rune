/**
 * Where everything on a page lands, worked out from styles alone. Text widths come from each font's own
 * advance widths (estimated by character class for other fonts), so it needs no browser and gives the same answer every time.
 */
import { type RuneDocument, type RuneNode, type StyleProps, slotContents } from "@rune/document";
import { WIDTHS } from "./widths.ts";

export interface Box {
  /** Node id; parts of a component carry the instance's id as a prefix. */
  id: string;
  node: RuneNode;
  style: StyleProps;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Index of the containing box, or -1. */
  parent: number;
  text?: {
    content: string;
    size: number;
    weight: number;
    lines: number;
    /** The longest word is wider than the box. */
    spills: boolean;
    /** Height the words need. */
    needed: number;
  };
}

export interface Measured {
  width: number;
  height: number;
  /** Paint order: parents before children. */
  boxes: Box[];
}

export const PAGE_WIDTH = 1280;

const token = (doc: RuneDocument, value: unknown): unknown => {
  if (!value || typeof value !== "object" || !("token" in value)) return value;
  const [group = "", key = ""] = String((value as { token: string }).token).split(".");
  const entry = (doc.dna as unknown as Record<string, Record<string, unknown>>)[group]?.[key];
  return group === "color" ? (entry as { value?: string } | undefined)?.value : entry;
};

/** A length in px against `base`, or undefined when it is not set or cannot be known. */
function length(doc: RuneDocument, value: unknown, base: number): number | undefined {
  const v = token(doc, value);
  if (typeof v === "number") return v;
  if (typeof v !== "string") return undefined;
  const n = Number.parseFloat(v);
  if (Number.isNaN(n)) return undefined;
  if (v.endsWith("%")) return (n / 100) * base;
  if (v.endsWith("rem") || v.endsWith("em")) return n * 16;
  return n;
}

export const colorOf = (doc: RuneDocument, value: unknown): string | undefined => {
  const v = token(doc, value);
  return typeof v === "string" && /^#[0-9a-f]{6}/i.test(v)
    ? v.slice(0, 7).toUpperCase()
    : undefined;
};

/** The colour words are drawn in: their own, else the nearest container's, else the text token. */
export function inkColor(doc: RuneDocument, m: Measured, box: Box): string {
  for (let at: Box | undefined = box; at; at = m.boxes[at.parent]) {
    const own = colorOf(doc, at.style.color);
    if (own) return own;
  }
  return colorOf(doc, { token: "color.text" }) ?? "#000000";
}

export interface TextMetrics {
  size: number;
  weight: number;
  lineHeight: number;
  tracking: number;
  upper: boolean;
  nowrap: boolean;
  /** Long words may break anywhere, so they never stick out. */
  breaks: boolean;
  family: string;
}

function family(
  doc: RuneDocument,
  node: RuneNode,
  style: StyleProps,
  ref: Record<string, unknown> | undefined,
): string {
  const named = token(doc, style.fontFamily) as { family?: string } | undefined;
  const key = (ref?.font as string | undefined) ?? (node.type === "heading" ? "display" : "body");
  return named?.family ?? doc.dna.font[key as "body"]?.family ?? "";
}

export function textMetrics(doc: RuneDocument, node: RuneNode, style: StyleProps): TextMetrics {
  const ref =
    style.textStyle && (token(doc, style.textStyle) as Record<string, unknown> | undefined);
  const level = node.type === "heading" ? node.props.level : 0;
  const fallback = level ? ([48, 48, 36, 24, 20, 18, 16][level] ?? 24) : 16;
  const pick = <T>(own: T | undefined, shared: unknown, or: T): T =>
    own ?? (shared as T | undefined) ?? or;
  return {
    size: pick(style.fontSize, ref?.size, fallback),
    weight: pick(style.fontWeight, ref?.weight, level ? 700 : 400),
    lineHeight: pick(
      typeof style.lineHeight === "number" ? style.lineHeight : undefined,
      ref?.lineHeight,
      1.4,
    ),
    tracking: pick(
      typeof style.letterSpacing === "number" ? style.letterSpacing : undefined,
      ref?.letterSpacing,
      0,
    ),
    upper: pick(style.textTransform, ref?.transform, "none") === "uppercase",
    nowrap: style.whiteSpace === "nowrap",
    breaks: style.overflowWrap === "anywhere" || style.wordBreak === "break-all",
    family: family(doc, node, style, ref),
  };
}

/** Width of one word in ems, by the kind of letters in it. */
function ems(word: string, upper: boolean): number {
  let total = 0;
  for (const ch of word) {
    if (" \u00a0".includes(ch)) total += 0.27;
    else if ("iIl.,:;'!|".includes(ch)) total += 0.3;
    else if ("mwMW@%".includes(ch)) total += 0.84;
    else if (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uff60]/.test(ch)) total += 1;
    else if (/[0-9]/.test(ch)) total += 0.58;
    else if (upper || ch !== ch.toLowerCase()) total += 0.66;
    else total += 0.52;
  }
  return total;
}

export function textWidth(content: string, m: TextMetrics): number {
  const tracking = content.length * m.tracking * m.size;
  const table = WIDTHS[m.family]?.[m.weight >= 550 ? 1 : 0];
  if (!table) return ems(content, m.upper) * m.size * (m.weight >= 600 ? 1.05 : 1) + tracking;
  let units = 0;
  for (const ch of m.upper ? content.toUpperCase() : content) {
    const own = table[ch.charCodeAt(0) - 32];
    units +=
      own ??
      (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uff60]/.test(ch) ? 1000 : ch === "\u00a0" ? 270 : 600);
  }
  // A hair over, so rounding never makes a line look shorter than it is.
  return (units / 1000) * m.size * 1.005 + tracking;
}

/** How many lines `content` takes in `width`, and whether a single word is too wide for it. */
export function wrapText(content: string, width: number, m: TextMetrics) {
  let lines = 0;
  let spills = false;
  let widest = 0;
  const space = textWidth(" ", m);
  for (const paragraph of content.split("\n")) {
    if (m.nowrap) {
      const w = textWidth(paragraph, m);
      lines += 1;
      widest = Math.max(widest, w);
      spills ||= w > width + 1;
      continue;
    }
    let used = 0;
    lines += 1;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let w = textWidth(word, m);
      if (m.breaks && w > width) {
        // The word starts its own line and runs on over as many as it needs.
        lines += Math.ceil(w / Math.max(1, width)) - (used > 0 ? 0 : 1);
        w %= Math.max(1, width);
        used = w;
        widest = width;
        continue;
      }
      spills ||= w > width + 1;
      if (used > 0 && used + space + w > width) {
        lines += 1;
        used = w;
      } else used += (used > 0 ? space : 0) + w;
      widest = Math.max(widest, used);
    }
  }
  return { lines, spills, widest };
}

interface Item {
  id: string;
  node: RuneNode;
  style: StyleProps;
  children: Item[];
}

/** The node tree with component instances opened up and their overrides applied. */
function tree(
  doc: RuneDocument,
  rootId: string,
  breakpoint?: View["breakpoint"],
): Item | undefined {
  /** Narrow views take the tablet changes first, then the phone ones, as the stylesheet does. */
  const styleOf = ({ style }: RuneNode): StyleProps => ({
    ...style.base,
    ...(breakpoint && style.tablet),
    ...(breakpoint === "mobile" && style.mobile),
  });
  /** What an instance changes, and what it puts into the slots of its component. */
  interface Scope {
    prefix: string;
    overrides: Record<string, Record<string, unknown>>;
    slots: ReadonlyMap<string, readonly string[]>;
    outer: Scope | null;
  }
  const walk = (id: string, scope: Scope | null, depth: number): Item | undefined => {
    let node = doc.nodes[id];
    if (!node || depth > 32) return undefined;
    const prefix = scope?.prefix ?? "";
    const over = scope?.overrides[id];
    if (over?.hidden === true) return undefined;
    if (over) {
      const props = { ...(node.props as Record<string, unknown>) };
      if (over.text !== undefined) props[node.type === "button" ? "label" : "text"] = over.text;
      if (over.assetId !== undefined) props.assetId = over.assetId;
      if (over.componentId !== undefined) props.componentId = over.componentId;
      node = { ...node, props } as RuneNode;
    }
    if (node.hidden) return undefined;
    if (node.type === "instance") {
      const component = doc.components?.[node.props.componentId];
      const inner =
        component &&
        walk(
          component.rootId,
          {
            prefix: `${node.id}/`,
            overrides: node.props.overrides ?? {},
            slots: slotContents(doc, node),
            outer: scope,
          },
          depth + 1,
        );
      if (!inner) return undefined;
      return { ...inner, id: prefix + node.id, style: { ...inner.style, ...styleOf(node) } };
    }
    const filled = scope?.slots.get(id);
    const inside = filled ? (scope?.outer ?? null) : scope;
    return {
      id: prefix + node.id,
      node,
      style: styleOf(node),
      children: (filled ?? node.children).flatMap((c) => walk(c, inside, depth + 1) ?? []),
    };
  };
  return walk(rootId, null, 0);
}

interface Size {
  width: number;
  height: number;
}
interface Placed extends Size {
  item: Item;
  x: number;
  y: number;
  children: Placed[];
  text?: Box["text"];
}

const content = (node: RuneNode): string | null =>
  node.type === "text" || node.type === "heading" || node.type === "link"
    ? node.props.text
    : node.type === "button"
      ? node.props.label
      : null;

/**
 * The widths of a row's items once those that grow have shared the `free` room, as browsers do it:
 * whoever meets a smallest or largest width keeps to it, and the others share again.
 */
function grown(
  line: readonly Placed[],
  free: number,
  limit: (b: Placed, side: "minWidth" | "maxWidth") => number | undefined,
): number[] {
  const widths = line.map((b) => b.width);
  const share = line.map((b) => b.item.style.flexGrow ?? 0);
  if (free <= 0) return widths;
  const open = new Set(share.flatMap((g, i) => (g > 0 ? [i] : [])));
  let room = free;
  while (open.size) {
    let sum = 0;
    for (const i of open) sum += share[i] as number;
    // Shares that come to less than one hand out only that part of the room.
    const part = Math.max(0, room) / Math.max(1, sum);
    const wanted = [...open].map((i) => {
      const b = line[i] as Placed;
      const to = b.width + part * (share[i] as number);
      const kept = Math.max(
        limit(b, "minWidth") ?? 0,
        Math.min(to, limit(b, "maxWidth") ?? Number.POSITIVE_INFINITY),
      );
      return { i, kept, off: kept - to };
    });
    const off = wanted.reduce((a, w) => a + w.off, 0);
    const settled = wanted.filter((w) => (off > 0 ? w.off > 0 : off < 0 ? w.off < 0 : true));
    for (const { i, kept } of settled) {
      open.delete(i);
      room -= kept - (line[i] as Placed).width;
      widths[i] = kept;
    }
  }
  return widths;
}

/**
 * Lays one item out in `avail` px. `stretch` makes it fill that width; otherwise it takes only
 * what its content needs. `given` is the width a row has decided on: it counts before the one that
 * is set.
 */
function layout(
  doc: RuneDocument,
  item: Item,
  avail: number,
  stretch: boolean,
  given?: number,
): Placed {
  const s = item.style;
  const px = (v: unknown, base = avail) => length(doc, v, base);
  const pad = {
    t: px(s.paddingTop) ?? 0,
    r: px(s.paddingRight) ?? 0,
    b: px(s.paddingBottom) ?? 0,
    l: px(s.paddingLeft) ?? 0,
  };
  let width = given ?? px(s.width);
  const maxWidth = px(s.maxWidth);
  const minHeight = px(s.minHeight, 0) ?? 0;
  const fixedHeight = typeof s.height === "number" ? s.height : undefined;
  const node = item.node;
  const placed: Placed = { item, x: 0, y: 0, width: 0, height: 0, children: [] };
  const words = content(node);
  const ratio = s.aspectRatio?.includes("/")
    ? Number(s.aspectRatio.split("/")[0]) / Number(s.aspectRatio.split("/")[1])
    : undefined;

  if (words !== null) {
    const m = textMetrics(doc, node, s);
    const button = node.type === "button";
    const icon = button && node.props.icon ? m.size + 8 : 0;
    const natural = textWidth(words, m) + pad.l + pad.r + icon + 2;
    width ??= stretch && !button ? avail : Math.min(natural, avail);
    width = Math.min(width, maxWidth ?? width);
    const inner = Math.max(1, width - pad.l - pad.r - icon);
    const wrapped = words ? wrapText(words, inner, m) : { lines: 0, spills: false, widest: 0 };
    const needed = wrapped.lines * m.size * m.lineHeight + pad.t + pad.b;
    placed.width = width;
    placed.height = fixedHeight ?? Math.max(needed, minHeight);
    placed.text = {
      content: words,
      size: m.size,
      weight: m.weight,
      lines: wrapped.lines,
      spills: wrapped.spills,
      needed,
    };
    return placed;
  }

  if (node.type === "icon" || node.type === "vector" || node.type === "image") {
    let w = width ?? (fixedHeight && ratio ? fixedHeight * ratio : avail);
    w = Math.min(w, maxWidth ?? w);
    placed.width = w;
    placed.height = fixedHeight ?? Math.max(minHeight, ratio ? w / ratio : w * 0.66);
    return placed;
  }
  if (node.type === "divider") {
    placed.width = width ?? avail;
    placed.height = 1;
    return placed;
  }

  // Containers.
  const flex = s.display === "flex" || s.display === "inline-flex";
  const row = flex && (s.flexDirection ?? "row").startsWith("row");
  const grid = s.display === "grid";
  width ??= stretch ? avail : undefined;
  if (width !== undefined && maxWidth !== undefined) width = Math.min(width, maxWidth);
  const bound = width ?? Math.min(avail, maxWidth ?? avail);
  const inner = Math.max(1, bound - pad.l - pad.r);
  const gap = px(s.columnGap ?? s.gap, inner) ?? 0;
  const rowGap = px(s.rowGap ?? s.gap, inner) ?? 0;
  const flow = item.children.filter((c) => c.style.position !== "absolute");
  const margin = (c: Item, side: "Top" | "Right" | "Bottom" | "Left") => {
    const v = c.style[`margin${side}`];
    return v === "auto" ? 0 : (px(v, inner) ?? 0);
  };
  let contentWidth = 0;
  let contentHeight = 0;
  const lines: Placed[][] = [];

  if (grid) {
    const columns = s.gridColumns ?? s.gridTemplateColumns?.length ?? 1;
    const column = (inner - gap * (columns - 1)) / columns;
    let at = 0;
    for (const child of flow) {
      const span = Math.min(columns, child.style.gridColumnSpan ?? 1);
      if (at + span > columns || lines.length === 0) {
        if (lines.length === 0 || at > 0) lines.push([]);
        at = 0;
      }
      const box = layout(doc, child, column * span + gap * (span - 1), true);
      box.x = at * (column + gap);
      lines.at(-1)?.push(box);
      at += span;
    }
    contentWidth = inner;
  } else if (row) {
    const boxes = flow.map((c) => layout(doc, c, inner, false));
    const outer = (b: Placed) => b.width + margin(b.item, "Left") + margin(b.item, "Right");
    let used = 0;
    for (const box of boxes) {
      const fits = lines.length > 0 && used + gap + outer(box) <= inner + 1;
      if (!fits && (lines.length === 0 || s.flexWrap === "wrap")) {
        lines.push([box]);
        used = outer(box);
      } else {
        lines.at(-1)?.push(box);
        used += gap + outer(box);
      }
    }
    for (const line of lines) {
      const total = () => line.reduce((a, b) => a + outer(b), 0) + gap * (line.length - 1);
      // Too wide: the widest give way first, as browsers shrink long text before short labels.
      for (let guard = 0; total() > inner + 1 && guard < 4; guard++) {
        const excess = total() - inner;
        const soft = line.filter(
          (b) =>
            (b.item.style.flexShrink ?? 1) > 0 &&
            !b.item.style.width &&
            // Words that may not wrap cannot give way.
            b.item.style.whiteSpace !== "nowrap",
        );
        const sum = soft.reduce((a, b) => a + b.width, 0);
        if (sum <= 0) break;
        for (const b of soft) {
          const next = Math.max(1, b.width - (excess * b.width) / sum);
          line[line.indexOf(b)] = { ...layout(doc, b.item, next, false), width: next };
        }
      }
      const wide = grown(line, inner - total(), (b, side) => px(b.item.style[side], inner));
      for (const [i, b] of line.entries()) {
        const width = wide[i] as number;
        if (width !== b.width) line[i] = { ...layout(doc, b.item, width, true, width), width };
      }
      const left = Math.max(0, inner - total());
      const between =
        s.justifyContent === "space-between" && line.length > 1 ? left / (line.length - 1) : 0;
      let x = s.justifyContent === "center" ? left / 2 : s.justifyContent === "flex-end" ? left : 0;
      for (const b of line) {
        x += margin(b.item, "Left");
        b.x = x;
        x += b.width + margin(b.item, "Right") + gap + between;
      }
      contentWidth = Math.max(contentWidth, total());
    }
  } else {
    const align = s.alignItems ?? (flex ? "stretch" : "stretch");
    for (const child of flow) {
      const own =
        child.style.alignSelf && child.style.alignSelf !== "auto" ? child.style.alignSelf : align;
      const centred = child.style.marginLeft === "auto";
      const room = inner - margin(child, "Left") - margin(child, "Right");
      const box = layout(doc, child, room, own === "stretch" && !centred);
      box.x =
        own === "center" || centred
          ? (inner - box.width) / 2
          : own === "flex-end"
            ? inner - box.width
            : margin(child, "Left");
      lines.push([box]);
      contentWidth = Math.max(contentWidth, box.width + margin(child, "Left"));
    }
  }

  let y = 0;
  const vertical = !row && !grid;
  for (const [i, line] of lines.entries()) {
    const tall = Math.max(...line.map((b) => b.height), 0);
    const top = vertical ? margin(line[0]!.item, "Top") : 0;
    y += top;
    for (const b of line) {
      const align = b.item.style.alignSelf ?? s.alignItems;
      b.y = y;
      if (row && align === "center") b.y += (tall - b.height) / 2;
      else if (row && align === "flex-end") b.y += tall - b.height;
      else if ((row || grid) && (!align || align === "stretch") && !b.text) b.height = tall;
    }
    y +=
      tall + (vertical ? margin(line[0]!.item, "Bottom") : 0) + (i < lines.length - 1 ? rowGap : 0);
  }
  contentHeight = y;

  placed.width = width ?? Math.min(avail, contentWidth + pad.l + pad.r);
  placed.height =
    fixedHeight ??
    Math.max(minHeight, contentHeight + pad.t + pad.b, ratio ? placed.width / ratio : 0);
  const room = placed.height - pad.t - pad.b - contentHeight;
  let shift = 0;
  if (vertical && room > 0) {
    if (s.justifyContent === "center") shift = room / 2;
    else if (s.justifyContent === "flex-end") shift = room;
    else {
      // Children that grow share what is left.
      const growers = lines.flat().filter((b) => (b.item.style.flexGrow ?? 0) > 0);
      let added = 0;
      for (const line of lines) {
        for (const b of line) {
          b.y += added;
          if (growers.includes(b)) {
            const extra = room / growers.length;
            b.height += extra;
            added += extra;
          }
        }
      }
      if (s.justifyContent === "space-between" && growers.length === 0 && lines.length > 1) {
        lines.forEach((line, i) => {
          for (const b of line) b.y += (room / (lines.length - 1)) * i;
        });
      }
    }
  }
  for (const b of lines.flat()) {
    b.x += pad.l;
    b.y += pad.t + shift;
    placed.children.push(b);
  }

  for (const child of item.children.filter((c) => c.style.position === "absolute")) {
    const c = child.style;
    const left = length(doc, c.left, placed.width);
    const right = length(doc, c.right, placed.width);
    const top = length(doc, c.top, placed.height);
    const bottom = length(doc, c.bottom, placed.height);
    const stretched = left !== undefined && right !== undefined;
    const box = layout(
      doc,
      child,
      stretched ? placed.width - left - right : placed.width - (left ?? 0),
      stretched,
    );
    box.x = left ?? (right !== undefined ? placed.width - right - box.width : 0);
    box.y = top ?? (bottom !== undefined ? placed.height - bottom - box.height : 0);
    placed.children.push(box);
  }
  // Keep the document's paint order.
  const order = new Map(item.children.map((c, i) => [c, i]));
  placed.children.sort((a, b) => (order.get(a.item) ?? 0) - (order.get(b.item) ?? 0));
  return placed;
}

export interface View {
  /** Lay the page out this wide instead of at its own width. */
  width: number;
  breakpoint?: "tablet" | "mobile" | undefined;
}

export function measure(doc: RuneDocument, pageId: string, view?: View): Measured {
  const page = doc.pages[pageId];
  const root = page && tree(doc, page.rootId, view?.breakpoint);
  const width = view?.width ?? page?.artboard?.width ?? PAGE_WIDTH;
  const boxes: Box[] = [];
  if (!page || !root) return { width, height: page?.artboard?.height ?? 0, boxes };
  const placed = layout(doc, root, width, true);
  const visit = (p: Placed, x: number, y: number, parent: number) => {
    const at = boxes.length;
    boxes.push({
      id: p.item.id,
      node: p.item.node,
      style: p.item.style,
      x: x + p.x,
      y: y + p.y,
      width: p.width,
      height: p.height,
      parent,
      ...(p.text && { text: p.text }),
    });
    for (const child of p.children) visit(child, x + p.x, y + p.y, at);
  };
  for (const child of placed.children) visit(child, 0, 0, -1);
  return { width, height: page.artboard?.height ?? placed.height, boxes };
}

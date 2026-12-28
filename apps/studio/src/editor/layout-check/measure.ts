/**
 * Lays pages out as they are exported and writes down where the words, logos and pictures really
 * are, what lies on top of what, and what an export would have to turn into pictures.
 */
import { pageNodeIds } from "@rune/compiler";
import type { RuneDocument, RuneNode } from "@rune/document";
import { parseColor } from "@rune/graphics";
import {
  type ArrangementFinding,
  checkArrangement,
  type Frame,
  type Placed,
  type Rect,
} from "@rune/quality";
import { safeAreas } from "../../workspaces/safe-areas.ts";
import { wholePicture } from "../export/dom.ts";
import { layoutPage, loadResources, type Resources } from "../export/layout.ts";

/** A picture as it is shown: how large, and how many pixels it has of its own. */
export interface ShownPicture {
  nodeId: string;
  /** Page pixels drawn for each pixel of the file. Above 1 at scale 1 it is already enlarged. */
  stretch: number;
}

export interface MeasuredPage {
  pageId: string;
  frame: Frame;
  elements: Placed[];
  pictures: ShownPicture[];
  /** Words that a slide can only hold as a picture. */
  pictureText: string[];
  /** Elements with shadows and filters, which paper gets as pictures. */
  effects: string[];
}

export interface LayoutFinding extends ArrangementFinding {
  pageId: string;
}

const SELECTOR = "[data-rune-id],[data-rune-part]";
const SHAPES = "path,rect,circle,ellipse,polygon,polyline";
/** Room the letters do not use above and below, as a share of the line. */
const LEADING = 0.12;

/** The node a finding names: a part inside a component is reported as the instance that holds it. */
const nodeOf = (key: string) => key.split("/")[0] as string;

function keyOf(el: Element): string | null {
  const own = el.getAttribute("data-rune-id");
  if (own) return own;
  const part = el.getAttribute("data-rune-part");
  const host = part ? el.closest("[data-rune-id]")?.getAttribute("data-rune-id") : null;
  return part && host ? `${host}/${part}` : null;
}

const toRect = (r: { left: number; top: number; width: number; height: number }): Rect => ({
  x: r.left,
  y: r.top,
  width: r.width,
  height: r.height,
});

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

/** The words an element holds itself, line by line, without those of elements inside it. */
function lineRects(el: Element): Rect[] {
  const inner = el.ownerDocument;
  const range = inner.createRange();
  const walker = inner.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out: Rect[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest(SELECTOR) !== el) continue;
    const data = (node as Text).data;
    const start = data.search(/\S/);
    if (start < 0) continue;
    range.setStart(node, start);
    range.setEnd(node, data.trimEnd().length);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      const trim = r.height * LEADING;
      out.push({ x: r.left, y: r.top + trim, width: r.width, height: r.height - 2 * trim });
    }
  }
  return out;
}

function isLogo(doc: RuneDocument, node: RuneNode, box: Rect, frame: Frame): boolean {
  if (node.a11y?.decorative) return false;
  if (node.type !== "image" && node.type !== "vector" && node.type !== "icon") return false;
  const assetId = "assetId" in node.props ? node.props.assetId : null;
  const asset = assetId ? doc.assets[assetId] : undefined;
  const words = [node.name, asset?.name, node.a11y?.label, node.a11y?.alt].join(" ");
  if (/logo/i.test(words)) return true;
  // A small drawing brought in from a file is in practice a mark; a large one is artwork.
  return (
    node.type === "vector" &&
    asset?.kind === "vector" &&
    asset.origin === "imported" &&
    box.width * box.height < 0.25 * frame.width * frame.height
  );
}

/** Whether something hides what is under it where it is hit. */
function opaque(el: Element, view: Window): boolean {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = view.getComputedStyle(at);
    if (Number(style.opacity) < 0.9 || style.mixBlendMode !== "normal") return false;
  }
  if (el.localName === "img") return true;
  const style = view.getComputedStyle(el);
  if (el.matches(SHAPES)) return style.fill !== "none" && Number(style.fillOpacity) >= 0.9;
  if (style.backgroundImage.includes("url(")) return true;
  return (parseColor(style.backgroundColor)?.a ?? 0) >= 0.9;
}

/** The elements drawn above `el` at points of its words or shape. */
function above(el: Element, rects: readonly Rect[]): string[] {
  const inner = el.ownerDocument;
  const view = inner.defaultView!;
  const hits = new Map<string, number>();
  for (const r of rects) {
    for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const stack = inner.elementsFromPoint(r.x + r.width * share, r.y + r.height / 2);
      const own = stack.findIndex((e) => e.closest(SELECTOR) === el);
      for (const e of stack.slice(0, Math.max(0, own))) {
        const owner = e.closest(SELECTOR);
        if (!owner || owner === el || owner.contains(el) || !opaque(e, view)) continue;
        const key = keyOf(owner);
        if (key) hits.set(key, (hits.get(key) ?? 0) + 1);
      }
    }
  }
  return [...hits].filter(([, n]) => n > 1).map(([key]) => key);
}

const turned = (style: CSSStyleDeclaration) => {
  if (style.rotate && style.rotate !== "none") return true;
  if (style.transform === "none") return false;
  const m = new DOMMatrixReadOnly(style.transform);
  return Math.abs(m.b) > 0.001 || Math.abs(m.c) > 0.001 || !m.is2D;
};

function read(doc: RuneDocument, inner: Document, pageId: string, frame: Frame): MeasuredPage {
  const view = inner.defaultView!;
  const page: Rect = { x: 0, y: 0, width: frame.width, height: frame.height };
  const out: MeasuredPage = {
    pageId,
    frame,
    elements: [],
    pictures: [],
    pictureText: [],
    effects: [],
  };
  for (const el of inner.querySelectorAll(SELECTOR)) {
    const key = keyOf(el);
    const node = key ? doc.nodes[nodeOf(key)] : undefined;
    if (!key || !node || node.type === "root" || node.type === "section") continue;
    const style = view.getComputedStyle(el);
    const box = toRect(el.getBoundingClientRect());
    if (style.visibility === "hidden" || style.display === "none" || !box.width || !box.height) {
      continue;
    }

    const ancestors: string[] = [];
    const groups: string[] = [];
    let loose = false;
    let rotated = false;
    let seen = 1;
    let pictured = false;
    let clip = page;
    for (let at: Element | null = el; at && at !== inner.body; at = at.parentElement) {
      const own = view.getComputedStyle(at);
      seen *= Number(own.opacity);
      rotated ||= turned(own);
      pictured ||= wholePicture(at) || own.boxShadow !== "none";
      // Placed by hand, looking no further than the group the element is in.
      if (groups.length === 0 && /absolute|fixed/.test(own.position)) loose = true;
      if (at === el) continue;
      const holder = keyOf(at);
      if (!holder) continue;
      ancestors.push(holder);
      const type = doc.nodes[nodeOf(holder)]?.type;
      if (type === "frame" || type === "instance") groups.push(holder);
      if (own.overflowX !== "visible" && type !== "section" && type !== "root") {
        clip = intersect(clip, toRect(at.getBoundingClientRect()));
      }
    }
    if (seen < 0.05) continue;

    for (const image of el.querySelectorAll("img")) {
      if (image.closest(SELECTOR) !== el || !image.naturalWidth) continue;
      if (image.src.startsWith("data:image/svg")) continue;
      const fit = view.getComputedStyle(image).objectFit;
      const x = image.offsetWidth / image.naturalWidth;
      const y = image.offsetHeight / image.naturalHeight;
      const stretch = fit === "contain" || fit === "scale-down" ? Math.min(x, y) : Math.max(x, y);
      out.pictures.push({ nodeId: node.id, stretch: fit === "none" ? 1 : stretch });
    }
    if (style.boxShadow !== "none" || style.textShadow !== "none" || style.filter !== "none") {
      out.effects.push(node.id);
    }

    const words = lineRects(el);
    const logo = words.length === 0 && isLogo(doc, node, box, frame);
    const painted =
      node.type === "image" ||
      node.type === "vector" ||
      node.type === "icon" ||
      (parseColor(style.backgroundColor)?.a ?? 0) >= 0.9;
    if (!words.length && !logo && !painted) continue;
    if (words.length && pictured) out.pictureText.push(node.id);
    const rects = words.length ? words : [box];
    const clamped = Number.parseInt(style.getPropertyValue("-webkit-line-clamp"), 10) > 0;
    const html = el as HTMLElement;
    out.elements.push({
      id: key,
      kind: words.length ? "text" : logo ? "logo" : "solid",
      rects,
      ancestors,
      groups,
      loose,
      rotated,
      clip,
      ...((words.length || logo) && { coveredBy: above(el, rects) }),
      truncated:
        words.length > 0 &&
        !clamped &&
        style.overflowY !== "visible" &&
        (html.scrollHeight > html.clientHeight + 2 || html.scrollWidth > html.clientWidth + 2),
    });
  }
  return out;
}

function frameOf(width: number, height: number, sized: boolean): Frame {
  if (!sized) return { width, height };
  const areas = safeAreas(width, height);
  const rect = (a: (typeof areas)[number]): Rect => ({
    x: a.left * width,
    y: a.top * height,
    width: (1 - a.left - a.right) * width,
    height: (1 - a.top - a.bottom) * height,
  });
  // Where there are two, titles must keep further in than the rest.
  return { width, height, safe: { text: rect(areas.at(-1)!), logo: rect(areas[0]!) } };
}

export async function measurePages(
  doc: RuneDocument,
  pageIds: readonly string[],
  viewportWidth: number,
  signal?: AbortSignal,
  loaded?: Resources,
): Promise<MeasuredPage[]> {
  const resources = loaded ?? (await loadResources(doc, pageIds, signal));
  const pages: MeasuredPage[] = [];
  for (const pageId of pageIds) {
    const page = doc.pages[pageId];
    if (!page || pageNodeIds(doc, [pageId]).length === 0) continue;
    signal?.throwIfAborted();
    const layout = await layoutPage(doc, pageId, resources, viewportWidth);
    try {
      const inner = layout.document;
      // Hit testing needs a frame that is painted; it stays far off screen.
      (inner.defaultView!.frameElement as HTMLElement).style.visibility = "visible";
      const style = inner.createElement("style");
      style.textContent = "*{pointer-events:auto!important}";
      inner.head.append(style);
      const frame = frameOf(layout.width, layout.height, Boolean(page.artboard));
      pages.push(read(doc, inner, pageId, frame));
    } finally {
      layout.dispose();
    }
  }
  return pages;
}

export function layoutFindings(pages: readonly MeasuredPage[]): LayoutFinding[] {
  return pages.flatMap(({ pageId, elements, frame }) => {
    const seen = new Set<string>();
    return checkArrangement(elements, frame).flatMap((finding) => {
      const nodeIds = [...new Set(finding.nodeIds.map(nodeOf))];
      const key = `${finding.kind}:${nodeIds.join()}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ kind: finding.kind, nodeIds, pageId }];
    });
  });
}

/**
 * Lays a page out off screen, exactly as the compiler exports it, so that it can be rasterised,
 * turned into SVG or measured. Works without a server: images and fonts become data URLs.
 */

import {
  compileStylesheet,
  composeDocument,
  googleFontsHref,
  pageNodeIds,
  referencedAssets,
  renderPage,
  toHtml,
  usedAxes,
} from "@rune/compiler";
import { isMediaAsset, type RuneDocument } from "@rune/document";
import { installMeasurer, settleMeasures } from "../editorial/measurer.ts";
import { directedReader, isDirected } from "./directed.ts";
import { loadWebFonts } from "./font-cache.ts";
import { outgoingFile } from "./outgoing.ts";

installMeasurer();

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextLine {
  x: number;
  y: number;
  baseline?: number | undefined;
  text: string;
  /** The formatted range this piece belongs to, and where it was drawn. */
  run?: number | undefined;
  box?: Box | undefined;
  /** Runs from the right; `x` is still its left end. */
  rtl?: boolean | undefined;
  /** Of its words, without the space after them. */
  width?: number | undefined;
  /** Which paragraph or item of a list it belongs to, when there are several. */
  block?: number | undefined;
}

export interface Resources {
  assetUrls: ReadonlyMap<string, string>;
  /** `@font-face` rules of the web fonts, with the font files inlined. */
  fontCss: string;
  warnings: string[];
}

/** Viewport height that `vh` units resolve against, so layout and raster agree. */
const VIEWPORT_HEIGHT = 900;

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/** Every character the document can show, to pick the font subsets worth embedding. */
export const documentText = (doc: RuneDocument): string =>
  JSON.stringify([doc.nodes, doc.components ?? {}, doc.meta.name]);

async function inlineWebFonts(
  href: string,
  text: string,
  signal: AbortSignal | undefined,
): Promise<{ css: string; ok: boolean }> {
  const fonts = await loadWebFonts(href, text, signal);
  if (!fonts) return { css: "", ok: false };
  let css = fonts.css;
  for (const [url, bytes] of fonts.files) css = css.replaceAll(url, toDataUrl(bytes, "font/woff2"));
  return { css, ok: true };
}

/** Reads every image and font the pages use. Missing files become warnings, not failures. */
export async function loadResources(
  doc: RuneDocument,
  pageIds: readonly string[],
  signal?: AbortSignal,
): Promise<Resources> {
  await settleMeasures(doc, pageIds);
  const warnings: string[] = [];
  const assetUrls = new Map<string, string>();
  for (const id of referencedAssets(doc, pageNodeIds(doc, pageIds))) {
    signal?.throwIfAborted();
    const asset = doc.assets[id];
    // What is laid out here stands still: a film is its picture.
    if (!asset || asset.kind === "vector" || isMediaAsset(asset)) continue;
    const bytes = await outgoingFile(doc, asset);
    if (bytes) assetUrls.set(id, toDataUrl(bytes, asset.storage.mime));
    else warnings.push(`"${asset.name}" is not stored on this device and was left out.`);
  }
  const href = googleFontsHref(doc.dna, usedAxes(doc));
  const fonts = href
    ? await inlineWebFonts(href, documentText(composeDocument(doc)), signal)
    : { css: "", ok: true };
  if (!fonts.ok) {
    warnings.push(
      "Web fonts have not been loaded on this device yet and there is no connection, so a system font was used instead.",
    );
  }
  return { assetUrls, fontCss: fonts.css, warnings };
}

const fixedViewportUnits = (css: string) =>
  css.replace(
    /(-?\d*\.?\d+)(?:s|l|d)?vh\b/g,
    (_, n: string) => `${(Number(n) * VIEWPORT_HEIGHT) / 100}px`,
  );

/**
 * Files that Rune read from its own store and wrote as text itself. Not SVG, which can hold scripts
 * and links, and nothing that could end the address inside a stylesheet.
 */
const OWN_FILE = /^data:(?:image\/(?:png|jpeg|webp|avif|gif)|font\/(?:woff2|woff|ttf|otf));base64,/;
const isOwnFile = (url: string) => OWN_FILE.test(url) && !/[^\w+/=:;,]/.test(url);

/**
 * Styles with files inside. The compiler refuses long addresses, wherever they come from, and a
 * file as text is long. So it gets a short name for each file, and only what `isOwnFile` accepts
 * takes the place of its name afterwards.
 */
function withFiles(
  assetUrls: ReadonlyMap<string, string>,
  write: (assetUrl: (id: string) => string | undefined) => string,
): string {
  // Nobody can write this name into a design: it is new every time.
  const mark = `blob:rune-${crypto.randomUUID()}/`;
  const files: string[] = [];
  const css = write((id) => {
    const url = assetUrls.get(id);
    return url !== undefined && isOwnFile(url) ? `${mark}${files.push(url) - 1}.` : undefined;
  });
  const [first = "", ...rest] = css.split(mark);
  return (
    first + rest.map((p) => p.replace(/^(\d+)\./, (_, n: string) => files[Number(n)]!)).join("")
  );
}

/** The stylesheet of a page with its pictures and fonts inside. */
export const exportStyles = (
  doc: RuneDocument,
  pageId: string,
  assetUrls: ReadonlyMap<string, string>,
): string =>
  withFiles(assetUrls, (assetUrl) =>
    // Before the files are in: "5vh" also occurs by chance inside a file written as text.
    fixedViewportUnits(
      compileStylesheet(doc, [pageId], { mode: "export", assetUrl, motion: false }),
    ),
  );

/** `@font-face` rules of every font of a page, web fonts and uploaded ones, files included. */
export const exportFonts = (
  doc: RuneDocument,
  resources: Resources,
  /** Families that may not travel in the file. */
  without: ReadonlyMap<string, string> = new Map(),
): string => {
  const uploaded = withFiles(resources.assetUrls, (assetUrl) => {
    const css = compileStylesheet(doc, [], { mode: "export", assetUrl, motion: false });
    const rules = css.match(/@font-face\{[^}]*\}/g) ?? [];
    const kept = (rule: string) => !without.has(/font-family:"([^"]*)"/.exec(rule)?.[1] ?? "");
    return rules.filter(kept).join("\n");
  });
  return [resources.fontCss, uploaded].filter(Boolean).join("\n");
};

/** The day where the person is, not the one in Greenwich, as 2026-12-29. */
export function today(now = new Date()): string {
  const two = (v: number) => String(v).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export interface PageLayout {
  width: number;
  height: number;
  /** Stylesheet used for the layout. */
  css: string;
  document: Document;
  dispose(): void;
}

export async function layoutPage(
  doc: RuneDocument,
  pageId: string,
  resources: Resources,
  viewportWidth: number,
): Promise<PageLayout> {
  const page = doc.pages[pageId];
  if (!page) throw new Error("This page no longer exists.");
  const width = page.artboard?.width ?? viewportWidth;
  const assetUrl = (id: string) => resources.assetUrls.get(id);
  const css = [
    resources.fontCss,
    exportStyles(doc, pageId, resources.assetUrls),
    "html,body{margin:0}html{overflow:hidden}",
  ].join("\n");
  const rendered = renderPage(doc, pageId, {
    mode: "export",
    assetUrl,
    runeIds: true,
    classes: new Map(),
  });

  const frame = document.createElement("iframe");
  // No scripts can run; the parent only measures and serialises.
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-100000px;top:0;border:0;visibility:hidden;width:${width}px;height:${page.artboard?.height ?? VIEWPORT_HEIGHT}px`;
  document.body.append(frame);
  const dispose = () => frame.remove();
  try {
    const inner = frame.contentDocument;
    if (!inner) throw new Error("This browser cannot lay the page out for export.");
    const style = inner.createElement("style");
    style.textContent = css;
    inner.head.append(style);
    inner.body.className = rendered.className;
    if (rendered.dir) inner.body.dir = rendered.dir;
    inner.documentElement.lang = doc.meta.lang;
    // Every value is escaped by the compiler's serialiser.
    inner.body.innerHTML = toHtml(rendered.children);
    for (const image of inner.images) image.removeAttribute("loading");
    await Promise.all([...inner.images].map((image) => image.decode().catch(() => undefined)));
    // Fonts load when first used: force layout, then wait for them.
    void inner.body.offsetHeight;
    await inner.fonts.ready;
    const height = page.artboard?.height ?? Math.max(1, Math.ceil(inner.body.scrollHeight));
    frame.style.height = `${height}px`;
    return { width, height, css, document: inner, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Measurement key: instance parts are addressed as `<instanceId>/<componentNodeId>`. */
export function keyOf(el: Element): string | null {
  const own = el.getAttribute("data-rune-id");
  if (own) return own;
  const part = el.getAttribute("data-rune-part");
  const host = part ? el.closest("[data-rune-id]")?.getAttribute("data-rune-id") : null;
  return part && host ? `${host}/${part}` : null;
}

const measured = (doc: Document) =>
  [...doc.querySelectorAll("[data-rune-id],[data-rune-part]")].flatMap((el) => {
    const key = keyOf(el);
    return key ? [{ key, el }] : [];
  });

/** Does something while more rules hold in the laid-out page. */
export function under<T>(doc: Document, css: string, use: () => T): T {
  const style = doc.createElement("style");
  style.textContent = css;
  doc.head.append(style);
  try {
    return use();
  } finally {
    style.remove();
  }
}

/**
 * The design with the sizes the browser gave to words that have none of their own. Without them the
 * compiler would draw such words, a plain link for one, larger than the page shows them.
 */
export function withSizes(
  doc: RuneDocument,
  pageId: string,
  /** The size of an element, or of the page itself without a name. */
  sizeOf: (key?: string) => number | undefined,
): RuneDocument {
  const rootId = doc.pages[pageId]?.rootId;
  const nodes = { ...doc.nodes };
  const give = (id: string, fontSize: number | undefined) => {
    const node = nodes[id];
    if (!node || !fontSize || node.style.base.fontSize || node.style.base.textStyle) return;
    nodes[id] = {
      ...node,
      style: { ...node.style, base: { ...node.style.base, fontSize } },
    } as typeof node;
  };
  // What is in the page takes its size from it. Headings have sizes of their own in a browser.
  if (rootId) give(rootId, sizeOf());
  for (const node of Object.values(doc.nodes)) {
    if (node.type === "heading") give(node.id, sizeOf(node.id));
  }
  return { ...doc, nodes };
}

/** The sizes of a laid-out page, for `withSizes`. */
export const sizesIn = (layout: Document) => (key?: string) => {
  const el = key
    ? layout.querySelector(`[data-rune-id="${key}"],[data-rune-part="${key}"]`)
    : layout.body;
  const size = el && layout.defaultView?.getComputedStyle(el).fontSize;
  return (size && Number.parseFloat(size)) || undefined;
};

/** Nothing turned, moved or enlarged: a drawing does that itself, to things in their own place. */
export const STILL = "[data-rune-id],[data-rune-part]{transform:none!important}";

export function measureBoxes(doc: Document): Record<string, Box> {
  const out: Record<string, Box> = {};
  for (const { key, el } of measured(doc)) {
    const r = el.getBoundingClientRect();
    out[key] = { x: r.left, y: r.top, width: r.width, height: r.height };
    // A button's icon is not a node, so it is addressed as `<button>#icon`.
    const icon = el.querySelector(":scope > .rb");
    if (icon) {
      const i = icon.getBoundingClientRect();
      out[`${key}#icon`] = { x: i.left, y: i.top, width: i.width, height: i.height };
    }
  }
  return out;
}

/** Text nodes of an element itself: its ranges, lines and items, but no nested element or icon. */
function ownTexts(el: Element): Text[] {
  const out: Text[] = [];
  const visit = (parent: Element) => {
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) out.push(child as Text);
      else if (
        child.nodeType === 1 &&
        (child as Element).matches("[data-rune-run], .rl, .rli, .rln") &&
        !(child as Element).matches("[data-rune-id], [data-rune-part]")
      ) {
        visit(child as Element);
      }
    }
  };
  visit(el);
  return out;
}

const MARKERS: Record<string, string> = { disc: "•", circle: "◦", square: "▪" };

interface Entry extends TextLine {
  top: number;
  right: number;
  height: number;
  of: Element;
}

/** The set line that holds this, unless this screen size lets lines go (ADR-0053). */
const keptLine = (of: Element): HTMLElement | null => {
  const line = of.closest<HTMLElement>(".rln");
  const view = of.ownerDocument.defaultView;
  return line && view?.getComputedStyle(line).display !== "inline" ? line : null;
};

/** The lines the browser broke each element's own text into, one entry per look on a line. */
export function measureLines(doc: Document): Record<string, TextLine[]> {
  const out: Record<string, TextLine[]> = {};
  const range = doc.createRange();
  // Font metrics give the baseline, which the line boxes alone do not.
  const pen = doc.createElement("canvas").getContext("2d");
  const directed = directedReader(doc);
  const setPen = (style: CSSStyleDeclaration) => {
    if (pen)
      pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  };
  for (const { key, el } of measured(doc)) {
    const texts = ownTexts(el);
    if (texts.length === 0) continue;
    const view = doc.defaultView!;
    const style = view.getComputedStyle(el);
    const lineHeight = Number.parseFloat(style.lineHeight);
    let lines: Entry[] = [];
    const blocks = [...el.querySelectorAll(":scope > .rl, :scope > .rli")];
    for (const node of texts) {
      const of = node.parentElement!;
      const run = of.closest("[data-rune-run]")?.getAttribute("data-rune-run");
      const own = view.getComputedStyle(of);
      const block = blocks.findIndex((b) => b.contains(of));
      const inBlock = block >= 0 && { block };
      setPen(own);
      const font = pen?.measureText("Hg");
      const ascent = font?.fontBoundingBoxAscent;
      const descent = font?.fontBoundingBoxDescent;
      const set = keptLine(of);
      // The spaces of a justified line are not those of the font, so every word gets its place.
      const spread = set ? Boolean(set.style.wordSpacing) : own.textAlign === "justify";
      const verbatim = own.whiteSpace.startsWith("pre");
      const place = (rect: { top: number; height: number }) => ({
        y: rect.top - (Number.isFinite(lineHeight) ? (lineHeight - rect.height) / 2 : 0),
        ...(ascent !== undefined &&
          descent !== undefined && {
            baseline: rect.top + (rect.height - ascent - descent) / 2 + ascent,
          }),
      });
      if (isDirected(el)) {
        for (const piece of directed(node, spread)) {
          lines.push({
            top: piece.top,
            right: piece.right,
            height: piece.height,
            of,
            x: piece.left,
            ...place(piece),
            text: piece.text,
            ...(piece.rtl && { rtl: true, width: piece.right - piece.left }),
            ...inBlock,
            ...(run !== undefined && { run: Number(run) }),
          });
        }
        continue;
      }
      for (const match of node.data.matchAll(/\S+\s*|\s+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].trimEnd().length);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        const text = run === undefined || verbatim ? match[0] : match[0].replace(/\s+/g, " ");
        const last = lines.at(-1);
        if (!spread && last?.of === of && Math.abs(rect.top - last.top) < rect.height / 2) {
          last.text += text;
          last.right = Math.max(last.right, rect.right);
        } else {
          lines.push({
            top: rect.top,
            right: rect.right,
            height: rect.height,
            of,
            x: rect.left,
            ...place(rect),
            text,
            ...inBlock,
            ...(run !== undefined && { run: Number(run) }),
          });
        }
      }
    }
    // The hyphen of a divided word is drawn by the stylesheet, so it is not among the words.
    for (const cut of el.querySelectorAll(".rln-h")) {
      if (!keptLine(cut)) continue;
      const end = lines.findLast((l) => cut.contains(l.of));
      if (end) {
        end.text = `${end.text.trimEnd()}-`;
        end.right = Number.NaN;
      }
    }
    // Lines cut off after a number of them end in an ellipsis that is not part of the text.
    if (/^\d+$/.test(style.getPropertyValue("-webkit-line-clamp"))) {
      const box = el.getBoundingClientRect();
      const shown = lines.filter((l) => l.top + l.height / 2 < box.bottom);
      const end = shown.at(-1);
      if (end && shown.length < lines.length && pen) {
        setPen(view.getComputedStyle(end.of));
        const room = box.right - (Number.parseFloat(style.paddingRight) || 0) - end.x;
        let text = end.text.trimEnd();
        while (text && pen.measureText(`${text}…`).width > room) text = text.slice(0, -1);
        end.text = `${text.trimEnd()}…`;
        end.right = Number.NaN;
      }
      lines = shown;
    }
    const markers: TextLine[] = [];
    [...el.querySelectorAll(":scope > .rli")].forEach((item, i) => {
      const own = view.getComputedStyle(item);
      const type = own.listStyleType;
      const mark = type === "decimal" ? `${i + 1}.` : MARKERS[type];
      const first = lines.find((l) => item.contains(l.of));
      if (!mark || !first || !pen) return;
      setPen(own);
      const width = pen.measureText(mark).width;
      const gap = pen.measureText(type === "decimal" ? " " : "n").width;
      const { left, right } = item.getBoundingClientRect();
      const rtl = own.direction === "rtl";
      const inside = own.listStylePosition === "inside";
      markers.push({
        x: rtl ? (inside ? right - width : right + gap) : inside ? left : left - width - gap,
        ...(rtl && { rtl, width }),
        block: i,
        y: first.y,
        baseline: first.baseline,
        text: mark,
      });
    });
    if (lines.length === 0) continue;
    out[key] = [
      ...markers,
      ...lines.map(({ top, right, height, of: _, text, ...line }, i) => {
        const next = lines[i + 1];
        return {
          ...line,
          // Of the words without a space after them; unknown once the text was changed.
          ...(right > line.x && { width: right - line.x }),
          // The space before the next look on the same line is part of the line.
          text: next && Math.abs(next.top - top) < height ? text : text.trimEnd(),
          ...(line.run !== undefined && {
            box: { x: line.x, y: top, width: (right || line.x) - line.x, height },
          }),
        };
      }),
    ];
  }
  return out;
}

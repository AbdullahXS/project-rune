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
} from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import { installMeasurer, settleMeasures } from "../editorial/measurer.ts";
import { directedReader, isDirected } from "./directed.ts";
import { loadWebFonts } from "./font-cache.ts";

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
  width?: number | undefined;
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
    if (!asset || asset.kind === "vector") continue;
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    if (blob) assetUrls.set(id, toDataUrl(blob.bytes, asset.storage.mime));
    else warnings.push(`"${asset.name}" is not stored on this device and was left out.`);
  }
  const href = googleFontsHref(doc.dna);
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

export interface PageLayout {
  width: number;
  height: number;
  /** Stylesheet used for the layout. */
  css: string;
  document: Document;
  dispose(): void;
}

const fixedViewportUnits = (css: string) =>
  css.replace(
    /(-?\d*\.?\d+)(?:s|l|d)?vh\b/g,
    (_, n: string) => `${(Number(n) * VIEWPORT_HEIGHT) / 100}px`,
  );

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
    fixedViewportUnits(
      compileStylesheet(doc, [pageId], { mode: "export", assetUrl, motion: false }),
    ),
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
function keyOf(el: Element): string | null {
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
    for (const node of texts) {
      const of = node.parentElement!;
      const run = of.closest("[data-rune-run]")?.getAttribute("data-rune-run");
      const own = view.getComputedStyle(of);
      setPen(own);
      const font = pen?.measureText("Hg");
      const ascent = font?.fontBoundingBoxAscent;
      const descent = font?.fontBoundingBoxDescent;
      const set = of.closest<HTMLElement>(".rln");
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
            ...(run !== undefined && { run: Number(run) }),
          });
        }
      }
    }
    // The hyphen of a divided word is drawn by the stylesheet, so it is not among the words.
    for (const cut of el.querySelectorAll(".rln-h")) {
      const end = lines.findLast((l) => cut.contains(l.of));
      if (end) end.text = `${end.text.trimEnd()}-`;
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
          // The space before the next look on the same line is part of the line.
          text: next && Math.abs(next.top - top) < height ? text : text.trimEnd(),
          ...(line.run !== undefined && {
            box: { x: line.x, y: top, width: right - line.x, height },
          }),
        };
      }),
    ];
  }
  return out;
}

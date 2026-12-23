/**
 * Lays a page out off screen, exactly as the compiler exports it, so that it can be rasterised,
 * turned into SVG or measured. Works without a server: images and fonts become data URLs.
 */
import {
  compileStylesheet,
  googleFontsHref,
  pageNodeIds,
  referencedAssets,
  renderPage,
  toHtml,
} from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextLine {
  x: number;
  y: number;
  text: string;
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

async function inlineWebFonts(
  href: string,
  signal: AbortSignal | undefined,
): Promise<{ css: string; ok: boolean }> {
  try {
    const sheet = await fetch(href, { signal: signal ?? null });
    if (!sheet.ok) return { css: "", ok: false };
    let css = await sheet.text();
    const urls = [...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g) ?? [])];
    const inlined = await Promise.all(
      urls.map(async (url) => {
        const file = await fetch(url, { signal: signal ?? null });
        if (!file.ok) throw new Error(`Font request failed: ${file.status}`);
        return [url, toDataUrl(new Uint8Array(await file.arrayBuffer()), "font/woff2")] as const;
      }),
    );
    for (const [url, data] of inlined) css = css.replaceAll(url, data);
    return { css, ok: true };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { css: "", ok: false };
  }
}

/** Reads every image and font the pages use. Missing files become warnings, not failures. */
export async function loadResources(
  doc: RuneDocument,
  pageIds: readonly string[],
  signal?: AbortSignal,
): Promise<Resources> {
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
  const fonts = href ? await inlineWebFonts(href, signal) : { css: "", ok: true };
  if (!fonts.ok) {
    warnings.push("Web fonts could not be downloaded, so a system font was used instead.");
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

/** The lines the browser broke each element's own text into. */
export function measureLines(doc: Document): Record<string, TextLine[]> {
  const out: Record<string, TextLine[]> = {};
  const range = doc.createRange();
  for (const { key, el } of measured(doc)) {
    const texts = [...el.childNodes].filter((n): n is Text => n.nodeType === 3);
    if (texts.length === 0) continue;
    const lineHeight = Number.parseFloat(doc.defaultView!.getComputedStyle(el).lineHeight);
    const lines: { top: number; x: number; y: number; text: string }[] = [];
    for (const node of texts) {
      for (const match of node.data.matchAll(/\S+\s*|\s+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].trimEnd().length);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        const last = lines.at(-1);
        if (last && Math.abs(rect.top - last.top) < rect.height / 2) {
          last.text += match[0];
        } else {
          const leading = Number.isFinite(lineHeight) ? (lineHeight - rect.height) / 2 : 0;
          lines.push({ top: rect.top, x: rect.left, y: rect.top - leading, text: match[0] });
        }
      }
    }
    if (lines.length > 0) {
      out[key] = lines.map(({ x, y, text }) => ({ x, y, text: text.trimEnd() }));
    }
  }
  return out;
}

/** One page of a document as a static, script-free HTML document, for previews and thumbnails. */

import {
  compilePageCss,
  compileStylesheet,
  composeDocument,
  googleFontsHref,
  overlaysOf,
  renderPage,
  toHtml,
} from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { APP_FONTS, fontSource } from "../fonts.ts";

/** Website pages have no fixed size; they are previewed as a desktop screen. */
export const WEB_PREVIEW = { width: 1280, height: 800 };

export const frameSize = (doc: RuneDocument, pageId: string) =>
  doc.pages[pageId]?.artboard ?? WEB_PREVIEW;

const POLICY = [
  "default-src 'none'",
  `style-src 'unsafe-inline' https://fonts.googleapis.com ${APP_FONTS}`,
  `font-src https://fonts.gstatic.com ${APP_FONTS} data:`,
  "img-src data: blob:",
].join("; ");

const cache = new WeakMap<RuneDocument, Map<string, string>>();

export function frameHtml(
  doc: RuneDocument,
  pageId: string,
  assetUrl?: (assetId: string) => string | undefined,
  /** Names the elements, for previews that look for one of them. */
  runeIds = false,
): string {
  let pages = cache.get(doc);
  if (!pages) {
    pages = new Map();
    cache.set(doc, pages);
  }
  const hit = assetUrl || runeIds ? undefined : pages.get(pageId);
  if (hit) return hit;
  const page = renderPage(doc, pageId, {
    mode: "canvas",
    runeIds,
    placeholders: Boolean(assetUrl),
    assetUrl,
  });
  const fonts = fontSource(googleFontsHref(doc.dna));
  const html = [
    "<!doctype html><html><head><meta charset='utf-8'>",
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    fonts ? `<link rel="stylesheet" href="${fonts.replaceAll("&", "&amp;")}">` : "",
    `<style>${compilePageCss(doc, pageId, { mode: "canvas", assetUrl })}`,
    "html{height:auto;overflow:hidden}body{min-height:0}</style></head>",
    `<body class="${page.className}"${page.dir ? ` dir="${page.dir}"` : ""}>${toHtml(page.children)}</body></html>`,
  ].join("");
  if (!assetUrl && !runeIds) pages.set(pageId, html);
  return html;
}

/** A page for the preview: with the overlays it can open, ready for `startInteractions`. */
export function previewHtml(
  source: RuneDocument,
  pageId: string,
  assetUrl: (assetId: string) => string | undefined,
): string {
  // What a parent page lends can open overlays too.
  const doc = composeDocument(source);
  const page = renderPage(doc, pageId, {
    mode: "canvas",
    placeholders: true,
    assetUrl,
    live: true,
  });
  const overlays = overlaysOf(doc, pageId);
  const css = compileStylesheet(doc, [pageId, ...overlays], {
    mode: "canvas",
    assetUrl,
    overlays,
    live: "preview",
  });
  const fonts = fontSource(googleFontsHref(doc.dna));
  return [
    "<!doctype html><html><head><meta charset='utf-8'>",
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    fonts ? `<link rel="stylesheet" href="${fonts.replaceAll("&", "&amp;")}">` : "",
    `<style>${css}html{height:auto}body{min-height:0}</style></head>`,
    `<body class="${page.className}"${page.dir ? ` dir="${page.dir}"` : ""}>${toHtml([...page.children, ...page.overlays])}</body></html>`,
  ].join("");
}

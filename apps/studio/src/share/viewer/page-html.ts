/** One page of a frozen review snapshot as a static document that cannot run anything. */
import { compilePageCss, googleFontsHref, renderPage, toHtml } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";

const POLICY = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data: blob:",
  "img-src data: blob:",
].join("; ");

/** Website pages have no fixed size; they are reviewed at one desktop width so pins stay put. */
export const REVIEW_WIDTH = 1280;

export const pageSize = (doc: RuneDocument, pageId: string) =>
  doc.pages[pageId]?.artboard ?? { width: REVIEW_WIDTH, height: 800 };

export function reviewHtml(
  doc: RuneDocument,
  pageId: string,
  assetUrl: (assetId: string) => string | undefined,
): string {
  const page = renderPage(doc, pageId, {
    mode: "canvas",
    runeIds: true,
    placeholders: true,
    assetUrl,
  });
  const fonts = googleFontsHref(doc.dna);
  return [
    "<!doctype html><html><head><meta charset='utf-8'>",
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
    fonts ? `<link rel="stylesheet" href="${fonts.replaceAll("&", "&amp;")}">` : "",
    `<style>${compilePageCss(doc, pageId, { mode: "canvas", assetUrl })}`,
    "html{height:auto;overflow:hidden}body{min-height:0;margin:0}</style></head>",
    `<body class="${page.className}"${page.dir ? ` dir="${page.dir}"` : ""}>${toHtml(page.children)}</body></html>`,
  ].join("");
}

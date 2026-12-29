/** A page as one closed document, for a frame that may load nothing. */
import { renderPage, toHtml } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { exportStyles, type Resources } from "../export/layout.ts";

export function pageHtml(doc: RuneDocument, pageId: string, resources: Resources): string {
  const assetUrl = (id: string) => resources.assetUrls.get(id);
  const css = [
    resources.fontCss,
    exportStyles(doc, pageId, resources.assetUrls),
    "html,body{margin:0}html{overflow:hidden}",
  ].join("\n");
  const page = renderPage(doc, pageId, { mode: "export", assetUrl, classes: new Map() });
  // No scripts, no network: the frame may only draw what it is given.
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${css.replaceAll("</", "<\\/")}</style><body class="${page.className}">${toHtml(page.children)}`;
}

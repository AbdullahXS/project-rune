/** A variant of a page as a picture to look at, with what it breaks. */
import type { RuneDocument } from "@rune/document";
import { layoutPage, loadResources } from "../export/layout.ts";
import { type LayoutFinding, layoutFindings, measurePages } from "../layout-check/measure.ts";

export interface Shown {
  html: string;
  width: number;
  height: number;
}

export async function findings(
  doc: RuneDocument,
  pageId: string,
  width: number,
  signal: AbortSignal,
): Promise<LayoutFinding[]> {
  return layoutFindings(await measurePages(doc, [pageId], width, signal));
}

export async function picture(
  doc: RuneDocument,
  pageId: string,
  width: number,
  signal: AbortSignal,
): Promise<Shown> {
  const resources = await loadResources(doc, [pageId], signal);
  const layout = await layoutPage(doc, pageId, resources, width);
  try {
    const html = `<!doctype html><meta charset="utf-8"><style>${layout.css.replaceAll("</", "<\\/")}</style>${layout.document.body.outerHTML}`;
    return { html, width: layout.width, height: layout.height };
  } finally {
    layout.dispose();
  }
}

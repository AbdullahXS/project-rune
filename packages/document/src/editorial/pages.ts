/** Parent pages and page numbers. */
import type { Page, RuneDocument } from "../schema/document.ts";
import type { BaselineGrid, NumberStyle } from "../schema/editorial.ts";

type Pages = Pick<RuneDocument, "pages" | "pageOrder">;
const pageOf = (doc: Pick<RuneDocument, "pages">, id: string | undefined): Page | undefined =>
  id !== undefined && Object.hasOwn(doc.pages, id) ? doc.pages[id] : undefined;

/** The pages that are published, in order. Parent pages only lend their elements. */
export const outputPages = (doc: Pages): string[] =>
  doc.pageOrder.filter((id) => doc.pages[id]?.role !== "parent");

export const parentPages = (doc: Pages): string[] =>
  doc.pageOrder.filter((id) => doc.pages[id]?.role === "parent");

/** The parent of a page, then the parent's own parent, and so on. */
export function parentChain(doc: Pick<RuneDocument, "pages">, pageId: string): string[] {
  const out: string[] = [];
  let page = pageOf(doc, pageId);
  while (page?.parent && out.length < 20) {
    const { pageId: next } = page.parent;
    if (next === pageId || out.includes(next)) break;
    page = pageOf(doc, next);
    if (page?.role !== "parent") break;
    out.push(next);
  }
  return out;
}

/** The baseline grid a page uses: its own, or that of the nearest parent page that has one. */
export function baselineOf(
  doc: Pick<RuneDocument, "pages">,
  pageId: string,
): BaselineGrid | undefined {
  for (const id of [pageId, ...parentChain(doc, pageId)]) {
    const grid = doc.pages[id]?.baseline;
    if (grid) return grid;
  }
  return undefined;
}

const ROMAN = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
] as const;

export function formatPageNumber(value: number, style: NumberStyle = "decimal"): string {
  if (value < 1 || style === "decimal") return String(value);
  if (style === "upper-alpha") {
    // A to Z, then AA to ZZ, as other layout programs count.
    let out = "";
    for (let n = value; n > 0; n = Math.floor((n - 1) / 26)) {
      out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    }
    return out;
  }
  if (value > 4999) return String(value);
  let left = value;
  let out = "";
  for (const [size, letters] of ROMAN) {
    while (left >= size) {
      out += letters;
      left -= size;
    }
  }
  return style === "upper-roman" ? out.toUpperCase() : out;
}

export interface PageLabel {
  /** As printed on the page. */
  number: string;
  /** Position among the published pages, from 1. */
  position: number;
}

export function pageLabels(doc: Pages): Map<string, PageLabel> {
  const out = new Map<string, PageLabel>();
  let next = 1;
  let style: NumberStyle = "decimal";
  for (const [i, id] of outputPages(doc).entries()) {
    const own = doc.pages[id]?.numbering;
    if (own) {
      next = own.start ?? next;
      style = own.style ?? "decimal";
    }
    out.set(id, { number: formatPageNumber(next, style), position: i + 1 });
    next++;
  }
  return out;
}

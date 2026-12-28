/** One page of a design as a page of a PDF. */
import type { RuneDocument } from "@rune/document";
import { pageForHref } from "../frames/links.ts";
import { directedReader, isDirected } from "./directed.ts";
import { layoutPage, type Resources } from "./layout.ts";
import type { PdfLink, PdfPage, PdfWord } from "./pdf.ts";
import { renderPageImage } from "./raster.ts";

/** Three dots for each pixel are sharp in print; very large pages get fewer. */
const DENSITY = 3;
const MAX_PIXELS = 36_000_000;

export const densityFor = (width: number, height: number) =>
  Math.min(DENSITY, Math.sqrt(MAX_PIXELS / (width * height)));

/** The words as people see them, one entry for each piece on a line. */
export function wordsOf(doc: Document): PdfWord[] {
  // Plain words one by one; the words of a right-to-left or mixed paragraph together.
  const words: (PdfWord | PdfWord[])[] = [];
  const turned = new Map<Element, { fromRight: boolean; words: PdfWord[] }>();
  const directed = directedReader(doc);
  const range = doc.createRange();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest("script,style,noscript")) continue;
    const style = doc.defaultView!.getComputedStyle(parent);
    if (style.visibility === "hidden") continue;
    const cased = (text: string) =>
      style.textTransform === "uppercase"
        ? text.toUpperCase()
        : style.textTransform === "lowercase"
          ? text.toLowerCase()
          : text;
    if (isDirected(parent)) {
      for (const piece of directed(node as Text, true)) {
        const { left: x, top: y, right, height } = piece;
        let block = turned.get(piece.paragraph);
        if (!block) {
          block = { fromRight: piece.fromRight, words: [] };
          turned.set(piece.paragraph, block);
          words.push(block.words);
        }
        // Glyphs lie in the file as they are seen; readers turn right-to-left ones round again.
        const text = cased(piece.text);
        block.words.push({
          text: piece.rtl ? [...text].reverse().join("") : text,
          x,
          y,
          width: right - x,
          height,
        });
      }
      continue;
    }
    for (const match of (node as Text).data.matchAll(/\S+/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = range.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) continue;
      words.push({
        text: cased(match[0]),
        x: box.left,
        y: box.top,
        width: box.width,
        height: box.height,
      });
    }
  }
  // Written line by line in the direction the paragraph is read, which is the order found again.
  for (const block of turned.values()) {
    const to = block.fromRight ? -1 : 1;
    block.words.sort((a, b) => (Math.abs(a.y - b.y) < a.height / 2 ? (a.x - b.x) * to : a.y - b.y));
  }
  return words.flat();
}

function linksOf(doc: RuneDocument, inside: Document, pageIds: readonly string[]): PdfLink[] {
  return [...inside.querySelectorAll("a[href]")].flatMap((link): PdfLink[] => {
    const href = link.getAttribute("href") ?? "";
    const page = pageIds.indexOf(pageForHref(doc, href) ?? "");
    const to = page >= 0 ? page : /^(https?:|mailto:|tel:)/i.test(href) ? href : null;
    if (to === null) return [];
    return [...link.getClientRects()]
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height, to }));
  });
}

export async function renderPdfPage(
  doc: RuneDocument,
  pageId: string,
  options: {
    /** Every page of the file, in order: links between them stay inside it. */
    pageIds: readonly string[];
    viewportWidth: number;
    resources: Resources;
    signal?: AbortSignal;
  },
): Promise<PdfPage> {
  const layout = await layoutPage(doc, pageId, options.resources, options.viewportWidth);
  const { width, height } = layout;
  let words: PdfWord[];
  let links: PdfLink[];
  try {
    words = wordsOf(layout.document);
    links = linksOf(doc, layout.document, options.pageIds);
  } finally {
    layout.dispose();
  }
  const image = await renderPageImage(doc, pageId, {
    format: "jpeg",
    quality: 0.95,
    scale: densityFor(width, height),
    viewportWidth: options.viewportWidth,
    resources: options.resources,
    ...(options.signal && { signal: options.signal }),
  });
  return {
    width,
    height,
    image: {
      jpeg: new Uint8Array(await image.blob.arrayBuffer()),
      width: image.width,
      height: image.height,
    },
    words,
    links,
  };
}

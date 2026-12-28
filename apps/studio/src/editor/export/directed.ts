/**
 * Where right-to-left and mixed text lies, piece by piece. The browser has already ordered it; a
 * piece is a stretch that runs one way on one line, so that SVG and PDF can place it exactly and
 * have it shaped on its own.
 */
import { bidiLevels, hasRtl } from "@rune/graphics";

export interface DirectedPiece {
  /** In reading order, without the spaces at its ends. */
  text: string;
  rtl: boolean;
  /** The block it is ordered in, and whether that block is read from the right. */
  paragraph: Element;
  fromRight: boolean;
  left: number;
  right: number;
  top: number;
  height: number;
}

const graphemes = new Intl.Segmenter();

/** The block the browser orders a text in. */
function paragraphOf(node: Text): Element {
  const view = node.ownerDocument.defaultView!;
  let el = node.parentElement!;
  while (el.parentElement && view.getComputedStyle(el).display === "inline") el = el.parentElement;
  return el;
}

/** Whether a text needs more than its plain left-to-right words. */
export function isDirected(el: Element): boolean {
  return (
    el.ownerDocument.defaultView!.getComputedStyle(el).direction === "rtl" ||
    hasRtl(el.textContent ?? "")
  );
}

/** A reader of pieces, which works out each paragraph once. */
export function directedReader(doc: Document) {
  const paragraphs = new Map<
    Element,
    { levels: Uint8Array; starts: Map<Node, number>; fromRight: boolean }
  >();
  const range = doc.createRange();
  const read = (paragraph: Element) => {
    let known = paragraphs.get(paragraph);
    if (known) return known;
    const starts = new Map<Node, number>();
    let text = "";
    const walker = doc.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      starts.set(node, text.length);
      text += (node as Text).data;
    }
    const base = doc.defaultView!.getComputedStyle(paragraph).direction === "rtl" ? "rtl" : "ltr";
    known = { levels: bidiLevels(text, base), starts, fromRight: base === "rtl" };
    paragraphs.set(paragraph, known);
    return known;
  };

  /** `byWord` also cuts at every space, for lines that are spread and for search. */
  return (node: Text, byWord: boolean): DirectedPiece[] => {
    const paragraph = paragraphOf(node);
    const { levels, starts, fromRight } = read(paragraph);
    const from = starts.get(node) ?? 0;
    const out: DirectedPiece[] = [];
    let open: DirectedPiece | null = null;
    let level = -1;
    let spaces = "";
    for (const { segment, index } of graphemes.segment(node.data)) {
      if (/^\s+$/u.test(segment)) {
        spaces += " ";
        if (byWord || segment.includes("\n")) open = null;
        continue;
      }
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      const own = levels[from + index] ?? 0;
      if (open && own === level && Math.abs(rect.top - open.top) < rect.height / 2) {
        open.text += spaces + segment;
        open.left = Math.min(open.left, rect.left);
        open.right = Math.max(open.right, rect.right);
      } else {
        open = {
          text: segment,
          rtl: own % 2 === 1,
          paragraph,
          fromRight,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          height: rect.height,
        };
        level = own;
        out.push(open);
      }
      spaces = "";
    }
    return out;
  };
}

/**
 * How many lines a text takes at the width its element is given, measured with the real font.
 * For rules on lines. Null where the width is left to the layout: then only the text's own
 * breaks count, so nothing is ever refused on a guess.
 */
import { isTokenRef, type RuneDocument, resolveToken, textOf, typeSize } from "@rune/document";

/** Greedy wrapping, as the browser does it: words stay whole unless one is wider than the line. */
export function wrappedLines(text: string, width: number, widthOf: (s: string) => number): number {
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    lines++;
    let line = "";
    for (const word of paragraph.split(/(?<= )/)) {
      if (!line || widthOf((line + word).trimEnd()) <= width) line += word;
      else {
        lines++;
        line = word;
      }
    }
  }
  return lines;
}

/** The width in pixels the element's words have, when the design says so. */
export function textRoom(doc: RuneDocument, nodeId: string): number | null {
  let taken = 0;
  for (let node = doc.nodes[nodeId]; node; node = doc.nodes[node.parentId ?? ""]) {
    const { width, paddingLeft, paddingRight } = node.style.base;
    for (const pad of [paddingLeft, paddingRight]) if (typeof pad === "number") taken += pad;
    if (typeof width === "number") return Math.max(1, width - taken);
  }
  return null;
}

export function countLines(doc: RuneDocument, nodeId: string): number | null {
  const node = doc.nodes[nodeId];
  const text = node && textOf(node);
  const width = textRoom(doc, nodeId);
  if (!node || !text || width === null || typeof window === "undefined") return null;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  const style = node.style.base;
  const role = isTokenRef(style.textStyle)
    ? (resolveToken(doc.dna, style.textStyle.token) as { font?: string; weight?: number })
    : undefined;
  const font = isTokenRef(style.fontFamily)
    ? (resolveToken(doc.dna, style.fontFamily.token) as { family?: string })
    : doc.dna.font[role?.font ?? (node.type === "heading" ? "display" : "body")];
  const size = typeSize(doc, nodeId);
  const weight = typeof style.fontWeight === "number" ? style.fontWeight : (role?.weight ?? 400);
  context.font = `${weight} ${size}px "${font?.family ?? "sans-serif"}"`;
  const spacing = typeof style.letterSpacing === "number" ? style.letterSpacing * size : 0;
  const upper = style.textTransform === "uppercase";
  return wrappedLines(
    upper ? text.toUpperCase() : text,
    width,
    (s) => context.measureText(s).width + spacing * s.length,
  );
}

/**
 * Which way the text of an element runs, written as the HTML `dir` attribute so that the canvas and
 * every export say the same. A design without right-to-left text and without a direction setting
 * gets no attribute at all.
 */
import type { RuneDocument, RuneNode } from "@rune/document";
import { type Direction, firstStrong } from "@rune/graphics";

/** What an element hands down: a fixed direction, or "auto" for each text to decide by itself. */
export type Inherited = Direction | "auto" | undefined;

// Text being typed is drawn from a copy of the node that may carry no look.
const ownOf = (node: RuneNode): Inherited => node.style?.base.direction;

export const wordsOf = (node: RuneNode): string | null =>
  node.type === "text" || node.type === "heading" || node.type === "link"
    ? node.props.text
    : node.type === "button"
      ? node.props.label
      : null;

export interface Resolved {
  /** The attribute of the element; undefined when it follows its parent. */
  dir: Direction | undefined;
  /** Decided by the words, so each paragraph of them decides for itself. */
  detected: boolean;
  inherited: Inherited;
}

export function resolveDirection(node: RuneNode, inherited: Inherited): Resolved {
  const own = ownOf(node);
  const down = own ?? inherited;
  const words = wordsOf(node);
  if (own === "ltr" || own === "rtl") return { dir: own, detected: false, inherited: own };
  if (words === null || (own !== "auto" && (inherited === "ltr" || inherited === "rtl"))) {
    return { dir: undefined, detected: false, inherited: down };
  }
  const found = firstStrong(words);
  const dir = down === "auto" ? (found ?? "ltr") : found === "rtl" ? "rtl" : undefined;
  return { dir, detected: true, inherited: down };
}

/** What the elements around `node` hand down to it. */
export function inheritedDirection(doc: Pick<RuneDocument, "nodes">, node: RuneNode): Inherited {
  let parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  for (let depth = 0; parent && depth < 100; depth++) {
    const own = ownOf(parent);
    if (own) return own;
    parent = parent.parentId ? doc.nodes[parent.parentId] : undefined;
  }
  return undefined;
}

/** The `dir` of one element of a document, for renderers that do not walk the whole page. */
export const directionAttr = (
  doc: Pick<RuneDocument, "nodes">,
  node: RuneNode,
): Direction | undefined => resolveDirection(node, inheritedDirection(doc, node)).dir;

/** The `dir` of the page itself, from the setting of its root. */
export function pageDirection(
  doc: Pick<RuneDocument, "nodes">,
  rootId: string,
): Direction | undefined {
  const own = doc.nodes[rootId]?.style.base.direction;
  if (own !== "auto") return own;
  const texts: string[] = [];
  const visit = (id: string, depth: number) => {
    const node = doc.nodes[id];
    if (!node || node.hidden || depth > 100) return;
    texts.push(wordsOf(node) ?? "");
    for (const child of node.children) visit(child, depth + 1);
  };
  visit(rootId, 0);
  return firstStrong(texts.join(" ")) ?? undefined;
}

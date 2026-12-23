/** Which element a press means: groups are taken as a whole until they are entered. */
import type { RuneDocument } from "@rune/document";
import { ancestors, isFree } from "../selection.ts";

/** A free frame that only holds free elements together. */
export function isGroup(doc: RuneDocument, id: string): boolean {
  const node = doc.nodes[id];
  if (node?.type !== "frame" || !isFree(node) || node.children.length === 0) return false;
  const { display } = node.style.base;
  if (display === "flex" || display === "grid") return false;
  return node.children.every((child) => isFree(doc.nodes[child]));
}

/** The outermost group around `hit` that the selection is not inside of, or `hit` itself. */
export function pickAt(doc: RuneDocument, hit: string, selection: string | null): string {
  const entered = new Set(selection ? ancestors(doc, selection) : []);
  const chain = [hit, ...ancestors(doc, hit)];
  return chain.findLast((id) => isGroup(doc, id) && !entered.has(id)) ?? hit;
}

/** One level further into the selected group, towards `hit`. Null when no group is selected. */
export function stepInto(doc: RuneDocument, hit: string, selection: string | null): string | null {
  if (!selection || hit === selection || !isGroup(doc, selection)) return null;
  const chain = [hit, ...ancestors(doc, hit)];
  const at = chain.indexOf(selection);
  return at > 0 ? chain[at - 1]! : null;
}

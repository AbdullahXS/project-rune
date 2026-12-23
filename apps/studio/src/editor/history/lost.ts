import type { RuneDocument, RuneNode } from "@rune/document";

/**
 * What a page had then and the design no longer has: the outermost elements only, and only those
 * whose place still exists, because the rest comes back with its page.
 */
export function lostElements(then: RuneDocument, now: RuneDocument, pageId: string): RuneNode[] {
  const out: RuneNode[] = [];
  const visit = (id: string) => {
    const node = then.nodes[id];
    if (!node) return;
    if (now.nodes[id]) for (const child of node.children) visit(child);
    else if (node.parentId && now.nodes[node.parentId]) out.push(node);
  };
  const root = then.pages[pageId]?.rootId;
  if (root) visit(root);
  return out;
}

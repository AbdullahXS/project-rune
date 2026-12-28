/** Which top-level parts of a page changed, told apart by the identity of their nodes. */
import { instanceComponents, type RuneDocument, type RuneNode } from "@rune/document";

export interface Section {
  id: string;
  /** Its nodes, parents first, including the components it shows. */
  nodes: RuneNode[];
}

export function sectionsOf(doc: RuneDocument, pageId: string): Section[] {
  const root = doc.nodes[doc.pages[pageId]?.rootId ?? ""];
  return (root?.children ?? []).map((id) => {
    const nodes: RuneNode[] = [];
    const seen = new Set<string>();
    const visit = (nodeId: string) => {
      const node = doc.nodes[nodeId];
      if (!node || seen.has(nodeId)) return;
      seen.add(nodeId);
      // A component comes before the instance showing it, so the placement's styles win.
      if (node.type === "instance") {
        for (const componentId of instanceComponents(node)) {
          const component = doc.components?.[componentId];
          if (component) visit(component.rootId);
        }
      }
      nodes.push(node);
      node.children.forEach(visit);
    };
    visit(id);
    return { id, nodes };
  });
}

export const sameNodes = (a: readonly RuneNode[], b: readonly RuneNode[]) =>
  a.length === b.length && a.every((node, i) => node === b[i]);

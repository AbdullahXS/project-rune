/** Prototype links: a button or link whose address is another page of the project. */
import { actionsOf, outputPages, type RuneDocument } from "@rune/document";

export interface PageLink {
  nodeId: string;
  from: string;
  to: string;
}

export const hrefForPage = (doc: RuneDocument, pageId: string): string =>
  `/${doc.pages[pageId]?.slug ?? ""}`;

/** The page an address leads to, or null for outside links and unknown paths. */
export function pageForHref(doc: RuneDocument, href: string | undefined): string | null {
  if (!href?.startsWith("/") || href.startsWith("//")) return null;
  const slug = href.slice(1).split(/[#?]/)[0]!.replace(/\/$/, "");
  return outputPages(doc).find((id) => doc.pages[id]?.slug === slug) ?? null;
}

export function pageLinks(doc: RuneDocument): PageLink[] {
  const links: PageLink[] = [];
  for (const from of doc.pageOrder) {
    const walk = (nodeId: string) => {
      const node = doc.nodes[nodeId];
      if (!node || node.hidden) return;
      if (node.type === "button" || node.type === "link") {
        const to = pageForHref(doc, node.props.href);
        if (to) links.push({ nodeId, from, to });
      }
      for (const action of actionsOf(node)) {
        const to =
          action.do === "go"
            ? pageForHref(doc, action.href)
            : action.do === "open" || action.do === "swap"
              ? action.pageId
              : null;
        if (to && !links.some((l) => l.nodeId === nodeId && l.to === to)) {
          links.push({ nodeId, from, to });
        }
      }
      node.children.forEach(walk);
    };
    walk(doc.pages[from]!.rootId);
  }
  return links;
}

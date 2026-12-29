/** Screens that a person is led to and that lead nowhere, and overlays that cannot be closed. */
import {
  actionsOf,
  isScreen,
  languagePath,
  parentChain,
  type RuneDocument,
  type RuneNode,
} from "@rune/document";

/** The page an address of this document leads to; undefined for one that is not a page. */
export function pageAt(doc: RuneDocument, href: string) {
  // `/de/about` is the page "about" in German.
  const plain = languagePath(doc, href)?.href ?? href;
  const slug = (/^\/([^?#]*)/.exec(plain)?.[1] ?? "").replace(/\/$/, "").replace(/\.html$/, "");
  return Object.values(doc.pages).find((p) => p.slug === slug);
}

/** Every address among an element's properties, those inside rich text too. */
function addresses(value: unknown, out: string[] = []): string[] {
  if (typeof value !== "object" || value === null) return out;
  for (const [key, inner] of Object.entries(value)) {
    if (key === "href" && typeof inner === "string") out.push(inner);
    else addresses(inner, out);
  }
  return out;
}

interface Exits {
  screens: Set<string>;
  overlays: Set<string>;
  /** Back, or out of the design. */
  away: boolean;
  closes: boolean;
}

function exitsOf(doc: RuneDocument, nodes: readonly RuneNode[]): Exits {
  const out: Exits = { screens: new Set(), overlays: new Set(), away: false, closes: false };
  const follow = (href: string) => {
    if (href.startsWith("/")) {
      const page = pageAt(doc, href);
      if (page) out.screens.add(page.id);
    } else if (href !== "" && !href.startsWith("#")) out.away = true;
  };
  for (const node of nodes) {
    // What an instance changes is already in the nodes it shows.
    if (node.type !== "instance") addresses(node.props).forEach(follow);
    for (const action of actionsOf(node)) {
      if (action.do === "go") follow(action.href);
      else if (action.do === "back") out.away = true;
      else if (action.do === "close") out.closes = true;
      else if (action.do === "open" || action.do === "swap") {
        out.overlays.add(action.pageId);
        if (action.do === "swap") out.closes = true;
      }
    }
  }
  return out;
}

export interface DeadEnd {
  pageId: string;
  kind: "screen" | "overlay";
}

/** `nodesOf` gives the visible elements of a page, components unfolded. */
export function deadEnds(
  doc: RuneDocument,
  nodesOf: (pageId: string) => readonly RuneNode[],
): DeadEnd[] {
  const exits = new Map(
    doc.pageOrder.map((id) => [
      id,
      exitsOf(
        doc,
        [id, ...parentChain(doc, id)].flatMap((p) => nodesOf(p)),
      ),
    ]),
  );
  /** With what the overlays that open over a screen offer. */
  const whole = (pageId: string) => {
    const seen = new Set<string>();
    const screens = new Set<string>();
    let away = false;
    const add = (id: string) => {
      const own = exits.get(id);
      if (!own || seen.has(id)) return;
      seen.add(id);
      for (const screen of own.screens) screens.add(screen);
      away ||= own.away;
      own.overlays.forEach(add);
    };
    add(pageId);
    screens.delete(pageId);
    return { screens, away };
  };
  const screens = doc.pageOrder.filter((id) => isScreen(doc, id));
  const all = new Map(screens.map((id) => [id, whole(id)]));
  const reached = new Set([...all.values()].flatMap((e) => [...e.screens]));
  const opened = new Set([...exits.values()].flatMap((e) => [...e.overlays]));
  return doc.pageOrder.flatMap((pageId): DeadEnd[] => {
    const own = exits.get(pageId);
    const from = all.get(pageId);
    if (from) {
      const stuck = reached.has(pageId) && from.screens.size === 0 && !from.away;
      return stuck ? [{ pageId, kind: "screen" }] : [];
    }
    const overlay = doc.pages[pageId]?.overlay;
    if (!overlay || !own || !opened.has(pageId)) return [];
    const shut = overlay.closeOutside === false && overlay.closeEscape === false;
    const stuck = shut && !own.closes && !own.away && own.screens.size === 0;
    return stuck ? [{ pageId, kind: "overlay" }] : [];
  });
}

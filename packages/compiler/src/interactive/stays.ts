/** Elements that keep their place while the screen scrolls under them. */
import type { Page, RuneDocument, RuneNode } from "@rune/document";

const cssPx = (v: number) => `${Math.round(v * 100) / 100}px`;

/**
 * The page on whose screen an element lies directly, so that it can stay there: a section or a part
 * of the page itself, and on an artboard also what lies on the sheet that fills it.
 */
export function screenOf(doc: RuneDocument, node: RuneNode): Page | undefined {
  const pageOf = (id: string | null | undefined) =>
    Object.values(doc.pages).find((page) => page.rootId === id);
  const own = pageOf(node.parentId);
  if (own) return own;
  const sheet = doc.nodes[node.parentId ?? ""];
  if (sheet?.type !== "section") return undefined;
  const page = pageOf(sheet.parentId);
  const first = doc.nodes[page?.rootId ?? ""]?.children[0];
  return page?.artboard && first === sheet.id ? page : undefined;
}

/** At which height of the screen an element of an artboard stays. */
function vertical(doc: RuneDocument, node: RuneNode, pageHeight: number): string[] {
  const { top, height, pin } = node.style.base;
  if (typeof top !== "number") return [];
  // Pinned to the lower edge, or to both: its own rules already count from the screen.
  if (pin?.y && pin.y !== "start") return [];
  const size = typeof height === "number" ? height : 0;
  const device = doc.settings.prototype?.device?.height;
  // Drawn within the first screen, it belongs to that; further down, to the end of the page.
  const screen = device !== undefined && top + size <= device ? device : pageHeight;
  const low = pin?.y !== "start" && top + size / 2 > screen / 2;
  return [`top:${low ? `calc(100% - ${cssPx(screen - top)})` : cssPx(top)}`];
}

export function staysCss(
  doc: RuneDocument,
  ids: readonly string[],
  overlays: readonly string[],
  nodeClass: (id: string) => string,
): string[] {
  return ids.flatMap((id) => {
    const node = doc.nodes[id];
    if (!node?.stays) return [];
    const { position, left, width, zIndex } = node.style.base;
    const layer = zIndex === undefined ? ["z-index:1"] : [];
    const page = screenOf(doc, node);
    if (!page) return [];
    let rules = ["position:sticky", "top:0", "bottom:0"];
    if (position === "absolute") {
      // Only what lies on the screen itself can be measured from it.
      if (!page.artboard || overlays.includes(page.id)) return [];
      const x = typeof left === "number" ? left : 0;
      rules = [
        "position:fixed",
        // The artboard stands in the middle of a wider window.
        `left:calc(max(0px,50% - ${cssPx(page.artboard.width / 2)}) + ${cssPx(x)})`,
        ...(typeof width === "number" ? [`width:${cssPx(width)}`] : []),
        ...vertical(doc, node, page.artboard.height),
      ];
    }
    return [`.${nodeClass(id)}{${[...rules, ...layer].join(";")};}`];
  });
}

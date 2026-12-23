/** Boxes and overflow of the open page at the three screen sizes, measured off screen. */
import type { RuneDocument } from "@rune/document";
import type { LayoutInput, Viewport } from "@rune/quality";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { layoutPage, loadResources, measureBoxes, type Resources } from "../export/layout.ts";

/** Images and fonts are the slow part and rarely change between two checks. */
let cached: { key: string; resources: Promise<Resources> } | null = null;

function resourcesFor(doc: RuneDocument, pageId: string) {
  const key = JSON.stringify([doc.id, pageId, doc.assets, doc.dna.font]);
  if (cached?.key !== key) cached = { key, resources: loadResources(doc, [pageId]) };
  return cached.resources;
}

export async function measurePage(doc: RuneDocument, pageId: string): Promise<LayoutInput[]> {
  const page = doc.pages[pageId];
  if (!page) return [];
  const resources = await resourcesFor(doc, pageId);
  const viewports: Viewport[] = page.artboard ? ["desktop"] : ["desktop", "tablet", "mobile"];
  const out: LayoutInput[] = [];
  for (const viewport of viewports) {
    const layout = await layoutPage(doc, pageId, resources, VIEWPORT_WIDTH[viewport]);
    try {
      const boxes = measureBoxes(layout.document);
      const overflow = Object.entries(boxes)
        .filter(([, b]) => b.width > 0 && (b.x + b.width > layout.width + 1 || b.x < -1))
        .map(([id]) => id);
      out.push({ viewport, boxes, overflow });
    } finally {
      layout.dispose();
    }
  }
  return out;
}

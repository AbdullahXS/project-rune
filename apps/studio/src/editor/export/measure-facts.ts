/** Lays the pages out as they will be exported and writes down what preflight needs to know. */
import type { RuneDocument } from "@rune/document";
import { blend, parseColor, type Rgba, toHex } from "@rune/graphics";
import { layoutPage, loadResources } from "./layout.ts";
import { type Fact, isDeadLink } from "./preflight.ts";

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const GENERIC = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "system-ui",
  "cursive",
  "fantasy",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "-apple-system",
  "blinkmacsystemfont",
]);

const unquote = (name: string) => name.trim().replace(/^["']|["']$/g, "");

/** The colour behind an element, or null where a picture or gradient makes it uncertain. */
function behind(el: Element, view: Window): string | null {
  const layers: Rgba[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = view.getComputedStyle(at);
    if (style.backgroundImage !== "none") return null;
    const colour = parseColor(style.backgroundColor);
    if (colour?.a) layers.push(colour);
    if (colour?.a === 1) break;
  }
  return toHex(layers.reduceRight((under, top) => blend(top, under), WHITE));
}

/** Whether a family draws anything of its own: a web font of the page, or one of this computer. */
function fontCheck(inner: Document) {
  const pen = document.createElement("canvas").getContext("2d");
  const web = new Set([...inner.fonts].map((f) => unquote(f.family).toLowerCase()));
  const width = (font: string) => {
    if (!pen) return 0;
    pen.font = font;
    return pen.measureText("mmmwwwiiillWQ@0123456789").width;
  };
  return (family: string) => {
    const name = family.toLowerCase();
    if (GENERIC.has(name) || web.has(name)) return true;
    return ["serif", "monospace"].some(
      (fallback) => width(`72px "${family}", ${fallback}`) !== width(`72px ${fallback}`),
    );
  };
}

export async function measureFacts(
  doc: RuneDocument,
  pageIds: readonly string[],
  viewportWidth: number,
  signal?: AbortSignal,
): Promise<{ facts: Fact[]; missingFonts: Set<string> }> {
  const resources = await loadResources(doc, pageIds, signal);
  const facts: Fact[] = [];
  const missingFonts = new Set<string>();
  for (const pageId of pageIds) {
    if (!doc.pages[pageId]) continue;
    signal?.throwIfAborted();
    const layout = await layoutPage(doc, pageId, resources, viewportWidth);
    try {
      const inner = layout.document;
      const view = inner.defaultView!;
      const has = fontCheck(inner);
      for (const el of inner.querySelectorAll("[data-rune-id],[data-rune-part]")) {
        // A part inside a component is reported as the instance that holds it.
        const nodeId = el.closest("[data-rune-id]")?.getAttribute("data-rune-id");
        if (!nodeId || !doc.nodes[nodeId]) continue;
        const style = view.getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const rect = el.getBoundingClientRect();
        const image = el.matches("img")
          ? (el as HTMLImageElement)
          : el.querySelector(":scope > img");
        const words = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim());
        const fill = parseColor(style.backgroundColor);
        const border =
          style.borderTopStyle === "none" ? 0 : Number.parseFloat(style.borderTopWidth);
        const family = unquote(style.fontFamily.split(",")[0] ?? "");
        if (words && family && !has(family)) missingFonts.add(family);
        facts.push({
          nodeId,
          pageId,
          box: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
          page: { width: layout.width, height: layout.height },
          ...(words && {
            text: {
              size: Number.parseFloat(style.fontSize),
              bold: Number(style.fontWeight) >= 700,
              colour: style.color,
              behind: behind(el, view),
              family,
            },
          }),
          ...(image && {
            picture: {
              width: (image as HTMLImageElement).naturalWidth,
              height: (image as HTMLImageElement).naturalHeight,
              fit: view.getComputedStyle(image).objectFit,
            },
          }),
          paints: [
            // The page's own ground is extended into the bleed by the writer.
            ...(fill?.a && el.parentElement !== inner.body ? [style.backgroundColor] : []),
            ...(border > 0 ? [style.borderTopColor] : []),
          ],
          border: border || 0,
          effect:
            style.boxShadow !== "none" ||
            style.textShadow !== "none" ||
            style.filter !== "none" ||
            style.backdropFilter !== "none" ||
            style.mixBlendMode !== "normal",
          deadLink: isDeadLink(doc, nodeId),
        });
      }
    } finally {
      layout.dispose();
    }
  }
  return { facts, missingFonts };
}

/**
 * Boxes and overflow of the open page at the three screen sizes, measured off screen. The pages are
 * kept between checks and only the parts that changed are laid out again, a few at a time.
 */
import { compileNodeCss, renderPage, type StyleContext, toHtml } from "@rune/compiler";
import type { RuneDocument, RuneNode } from "@rune/document";
import type { LayoutInput, Viewport } from "@rune/quality";
import { viewportWidth } from "../../store/editor-store.ts";
import {
  type Box,
  exportStyles,
  loadResources,
  measureBoxes,
  type Resources,
} from "../export/layout.ts";
import { sameNodes, sectionsOf } from "./sections.ts";
import { slicer } from "./slices.ts";

const VIEWPORT_HEIGHT = 900;
/** The design scores are worked out on a 1280 px desktop page, so it is measured at that width. */
const SCORED_WIDTH = 1280;
const widthOf = (doc: RuneDocument, viewport: Viewport) =>
  viewport === "desktop" ? SCORED_WIDTH : viewportWidth(doc, viewport);
const fixedViewportUnits = (css: string) =>
  css.replace(
    /(-?\d*\.?\d+)(?:s|l|d)?vh\b/g,
    (_, n: string) => `${(Number(n) * VIEWPORT_HEIGHT) / 100}px`,
  );

interface Part {
  nodes: RuneNode[];
  css: string;
  /** Empty for a hidden section. */
  html: string;
}

interface Sheet {
  viewport: Viewport;
  iframe: HTMLIFrameElement;
  doc: Document;
  style: HTMLStyleElement;
  /** What each section currently shows here. */
  shown: Map<string, { part: Part; element: Element | null }>;
}

export function createMeasurer() {
  const parts = new Map<string, Part>();
  let sheets: Sheet[] = [];
  let baseKey: readonly unknown[] = [];
  let baseCss = "";
  let resources: { key: string; value: Promise<Resources> } | null = null;
  let last: LayoutInput[] | null = null;

  const reset = () => {
    for (const sheet of sheets) sheet.iframe.remove();
    sheets = [];
    parts.clear();
    baseKey = [];
    last = null;
  };

  const resourcesFor = (doc: RuneDocument, pageId: string) => {
    const key = JSON.stringify([doc.id, pageId, doc.assets, doc.dna.font]);
    if (resources?.key !== key) resources = { key, value: loadResources(doc, [pageId]) };
    return resources.value;
  };

  function createSheet(viewport: Viewport, width: number, height: number): Sheet {
    const iframe = document.createElement("iframe");
    // No scripts can run; the parent only measures.
    iframe.setAttribute("sandbox", "allow-same-origin");
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.style.cssText = `position:fixed;left:-100000px;top:0;border:0;visibility:hidden;width:${width}px;height:${height}px`;
    document.body.append(iframe);
    const doc = iframe.contentDocument;
    if (!doc) {
      iframe.remove();
      throw new Error("This browser cannot lay the page out.");
    }
    const style = doc.createElement("style");
    doc.head.append(style);
    return { viewport, iframe, doc, style, shown: new Map() };
  }

  /**
   * The same array as last time when nothing that affects layout changed; `null` when the page is
   * gone. Rejects when `signal` aborts.
   */
  async function measure(
    doc: RuneDocument,
    pageId: string,
    signal: AbortSignal,
  ): Promise<LayoutInput[] | null> {
    const page = doc.pages[pageId];
    const root = page && doc.nodes[page.rootId];
    if (!page || !root) return null;
    const loaded = await resourcesFor(doc, pageId);
    const step = slicer(signal);
    const assetUrl = (id: string) => loaded.assetUrls.get(id);
    const viewports: Viewport[] = page.artboard ? ["desktop"] : ["desktop", "tablet", "mobile"];

    const { children: _children, ...rootStyle } = root;
    const nextKey = [pageId, loaded, doc.dna, doc.settings, page, JSON.stringify(rootStyle)];
    if (nextKey.some((value, i) => value !== baseKey[i]) || sheets.length === 0) {
      reset();
      baseKey = nextKey;
      const bare = { ...doc, nodes: { ...doc.nodes, [root.id]: { ...root, children: [] } } };
      baseCss = [
        loaded.fontCss,
        exportStyles(bare, pageId, loaded.assetUrls),
        "html,body{margin:0}html{overflow:hidden}",
      ].join("\n");
      sheets = viewports.map((viewport) =>
        createSheet(
          viewport,
          page.artboard?.width ?? widthOf(doc, viewport),
          page.artboard?.height ?? VIEWPORT_HEIGHT,
        ),
      );
      const bodyClass = renderPage(bare, pageId, { mode: "export", classes: new Map() }).className;
      for (const sheet of sheets) {
        sheet.style.textContent = baseCss;
        sheet.doc.body.className = bodyClass;
      }
    }

    // Background pictures change no box, so the parts are laid out without them.
    // Render what changed. Node rules are cached by the canvas's own unit, one node at a time.
    const sections = sectionsOf(doc, pageId);
    const ctx: StyleContext & { breakpoints: RuneDocument["settings"]["breakpoints"] } = {
      breakpoints: doc.settings.breakpoints,
      assetUrl,
      node: (id) => doc.nodes[id],
      assetSize: (id) => {
        const asset = doc.assets[id];
        return asset?.kind === "image" ? asset.storage : undefined;
      },
    };
    let changed = false;
    for (const section of sections) {
      const known = parts.get(section.id);
      if (known && sameNodes(known.nodes, section.nodes)) continue;
      changed = true;
      const only = {
        ...doc,
        nodes: { ...doc.nodes, [root.id]: { ...root, children: [section.id] } },
      };
      const rendered = renderPage(only, pageId, {
        mode: "export",
        assetUrl,
        runeIds: true,
        classes: new Map(),
      });
      const css: string[] = [];
      for (const node of section.nodes) {
        // Hidden elements are not rendered, and an instance may show one again.
        const { hidden: _hidden, ...shown } = node;
        css.push(compileNodeCss(shown as RuneNode, ctx));
        await step();
      }
      parts.set(section.id, {
        nodes: section.nodes,
        css: fixedViewportUnits(css.join("\n")),
        html: toHtml(rendered.children),
      });
      await step();
    }

    const order = sections.map((s) => s.id);
    for (const sheet of sheets) {
      const { body } = sheet.doc;
      for (const [id, entry] of sheet.shown) {
        if (order.includes(id)) continue;
        entry.element?.remove();
        sheet.doc.getElementById(`css-${id}`)?.remove();
        sheet.shown.delete(id);
        changed = true;
      }
      let before: ChildNode | null = body.firstChild;
      for (const id of order) {
        const part = parts.get(id) as Part;
        let entry = sheet.shown.get(id);
        if (entry?.part !== part) {
          let style = sheet.doc.getElementById(`css-${id}`);
          if (!style) {
            style = sheet.doc.createElement("style");
            style.id = `css-${id}`;
            sheet.doc.head.append(style);
          }
          if (style.textContent !== part.css) style.textContent = part.css;
          const holder = sheet.doc.createElement("template");
          // Every value is escaped by the compiler's serialiser.
          holder.innerHTML = part.html;
          const element = holder.content.firstElementChild;
          for (const image of element?.querySelectorAll("img") ?? []) {
            image.removeAttribute("loading");
          }
          if (before && before === entry?.element) before = before.nextSibling;
          entry?.element?.remove();
          if (element) body.insertBefore(element, before);
          entry = { part, element };
          sheet.shown.set(id, entry);
          await Promise.all(
            [...(element?.querySelectorAll("img") ?? [])].map((i) =>
              i.decode().catch(() => undefined),
            ),
          );
          // Lay this part out now, so the cost is spread instead of paid all at once at the end.
          void body.offsetHeight;
          await step();
        } else if (entry.element) {
          if (entry.element !== before) {
            body.insertBefore(entry.element, before);
            changed = true;
          } else before = before.nextSibling;
        }
      }
    }
    for (const id of parts.keys()) if (!order.includes(id)) parts.delete(id);
    if (!changed && last) return last;

    const out: LayoutInput[] = [];
    for (const sheet of sheets) {
      await sheet.doc.fonts.ready;
      await step();
      const width = page.artboard?.width ?? widthOf(doc, sheet.viewport);
      const boxes: Record<string, Box> = {};
      for (const { element } of sheet.shown.values()) {
        if (!element) continue;
        // `measureBoxes` looks below a node, so give it the section's own wrapper.
        Object.assign(boxes, measureBoxes(within(element)));
        await step();
      }
      const overflow = Object.entries(boxes)
        .filter(([, b]) => b.width > 0 && (b.x + b.width > width + 1 || b.x < -1))
        .map(([id]) => id);
      out.push({ viewport: sheet.viewport, boxes, overflow });
    }
    signal.throwIfAborted();
    last = out;
    return out;
  }

  return { measure, dispose: reset };
}

/** An element and everything below it, as something `querySelectorAll` can search. */
const within = (element: Element) =>
  ({
    querySelectorAll: (selector: string) => [
      ...(element.matches(selector) ? [element] : []),
      ...element.querySelectorAll(selector),
    ],
  }) as unknown as Document;

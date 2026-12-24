import { createId, type Operation, type RuneDocument } from "@rune/document";
import { artboardSection, backgroundToken } from "../../features/projects/artboards.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { workspaceOf } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { run } from "../commands.ts";

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** A slug not used by any page, based on `wanted`. */
export function freeSlug(doc: RuneDocument, wanted: string): string {
  const base = slugify(wanted) || "page";
  const used = new Set(Object.values(doc.pages).map((p) => p.slug));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function freeName(doc: RuneDocument, base: string): string {
  const used = new Set(Object.values(doc.pages).map((p) => p.name));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** What a page of this project is called: "Slide", "Screen", "Label". */
export const pageNoun = (doc: RuneDocument) => setupOf(workspaceOf(doc).id).page;

/** The size of the page on screen, for one more of the same. */
export const pageLikeThis = (store: EditorStore) => {
  const { doc, activePageId } = store.getState();
  const board = doc.pages[activePageId]?.artboard;
  return board && { width: board.width, height: board.height };
};

export function addPage(store: EditorStore, size?: { width: number; height: number }): void {
  const { doc, setActivePage } = store.getState();
  const pageId = createId("p");
  const rootId = createId("n");
  const { one } = pageNoun(doc);
  // Responsive pages are pages everywhere, and a website may hold an artboard.
  const name = freeName(doc, !size ? "Page" : one === "Page" ? "Artboard" : one);
  const ops: Operation[] = [
    {
      type: "page.add",
      params: {
        pageId,
        rootId,
        name,
        slug: freeSlug(doc, name),
        ...(size && { artboard: size }),
      },
    },
  ];
  if (size) ops.push(artboardSection(rootId, size, backgroundToken(doc)));
  if (run(store, ops, `Add ${one.toLowerCase()}`)) setActivePage(pageId);
}

export function duplicatePage(store: EditorStore, pageId: string): void {
  const { doc, setActivePage } = store.getState();
  const page = doc.pages[pageId];
  if (!page) return;
  const newPageId = createId("p");
  const name = freeName(doc, `${page.name} copy`.slice(0, 116));
  if (
    run(
      store,
      [
        {
          type: "page.duplicate",
          params: { pageId, newPageId, name, slug: freeSlug(doc, name) },
        },
      ],
      "Duplicate page",
    )
  ) {
    setActivePage(newPageId);
  }
}

export const deletePage = (store: EditorStore, pageId: string) =>
  run(store, [{ type: "page.delete", params: { pageId } }], "Delete page");

/** Moves a page to `index` in the page order. */
export function movePage(store: EditorStore, pageId: string, index: number): void {
  const order = store.getState().doc.pageOrder.filter((id) => id !== pageId);
  const at = Math.min(order.length, Math.max(0, index));
  order.splice(at, 0, pageId);
  if (order.join() === store.getState().doc.pageOrder.join()) return;
  run(store, [{ type: "page.reorder", params: { pageOrder: order } }], "Reorder pages");
}

/** Resizes an artboard page and the section that fills it. */
export function resizeArtboard(
  store: EditorStore,
  pageId: string,
  size: { width: number; height: number },
): Operation[] {
  const { doc } = store.getState();
  const page = doc.pages[pageId];
  if (!page) return [];
  const section = doc.nodes[page.rootId]?.children[0];
  return [
    { type: "page.update", params: { pageId, artboard: size } },
    ...(section
      ? [{ type: "node.updateStyle", params: { nodeId: section, target: "base", set: size } }]
      : []),
  ];
}

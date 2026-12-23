/**
 * Frame (page) edits. Each is one undo step. The first edit that places a frame stores every
 * frame's current position, so moving one never makes the automatically laid out ones jump.
 */
import { createId, type Operation, type RuneDocument } from "@rune/document";
import { artboardSection, backgroundToken, validSize } from "../../features/projects/artboards.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { run } from "../commands.ts";
import type { Point, Rect } from "../geometry/rect.ts";
import { freeName, freeSlug } from "../pages/page-commands.ts";
import { freeSpot, type Size, tidyPositions } from "./layout.ts";

export type Frames = ReadonlyMap<string, Rect>;

const round = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });

const place = (pageId: string, at: Point): Operation => ({
  type: "page.update",
  params: { pageId, position: round(at) },
});

/** Stores positions for every frame, with `moved` overriding where they are now. */
function placeAll(
  doc: RuneDocument,
  frames: Frames,
  moved: ReadonlyMap<string, Point> = new Map(),
): Operation[] {
  return doc.pageOrder.flatMap((id) => {
    const at = moved.get(id) ?? frames.get(id);
    const stored = doc.pages[id]?.position;
    if (!at) return [];
    const next = round(at);
    return stored && stored.x === next.x && stored.y === next.y ? [] : [place(id, next)];
  });
}

export function moveFrames(
  store: EditorStore,
  frames: Frames,
  moved: ReadonlyMap<string, Point>,
  coalesce?: string,
): void {
  run(store, placeAll(store.getState().doc, frames, moved), "Move frame", coalesce);
}

export function tidyFrames(store: EditorStore, frames: Frames): void {
  const { doc } = store.getState();
  const positions = tidyPositions(doc.pageOrder, (id) => frames.get(id) ?? { w: 1440, h: 900 });
  run(store, placeAll(doc, frames, positions), "Tidy up frames");
}

/** A new artboard at `at`, or beside the active frame. Returns its page id. */
export function addFrame(
  store: EditorStore,
  frames: Frames,
  size: Size,
  at?: Point,
  name = "Frame",
): string | null {
  const { doc, activePageId } = store.getState();
  const width = Math.round(size.w);
  const height = Math.round(size.h);
  if (!validSize(width) || !validSize(height)) return null;
  const pageId = createId("p");
  const rootId = createId("n");
  const from = frames.get(activePageId) ?? { x: 0, y: 0, w: 0, h: 0 };
  const position = at ? round(at) : freeSpot(frames.values(), from, size);
  const title = freeName(doc, name);
  const ok = run(
    store,
    [
      ...placeAll(doc, frames),
      {
        type: "page.add",
        params: {
          pageId,
          rootId,
          name: title,
          slug: freeSlug(doc, title),
          artboard: { width, height },
          position,
        },
      },
      artboardSection(rootId, { width, height }, backgroundToken(doc)),
    ],
    "Add frame",
  );
  if (ok) store.getState().selectFrames([pageId]);
  return ok ? pageId : null;
}

export function duplicateFrames(store: EditorStore, frames: Frames, ids: readonly string[]): void {
  const { doc } = store.getState();
  const ops = placeAll(doc, frames);
  const taken = [...frames.values()];
  const added: string[] = [];
  let names = doc;
  for (const pageId of ids) {
    const page = names.pages[pageId];
    const rect = frames.get(pageId);
    if (!page || !rect) continue;
    const newPageId = createId("p");
    const name = freeName(names, `${page.name} copy`.slice(0, 116));
    const slug = freeSlug(names, name);
    const at = freeSpot(taken, rect, rect);
    taken.push({ ...rect, ...at });
    // Later copies must not pick the same name.
    names = { ...names, pages: { ...names.pages, [newPageId]: { ...page, name, slug } } };
    names.pageOrder = [...names.pageOrder, newPageId];
    ops.push(
      { type: "page.duplicate", params: { pageId, newPageId, name, slug } },
      place(newPageId, at),
    );
    added.push(newPageId);
  }
  if (added.length > 0 && run(store, ops, "Duplicate frame")) store.getState().selectFrames(added);
}

export function deleteFrames(store: EditorStore, frames: Frames, ids: readonly string[]): void {
  const { doc } = store.getState();
  // A project always keeps one page.
  const doomed = ids.filter((id) => doc.pages[id]).slice(0, doc.pageOrder.length - 1);
  if (doomed.length === 0) return;
  const keep = new Map([...frames].filter(([id]) => !doomed.includes(id)));
  const ops = placeAll({ ...doc, pageOrder: [...keep.keys()] }, keep);
  ops.push(...doomed.map((pageId) => ({ type: "page.delete", params: { pageId } })));
  if (run(store, ops, "Delete frame")) store.getState().selectFrames([]);
}

export function renameFrame(store: EditorStore, pageId: string, name: string): void {
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed || store.getState().doc.pages[pageId]?.name === trimmed) return;
  run(store, [{ type: "page.update", params: { pageId, name: trimmed } }], "Rename frame");
}

/** Resizes an artboard, and the full-bleed section inside it. */
export function resizeFrame(
  store: EditorStore,
  pageId: string,
  size: Size,
  coalesce?: string,
): boolean {
  const { doc } = store.getState();
  const page = doc.pages[pageId];
  const width = Math.round(size.w);
  const height = Math.round(size.h);
  if (!page?.artboard || !validSize(width) || !validSize(height)) return false;
  const ops: Operation[] = [
    { type: "page.update", params: { pageId, artboard: { width, height } } },
  ];
  for (const id of doc.nodes[page.rootId]?.children ?? []) {
    const base = doc.nodes[id]?.style.base;
    if (base?.width !== page.artboard.width || base?.height !== page.artboard.height) continue;
    ops.push({
      type: "node.updateStyle",
      params: { nodeId: id, target: "base", set: { width, height } },
    });
  }
  return run(store, ops, "Resize frame", coalesce);
}

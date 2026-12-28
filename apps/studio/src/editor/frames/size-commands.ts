/** One design in many sizes. Each command is one undo step. */
import {
  createId,
  type Operation,
  type RuneDocument,
  type RuneNode,
  sizeExceptions,
  textOf,
} from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { run } from "../commands.ts";
import type { Rect } from "../geometry/rect.ts";
import { freeName, freeSlug } from "../pages/page-commands.ts";
import { freeSpot } from "./layout.ts";

/** Makes further sizes of a page. Returns their page ids. */
export function addSizes(
  store: EditorStore,
  frames: ReadonlyMap<string, Rect>,
  pageId: string,
  sizes: readonly { label: string; width: number; height: number }[],
): string[] {
  const { doc } = store.getState();
  const from = frames.get(pageId) ?? { x: 0, y: 0, w: 0, h: 0 };
  const taken = [...frames.values()];
  const ops: Operation[] = [];
  const made: string[] = [];
  let names = doc;
  for (const size of sizes) {
    const newPageId = createId("p");
    const name = freeName(names, size.label.slice(0, 116));
    const slug = freeSlug(names, name);
    const spot = freeSpot(taken, from, { w: size.width, h: size.height });
    taken.push({ ...spot, w: size.width, h: size.height });
    // Later sizes must not pick the same name.
    names = {
      ...names,
      pages: { ...names.pages, [newPageId]: { id: newPageId, name, slug, rootId: "" } },
    };
    ops.push({
      type: "sizes.add",
      params: {
        pageId,
        newPageId,
        name,
        slug,
        artboard: { width: size.width, height: size.height },
        position: spot,
      },
    });
    made.push(newPageId);
  }
  return ops.length > 0 && run(store, ops, ops.length > 1 ? "Add sizes" : "Add size") ? made : [];
}

export const resetSize = (
  store: EditorStore,
  pageId: string,
  what: { nodeId?: string; key?: string; removed?: string } = {},
) => run(store, [{ type: "sizes.reset", params: { pageId, ...what } }], "Reset to master");

export const detachSize = (store: EditorStore, pageId: string) =>
  run(store, [{ type: "sizes.detach", params: { pageId } }], "Stop following");

const WORDS: Record<string, string> = {
  "style.base.place": "Position and size",
  "style.base.fontSize": "Type size",
  "style.base.color": "Colour",
  "style.base.backgroundColor": "Fill",
  "props.text": "Text",
  "props.label": "Text",
  "props.runs": "Formatting",
  "props.assetId": "Picture",
  "props.crop": "Crop",
  hidden: "Visibility",
  name: "Name",
  order: "Order",
  place: "Placed in",
  motion: "Motion",
  rules: "Rules",
};

/** A value of an element in plain words, such as "Text" or "Mobile font weight". */
export function exceptionLabel(key: string): string {
  if (WORDS[key]) return WORDS[key];
  const [group, a, b] = key.split(".");
  const name = (group === "style" ? b : group === "props" ? a : group)!;
  const words = name.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
  const all = group === "style" && a !== "base" ? `${a} ${words}` : words;
  return all[0]!.toUpperCase() + all.slice(1);
}

const nodeName = (node: RuneNode | undefined) =>
  node ? node.name || (textOf(node) ?? "").slice(0, 24) || node.type : "Element";

export interface ExceptionRow {
  id: string;
  element: string;
  what: string;
  reset: { nodeId?: string; key?: string; removed?: string };
}

/** The exceptions of a size, of one of its elements when `nodeId` is given. */
export function exceptionRows(doc: RuneDocument, pageId: string, nodeId?: string): ExceptionRow[] {
  return sizeExceptions(doc, pageId)
    .filter((e) => !nodeId || (e.nodeId === nodeId && e.key))
    .map((e) => ({
      id: `${e.nodeId} ${e.key}`,
      element: nodeName(doc.nodes[e.nodeId]),
      what: e.key ? exceptionLabel(e.key) : "Left out",
      reset: e.key ? { nodeId: e.nodeId, key: e.key } : { removed: e.nodeId },
    }));
}

/** The page an element is on. */
export function pageOfNode(doc: RuneDocument, nodeId: string): string | null {
  let node = doc.nodes[nodeId];
  while (node?.parentId) node = doc.nodes[node.parentId];
  return Object.values(doc.pages).find((p) => p.rootId === node?.id)?.id ?? null;
}

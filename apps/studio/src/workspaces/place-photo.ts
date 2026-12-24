/** Puts a chosen picture on the artboard. The first one of a project gives it its shape. */
import { createId, type ImageAsset, type Operation, type RuneDocument } from "@rune/document";
import { resizeArtboard } from "../editor/pages/page-commands.ts";
import type { EditorStore } from "../store/editor-store.ts";

const FULL = 2400;

/** The first empty picture of the artboard, in reading order. */
function emptyPicture(doc: RuneDocument, rootId: string): string | null {
  const queue = [rootId];
  for (let id = queue.shift(); id; id = queue.shift()) {
    const node = doc.nodes[id];
    if (node?.type === "image" && !node.props.assetId) return id;
    queue.push(...(node?.children ?? []));
  }
  return null;
}

/** One undo step. Returns why it was refused, or null. */
export function placePhoto(store: EditorStore, asset: ImageAsset): string | null {
  const { doc, activePageId, dispatch, select } = store.getState();
  const page = doc.pages[activePageId];
  const section = page && doc.nodes[page.rootId]?.children[0];
  if (!page || !section) return "Open an artboard first.";
  const ops: Operation[] = doc.assets[asset.id] ? [] : [{ type: "asset.add", params: { asset } }];
  const waiting = emptyPicture(doc, page.rootId);
  let nodeId = waiting;
  if (waiting) {
    ops.push({
      type: "node.updateProps",
      params: { nodeId: waiting, props: { assetId: asset.id } },
    });
  } else {
    nodeId = createId("n");
    const { width, height } = asset.storage;
    let board = page.artboard ?? { width: 1440, height: 900 };
    if (page.artboard && !doc.nodes[section]?.children.length) {
      const k = Math.min(1, FULL / Math.max(width, height));
      board = {
        width: Math.max(1, Math.round(width * k)),
        height: Math.max(1, Math.round(height * k)),
      };
      ops.push(...resizeArtboard(store, activePageId, board));
    }
    const k = Math.min(board.width / width, board.height / height);
    const w = Math.round(width * k);
    const h = Math.round(height * k);
    ops.push({
      type: "node.insert",
      params: {
        parentId: section,
        node: {
          id: nodeId,
          type: "image",
          name: asset.name,
          props: { assetId: asset.id },
          style: {
            base: {
              position: "absolute",
              left: Math.round((board.width - w) / 2),
              top: Math.round((board.height - h) / 2),
              width: w,
              height: h,
              objectFit: "cover",
            },
          },
        },
      },
    });
  }
  const result = dispatch(ops, { label: "Place photo" });
  if (!result.ok) return result.error.message;
  if (nodeId) select(nodeId);
  return null;
}

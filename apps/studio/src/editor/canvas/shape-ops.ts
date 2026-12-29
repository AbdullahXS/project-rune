/** Changing the artwork of one element, without touching copies that share it. */
import {
  createId,
  followersOf,
  type Operation,
  type RuneDocument,
  type VectorAsset,
} from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { run } from "../commands.ts";
import { type LiveShape, readShape, reshape } from "./live-shape.ts";

export function vectorOf(doc: RuneDocument, nodeId: string): VectorAsset | null {
  const node = doc.nodes[nodeId];
  if ((node?.type !== "vector" && node?.type !== "icon") || !node.props.assetId) return null;
  const asset = doc.assets[node.props.assetId];
  // The colours of a technical drawing belong to its layers.
  return asset?.kind === "vector" && !asset.drafting ? asset : null;
}

export const shapeOf = (doc: RuneDocument, nodeId: string): LiveShape | null => {
  const asset = vectorOf(doc, nodeId);
  return asset?.origin === "drawn" ? readShape(asset) : null;
};

/** Stores `asset` for this element: in place when it is the only user, else as its own copy. */
export function assetOps(doc: RuneDocument, nodeId: string, asset: VectorAsset): Operation[] {
  // The same element in other sizes changes along, so it does not count.
  const along = followersOf(doc, nodeId, "props.assetId");
  let users = 0;
  for (const node of Object.values(doc.nodes)) {
    if (!along.includes(node.id) && JSON.stringify(node.props).includes(asset.id)) users++;
  }
  if (users <= 1) return [{ type: "asset.replace", params: { asset } }];
  const id = createId("a");
  return [
    { type: "asset.add", params: { asset: { ...asset, id } } },
    { type: "node.updateProps", params: { nodeId, props: { assetId: id } } },
  ];
}

/** Changes corner, sides or points of every selected shape of that kind. */
export function editShapes(
  store: EditorStore,
  ids: readonly string[],
  change: (shape: LiveShape) => LiveShape,
  label: string,
  coalesceKey?: string,
): void {
  const { doc } = store.getState();
  const ops = ids.flatMap((id) => {
    const asset = vectorOf(doc, id);
    const shape = asset?.origin === "drawn" ? readShape(asset) : null;
    if (!asset || !shape) return [];
    return assetOps(doc, id, reshape(asset, change(shape)));
  });
  run(store, ops, label, coalesceKey);
}

/** Changes how the artwork of the elements is painted. */
export function paintShapes(
  store: EditorStore,
  ids: readonly string[],
  change: (node: VectorAsset["nodes"][string]) => VectorAsset["nodes"][string],
  label: string,
  coalesceKey?: string,
): void {
  const { doc } = store.getState();
  const ops = ids.flatMap((id) => {
    const asset = vectorOf(doc, id);
    if (!asset) return [];
    const nodes = Object.fromEntries(
      Object.entries(asset.nodes).map(([key, node]) => [
        key,
        node.type === "group" ? node : change(node),
      ]),
    );
    return assetOps(doc, id, { ...asset, nodes });
  });
  run(store, ops, label, coalesceKey);
}

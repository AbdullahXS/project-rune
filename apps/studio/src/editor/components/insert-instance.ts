import { createId, type Operation } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import { ancestors, viewArtboard, viewRootId } from "../selection.ts";
import { placeForNew, placeInSlot } from "../structure.ts";

/** Places an instance after (or inside) the selection. False when nothing on the page can hold it. */
export function insertInstance(store: EditorStore, componentId: string): boolean {
  const state = store.getState();
  const { doc, selection } = state;
  const component = doc.components?.[componentId];
  const root = component && doc.nodes[component.rootId];
  if (!component || !root) return false;
  const viewRoot = viewRootId(state);
  const id = createId("n");
  let parentId: string | undefined;
  let index: number | undefined;
  const slot = root.type === "section" ? null : placeInSlot(state);
  if (root.type === "section") {
    parentId = state.componentId ? undefined : viewRoot;
    const chain = selection ? [selection, ...ancestors(doc, selection)] : [];
    const current = chain.find((n) => doc.nodes[n]?.parentId === viewRoot);
    if (current) index = doc.nodes[viewRoot]!.children.indexOf(current) + 1;
  } else if (slot) {
    ({ parentId, index } = slot);
  } else {
    const near = placeForNew(state, ["frame"]);
    parentId = near?.parentId;
    if (!viewArtboard(state)) index = near?.index;
  }
  if (!parentId) return false;
  const style: Record<string, unknown> = {};
  if (viewArtboard(state) && root.type !== "section" && !slot) {
    const bridge = getBridge(store);
    const centre = bridge?.viewCentre() ?? { x: 0, y: 0 };
    const origin = bridge?.rect(parentId) ?? { x: 0, y: 0 };
    style.position = "absolute";
    style.left = Math.round(centre.x - origin.x - 60);
    style.top = Math.round(centre.y - origin.y - 20);
  }
  const op: Operation = {
    type: "node.insert",
    params: {
      parentId,
      ...(index !== undefined && { index }),
      node: {
        id,
        type: "instance",
        ...(slot && { fills: slot.fills }),
        props: { componentId },
        style: { base: style },
      },
    },
  };
  if (!run(store, [op], "Insert component")) return false;
  store.getState().select(id);
  return true;
}

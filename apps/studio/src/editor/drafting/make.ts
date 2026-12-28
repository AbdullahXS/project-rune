/** Puts a technical drawing into the project: an empty one, or one read from a DXF file. */
import { createId, type Drafting, type VectorAsset } from "@rune/document";
import { artOf, Book, blankDrafting } from "@rune/drafting";
import type { EditorStore } from "../../store/editor-store.ts";
import { centrePlacement, insertNode } from "../insert.ts";

export function draftingAsset(name: string, drafting: Drafting): VectorAsset {
  const art = artOf(new Book(drafting), null, {});
  return {
    id: createId("a"),
    kind: "vector",
    name: name.slice(0, 120) || "Drawing",
    viewBox: art.viewBox,
    nodes: Object.fromEntries(art.set.map((n) => [n.id, n])),
    rootIds: art.rootIds,
    origin: "generated",
    drafting,
  };
}

/** Places it at its true size on paper, as far as the page can hold it, and opens it. */
export function placeDrafting(
  store: EditorStore,
  name: string,
  drafting = blankDrafting(),
): boolean {
  const asset = draftingAsset(name, drafting);
  const [, , w, h] = asset.viewBox;
  const k = Math.min(1, 9000 / Math.max(w, h));
  const at = centrePlacement(store, "rectangle");
  const id = insertNode(
    store,
    "rectangle",
    { ...at, size: { w: w * k, h: h * k } },
    { vector: asset },
  );
  if (!id) return false;
  store.getState().editVector(asset.id);
  return true;
}

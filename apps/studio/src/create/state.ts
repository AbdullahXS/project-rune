/** What Create or Find should show when it opens. Small, so the editor can import it directly. */
import type { EditorStore } from "../store/editor-store.ts";

let editing: string | null = null;

/** Opens Create, on an asset that was made here when one is given. */
export function openCreate(store: EditorStore, assetId: string | null = null) {
  editing = assetId;
  store.getState().openPanel("create");
}

/** The asset asked for. Kept until the panel is up, because React may start to draw it twice. */
export const editedAsset = () => editing;

/** The panel has it, so the next one starts anew. */
export function clearEdited() {
  editing = null;
}

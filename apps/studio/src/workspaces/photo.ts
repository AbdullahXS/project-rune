/** Opens the photo editor on a picture, or asks for one first. */
import type { EditorStore } from "../store/editor-store.ts";
import { workspaceView } from "./view-state.ts";

export function openPhoto(store: EditorStore, assetId: string | null = null): void {
  if (assetId) store.getState().editPhoto(assetId);
  else workspaceView.setState({ dialog: "photo" });
}

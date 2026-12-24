/** Moving a project to another workspace: one undo step, and nothing is deleted. */
import type { Operation } from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";
import { openPhoto } from "./photo.ts";
import { workspaceInfo, workspaceOf } from "./registry.ts";

/** Returns why it was refused, or null. */
export async function switchWorkspace(store: EditorStore, id: string): Promise<string | null> {
  const info = workspaceInfo(id);
  if (!info || workspaceOf(store.getState().doc).id === id) return null;
  const film = info.opens === "composition" || info.opens === "scene";
  let opened: string | null = null;
  const ops: Operation[] = [
    { type: "meta.update", params: { workspace: info.id, kind: info.kind } },
  ];
  if (film) {
    opened = Object.keys(store.getState().doc.compositions ?? {})[0] ?? null;
    if (!opened) {
      const { firstFilm } = await import("../features/projects/films.ts");
      const made = firstFilm(store.getState().doc, info.id);
      ops.push(...made.ops);
      opened = made.composition.id;
    }
  }
  const result = store.getState().dispatch(ops, { label: `Switch to ${info.label}` });
  if (!result.ok) return result.error.message;
  const state = store.getState();
  if (state.compositionId !== opened) state.openComposition(opened);
  if (state.vectorAssetId) state.editVector(null);
  state.setCanvasView(info.kind === "website" ? "page" : "all");
  const pictures = Object.values(state.doc.assets).some((a) => a.kind === "image");
  if (info.opens === "photo" && !pictures) openPhoto(store);
  return null;
}

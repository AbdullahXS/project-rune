/** Where a project opens, by its workspace. */
import type { RuneDocument } from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";
import { takeFresh } from "./fresh.ts";
import { openPhoto } from "./photo.ts";
import { workspaceOf } from "./registry.ts";
import { resetWorkspaceView } from "./view-state.ts";

/** The drawing on the first artboard that has one; of several, the first that was placed. */
export function mainDrawing(doc: RuneDocument): string | null {
  for (const pageId of doc.pageOrder) {
    const root = doc.pages[pageId]?.rootId;
    const queue = root ? [root] : [];
    for (let id = queue.shift(); id; id = queue.shift()) {
      const node = doc.nodes[id];
      if (node?.type === "vector" && node.props.assetId) return node.props.assetId;
      queue.push(...(node?.children ?? []));
    }
  }
  return null;
}

const hasPicture = (doc: RuneDocument) => Object.values(doc.assets).some((a) => a.kind === "image");

export function openInWorkspace(store: EditorStore): void {
  const { doc } = store.getState();
  // Taken in any case: a second look at the same new project must not start all over.
  const fresh = takeFresh(doc.id);
  resetWorkspaceView();
  const { opens } = workspaceOf(doc);
  if (opens === "composition" || opens === "scene") {
    const [first] = Object.keys(doc.compositions ?? {});
    if (first) store.getState().openComposition(first);
  } else if (opens === "vector" && fresh) {
    store.getState().editVector(mainDrawing(doc));
  } else if (opens === "photo" && !hasPicture(doc)) {
    openPhoto(store);
  }
}

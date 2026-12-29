/** Keeps the designs on mock-ups as the pages are now, for as long as the film is open. */
import type { ImageAsset, RuneDocument } from "@rune/document";
import { reportError } from "../../engine/errors.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { faceAsset, faceOf, stateOf } from "./face.ts";

const CALM = 500;

/** Pictures of pages that this film shows, and that no longer look like their page. */
export function outdated(doc: RuneDocument, compositionId: string): ImageAsset[] {
  const film = doc.compositions?.[compositionId];
  if (!film) return [];
  const shown = new Set<string>();
  for (const layer of Object.values(film.layers)) {
    if (layer.type === "image") shown.add(layer.props.assetId);
    if (layer.type !== "scene") continue;
    const scene = doc.scenes?.[layer.props.sceneId];
    for (const material of Object.values(scene?.materials ?? {}))
      for (const map of Object.values(material.maps ?? {}))
        if (map?.source.kind === "asset") shown.add(map.source.assetId);
  }
  return [...shown].flatMap((id) => {
    const asset = doc.assets[id];
    const face = asset?.kind === "image" ? faceOf(asset) : null;
    if (!face || !doc.pages[face.pageId]) return [];
    return stateOf(doc, face.pageId) === face.state ? [] : [asset as ImageAsset];
  });
}

export function followPages(store: EditorStore, compositionId: string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let live = true;
  let busy = false;
  // Undoing a refresh is respected: the same state of a page is taken over only once.
  const done = new Set<string>();
  const look = async () => {
    if (busy || !live) return;
    busy = true;
    try {
      for (const asset of outdated(store.getState().doc, compositionId)) {
        const face = faceOf(asset);
        const { doc } = store.getState();
        if (!face) continue;
        const key = `${asset.id} ${stateOf(doc, face.pageId)}`;
        if (done.has(key)) continue;
        done.add(key);
        const { state: _, ...origin } = face;
        const made = await faceAsset(doc, origin);
        if (!live) return;
        store
          .getState()
          .dispatch([{ type: "asset.replace", params: { asset: { ...made, id: asset.id } } }], {
            label: "Update design on mock-up",
          });
      }
    } catch (error) {
      reportError(error, "mock-up");
    } finally {
      busy = false;
    }
  };
  let last = store.getState().doc;
  const stop = store.subscribe(({ doc }) => {
    if (doc === last) return;
    last = doc;
    clearTimeout(timer);
    timer = setTimeout(() => void look(), CALM);
  });
  void look();
  return () => {
    live = false;
    clearTimeout(timer);
    stop();
  };
}

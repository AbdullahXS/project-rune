import { type Asset, isMediaAsset, type RuneDocument } from "@rune/document";
import { FONT_ACCEPT, IMAGE_ACCEPT, importFile } from "../../features/assets/import.ts";
import { MEDIA_ACCEPT } from "../../features/assets/media-import.ts";
import { LIGHT_ACCEPT, MODEL_ACCEPT } from "../../features/assets/scene-import.ts";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";

/** Imports files into the project's asset list. Returns messages for the ones that failed. */
export async function addFiles(store: EditorStore, files: readonly File[]): Promise<string[]> {
  const errors: string[] = [];
  for (const file of files) {
    const result = await importFile(file);
    if (!result.ok) {
      errors.push(result.message);
      continue;
    }
    const r = store
      .getState()
      .dispatch([{ type: "asset.add", params: { asset: result.asset } }], { label: "Add asset" });
    if (!r.ok) errors.push(r.error.message);
  }
  return errors;
}

export const ACCEPT: Record<Asset["kind"], string[]> = {
  image: IMAGE_ACCEPT,
  vector: IMAGE_ACCEPT,
  font: FONT_ACCEPT,
  video: MEDIA_ACCEPT,
  audio: MEDIA_ACCEPT,
  model: MODEL_ACCEPT,
  mesh: MODEL_ACCEPT,
  environment: LIGHT_ACCEPT,
  look: [".cube"],
};

/** Picks a file of the same kind and swaps the asset's content; everything using it updates. */
export async function replaceAsset(store: EditorStore, asset: Asset): Promise<string | null> {
  const file = await getPlatform().files.open(ACCEPT[asset.kind]);
  if (!file) return null;
  const result = await importFile(file);
  if (!result.ok) return result.message;
  if (result.asset.kind !== asset.kind) return `${file.name} is not a ${asset.kind} file.`;
  const r = store
    .getState()
    .dispatch([{ type: "asset.replace", params: { asset: { ...result.asset, id: asset.id } } }], {
      label: "Replace asset",
    });
  return r.ok ? null : r.error.message;
}

/** Masks belong to the picture they cut out; nobody looks for one in a list. */
export const isMask = (id: string, assets: RuneDocument["assets"]): boolean =>
  Object.values(assets).some((a) => a.kind === "image" && a.edit?.adjust.mask?.asset === id);

/** Asset ids something in the document refers to. */
export function usedAssets(doc: RuneDocument): Set<string> {
  const { assets, ...rest } = doc;
  const text = JSON.stringify(rest);
  const used = new Set(Object.keys(assets).filter((id) => text.includes(`"${id}"`)));
  // An adjusted picture needs the file it was made from.
  for (const id of [...used]) {
    const asset = assets[id];
    if (asset?.kind !== "image" || !asset.edit) continue;
    used.add(asset.edit.source);
    if (asset.edit.adjust.mask) used.add(asset.edit.adjust.mask.asset);
  }
  return used;
}

export function removeUnused(store: EditorStore): number {
  const { doc, dispatch } = store.getState();
  const used = usedAssets(doc);
  // Files of compositions are not listed here, so this does not remove them either.
  const ops = Object.keys(doc.assets)
    .filter((id) => !used.has(id) && !isMediaAsset(doc.assets[id]))
    .map((assetId) => ({ type: "asset.remove", params: { assetId } }));
  if (ops.length > 0) dispatch(ops, { label: "Remove unused assets" });
  return ops.length;
}

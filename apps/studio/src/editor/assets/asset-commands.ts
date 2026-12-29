import type { Asset, RuneDocument } from "@rune/document";
import { KIND_NAMES } from "../../assets/kinds.ts";
import { thumbFromFile } from "../../assets/thumbs.ts";
import { removeOps, usedAssets } from "../../assets/used.ts";
import { reportError } from "../../engine/errors.ts";
import { FONT_ACCEPT, IMAGE_ACCEPT, importFile } from "../../features/assets/import.ts";
import { MEDIA_ACCEPT } from "../../features/assets/media-import.ts";
import { LIGHT_ACCEPT, MODEL_ACCEPT } from "../../features/assets/scene-import.ts";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { run } from "../commands.ts";

/** A file of any kind the app can open, as an asset. Adds nothing to a project. */
export async function readFile(
  file: File,
): Promise<{ ok: true; asset: Asset; note?: string } | { ok: false; message: string }> {
  try {
    if (/\.svg$/i.test(file.name) || file.type === "image/svg+xml") {
      if (file.size > 1024 * 1024) {
        return { ok: false, message: `${file.name}: is larger than 1 MB.` };
      }
      const { importSvg } = await import("../vector/import-svg.ts");
      const result = importSvg(await file.text(), {
        name: file.name.replace(/\.svg$/i, "").slice(0, 120) || "Drawing",
      });
      if (!result.ok) return { ok: false, message: `${file.name}: ${result.reason}` };
      const left = result.warnings.length;
      return {
        ok: true,
        asset: result.asset,
        ...(left > 0 && { note: `${file.name}: parts of it could not be taken over.` }),
      };
    }
    if (/\.cube$/i.test(file.name)) {
      const { readLook } = await import("../../assets/look-file.ts");
      return await readLook(file);
    }
    return await importFile(file);
  } catch (error) {
    return { ok: false, message: `${file.name}: ${reportError(error, "import file").message}` };
  }
}

export { usedAssets };

/** Imports files into the project's asset list. Returns messages for the ones that failed. */
export async function addFiles(store: EditorStore, files: readonly File[]): Promise<string[]> {
  const errors: string[] = [];
  for (const file of files) {
    const result = await readFile(file);
    if (!result.ok) {
      errors.push(result.message);
      continue;
    }
    const asset = { ...result.asset, addedAt: new Date().toISOString() };
    const r = store
      .getState()
      .dispatch([{ type: "asset.add", params: { asset } }], { label: "Add asset" });
    if (!r.ok) errors.push(r.error.message);
    else thumbFromFile(asset, file);
    if (result.note) errors.push(result.note);
  }
  return errors;
}

export const ACCEPT: Record<Asset["kind"], string[]> = {
  image: IMAGE_ACCEPT,
  vector: [".svg", "image/svg+xml"],
  font: FONT_ACCEPT,
  video: MEDIA_ACCEPT,
  audio: MEDIA_ACCEPT,
  model: MODEL_ACCEPT,
  mesh: MODEL_ACCEPT,
  environment: LIGHT_ACCEPT,
  look: [".cube"],
};
export const ANY_FILE = [...new Set(Object.values(ACCEPT).flat())];

/** Picks a file of the same kind and swaps the asset's content; everything using it updates. */
export async function replaceAsset(store: EditorStore, asset: Asset): Promise<string | null> {
  const file = await getPlatform().files.open(ACCEPT[asset.kind]);
  if (!file) return null;
  const result = await readFile(file);
  if (!result.ok) return result.message;
  if (result.asset.kind !== asset.kind) return `${file.name} is not a ${KIND_NAMES[asset.kind]}.`;
  // What people wrote about it stays; its licence was that of the other file.
  const { tags, addedAt } = asset;
  const next = {
    ...result.asset,
    id: asset.id,
    ...(tags && { tags }),
    ...(addedAt && { addedAt }),
  };
  const r = store
    .getState()
    .dispatch([{ type: "asset.replace", params: { asset: next } }], { label: "Replace asset" });
  return r.ok ? null : r.error.message;
}

/** Masks belong to the picture they cut out; nobody looks for one in a list. */
export const isMask = (id: string, assets: RuneDocument["assets"]): boolean =>
  Object.values(assets).some((a) => a.kind === "image" && a.edit?.adjust.mask?.asset === id);

/** Adjusted copies and masks go with the picture they belong to. Returns what was removed. */
export function removeAssets(store: EditorStore, ids: Iterable<string>): string[] {
  const { doc } = store.getState();
  const used = usedAssets(doc);
  const ops = removeOps(
    doc,
    withParts(doc, ids).filter((id) => !used.has(id)),
  );
  if (!run(store, ops, ops.length === 1 ? "Delete asset" : "Delete assets")) return [];
  return ops.map((op) => (op.params as { assetId: string }).assetId);
}

/** With what belongs to each: the copies made from a picture and the masks of those. */
export function withParts(doc: Pick<RuneDocument, "assets">, ids: Iterable<string>): string[] {
  const all = new Set(ids);
  // A copy may have been adjusted again; each round finds one more step.
  for (let before = -1; before !== all.size; ) {
    before = all.size;
    for (const a of Object.values(doc.assets)) {
      if (a.kind !== "image" || !a.edit || !(all.has(a.edit.source) || all.has(a.id))) continue;
      all.add(a.id);
      if (a.edit.adjust.mask) all.add(a.edit.adjust.mask.asset);
    }
  }
  return [...all].filter((id) => doc.assets[id]);
}

/** Bringing the edited picture back into the design, and finding what it was made from. */
import type { ImageAsset, Operation, PictureAdjust, RuneDocument } from "@rune/document";
import { develop, keep, maskOf, sourceOf } from "../editor/picture/develop.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import type { Finished } from "./protocol.ts";

/** The picture itself, below any corrections made in the inspector. */
export function editedAsset(doc: RuneDocument, assetId: string): ImageAsset | null {
  const asset = doc.assets[assetId];
  return asset?.kind === "image" ? sourceOf(doc.assets, asset).source : null;
}

export async function filesOf(asset: ImageAsset): Promise<{ original: Blob; layers: Blob | null }> {
  const { blobs } = getPlatform();
  const from = asset.layers?.original ?? asset.storage;
  const original = await blobs.getFile(from.sha256);
  const layers = asset.layers && (await blobs.getFile(asset.layers.sha256));
  if (original) {
    return { original: new Blob([original], { type: from.mime }), layers: layers ?? null };
  }
  // Without the untouched file its layers cannot be put together again, but the result is there.
  const shown = asset.layers && (await blobs.getFile(asset.storage.sha256));
  if (!shown) throw new Error("The file of this picture is not on this device.");
  return { original: new Blob([shown], { type: asset.storage.mime }), layers: null };
}

const store = async (file: Blob, mime: string) => {
  const { sha256, size } = await getPlatform().blobs.putFile(file, mime);
  return { key: `local/${sha256}`, sha256, bytes: size };
};

/** One step in the project's history, whatever number of places show the picture. */
export async function bringBack(
  editor: EditorStore,
  assetId: string,
  made: Finished,
): Promise<string | null> {
  const before = editedAsset(editor.getState().doc, assetId);
  if (!before) return "This picture is no longer in the project.";
  const original = before.layers?.original ?? before.storage;
  let next: ImageAsset;
  if (made.untouched) {
    const { layers: _, wide: _wide, ...rest } = before;
    if (!before.layers) return null;
    next = { ...rest, storage: original, ...(made.wide && { wide: true as const }) };
  } else {
    const [file, layers] = await Promise.all([
      store(made.file, made.file.type),
      store(made.layers, "application/vnd.rune.layers"),
    ]);
    const { wide: _, ...rest } = before;
    next = {
      ...rest,
      ...(made.wide && { wide: true as const }),
      storage: {
        ...file,
        mime: made.file.type as ImageAsset["storage"]["mime"],
        width: made.width,
        height: made.height,
      },
      layers: { ...layers, mime: "application/vnd.rune.layers", original },
    };
  }

  // Corrected copies of it are made again from the new pixels.
  const copies = Object.values(editor.getState().doc.assets).filter(
    (a): a is ImageAsset & { edit: { source: string; adjust: PictureAdjust } } =>
      a.kind === "image" && a.edit?.source === before.id,
  );
  const redone: ImageAsset[] = [];
  const { assets } = editor.getState().doc;
  for (const copy of copies) {
    const { adjust } = copy.edit;
    const made = await develop(next.storage, adjust, { mask: maskOf(assets, adjust) });
    redone.push({ ...copy, storage: await keep(made) });
  }

  const { doc, dispatch } = editor.getState();
  if (doc.assets[before.id] !== before) return "This picture was changed elsewhere meanwhile.";
  const changed = new Set([before.id, ...copies.map((c) => c.id)]);
  const { width, height } = before.storage;
  const reshaped = Math.abs(width / height - next.storage.width / next.storage.height) > 0.005;
  const ops: Operation[] = [
    ...[next, ...redone].map((asset) => ({ type: "asset.replace", params: { asset } })),
    // A stretched picture of another shape would look squeezed.
    ...(reshaped
      ? Object.values(doc.nodes)
          .filter(
            (n) =>
              n.type === "image" &&
              n.props.assetId &&
              changed.has(n.props.assetId) &&
              n.style.base.height !== undefined &&
              n.style.base.objectFit === undefined,
          )
          .map((n) => ({
            type: "node.updateStyle",
            params: { nodeId: n.id, target: "base", set: { objectFit: "cover" } },
          }))
      : []),
  ] as Operation[];
  const result = dispatch(ops, { label: "Edit photo" });
  return result.ok ? null : result.error.message;
}

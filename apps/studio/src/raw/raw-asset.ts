/** RAW files as assets of a project: the camera's file stays as it is, beside what it was made into. */
import {
  createId,
  type ImageAsset,
  type Operation,
  type RawSource,
  type RuneDocument,
} from "@rune/document";
import { looksLikeRaw, MAX_RAW_BYTES, NEUTRAL, type Settings, tidy } from "@rune/raw";
import { develop, keep, maskOf } from "../editor/picture/develop.ts";
import { assetName, type ImportResult } from "../features/assets/import.ts";
import { getPlatform } from "../platform/index.ts";
import { StorageFullError } from "../platform/types.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { RawSession } from "./session.ts";

export type RawAsset = ImageAsset & { raw: RawSource };
export const isRawAsset = (asset: unknown): asset is RawAsset =>
  (asset as ImageAsset | undefined)?.kind === "image" && !!(asset as ImageAsset).raw;

/** Pictures made here keep the wide colours of the sensor; a page shows them as far as it can. */
export const ASSET_SPACE = "display-p3";

/** Develops for the project and stores the result. */
export async function makeStorage(
  session: RawSession,
  settings: Settings,
  size: RawSource["size"],
  options: { signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<ImageAsset["storage"]> {
  let made = await session.save(settings, { format: "jpeg", space: ASSET_SPACE, size, ...options });
  // Fifty megabytes is the most a picture of a project may have.
  if (made.blob.size > 50 * 1024 * 1024) {
    made = await session.save(settings, {
      format: "jpeg",
      space: ASSET_SPACE,
      size,
      quality: 0.8,
      ...options,
    });
  }
  return keep({ id: 0, ...made });
}

/** Reads a RAW file, develops it without any settings and stores both. The caller adds the asset. */
export async function importRaw(file: File): Promise<ImportResult<ImageAsset>> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
  if (file.size > MAX_RAW_BYTES) return fail("is larger than 300 MB.");
  if (!looksLikeRaw(new Uint8Array(await file.slice(0, 32).arrayBuffer()))) {
    return fail("is not a RAW file that Rune knows.");
  }
  let session: RawSession | null = null;
  try {
    const opened = await RawSession.open(file);
    session = opened.session;
    const storage = await makeStorage(session, NEUTRAL, "half");
    const { sha256 } = await getPlatform().blobs.putFile(file, "image/x-raw");
    return {
      ok: true,
      asset: {
        id: createId("a"),
        kind: "image",
        name: assetName(file.name),
        origin: "upload",
        storage,
        raw: {
          key: `local/${sha256}`,
          mime: "image/x-raw",
          bytes: file.size,
          sha256,
          camera: opened.facts.camera,
          settings: NEUTRAL,
          size: "half",
        },
      },
    };
  } catch (error) {
    if (error instanceof StorageFullError) return fail(error.message);
    return fail(error instanceof Error ? error.message : "This photo could not be developed.");
  } finally {
    session?.close();
  }
}

/** Opens the camera's file behind an asset. */
export async function openAsset(asset: RawAsset) {
  const file = await getPlatform().blobs.getFile(asset.raw.sha256);
  if (!file) throw new Error("The RAW file is not on this device.");
  return RawSession.open(file);
}

/**
 * Operations that put a new development in place of the old. Everything that shows the picture
 * follows, corrected copies of it as well.
 */
export async function developedOps(
  doc: RuneDocument,
  assetId: string,
  storage: ImageAsset["storage"],
  settings: Settings,
  size: RawSource["size"],
): Promise<Operation[]> {
  const asset = doc.assets[assetId];
  if (!isRawAsset(asset)) return [];
  const made: RawAsset = {
    ...asset,
    storage,
    raw: { ...asset.raw, settings: tidy(settings), size },
  };
  // Painted layers belong to the picture as it was: they stay, and this becomes a second picture.
  if ("layers" in asset && asset.layers) {
    const { layers: _, ...bare } = made as RawAsset & { layers?: unknown };
    const name = `${asset.name.slice(0, 108)} developed`;
    return [{ type: "asset.add", params: { asset: { ...bare, id: createId("a"), name } } }];
  }
  const ops: Operation[] = [{ type: "asset.replace", params: { asset: made } }];
  for (const other of Object.values(doc.assets)) {
    if (other.kind !== "image" || other.edit?.source !== assetId) continue;
    const { adjust } = other.edit;
    const again = await keep(await develop(storage, adjust, { mask: maskOf(doc.assets, adjust) }));
    ops.push({ type: "asset.replace", params: { asset: { ...other, storage: again } } });
  }
  return ops;
}

/** One undo step. Returns what went wrong, if anything. */
export async function putBack(
  store: EditorStore,
  changes: {
    assetId: string;
    storage: ImageAsset["storage"];
    settings: Settings;
    size: RawSource["size"];
  }[],
): Promise<string | null> {
  const ops: Operation[] = [];
  for (const c of changes) {
    const { doc } = store.getState();
    ops.push(...(await developedOps(doc, c.assetId, c.storage, c.settings, c.size)));
  }
  if (ops.length === 0) return "The photo is no longer in the project.";
  const r = store.getState().dispatch(ops, { label: "Develop photo" });
  return r.ok ? null : r.error.message;
}

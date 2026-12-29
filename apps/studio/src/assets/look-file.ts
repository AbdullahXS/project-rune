/** A `.cube` colour look from outside, checked and kept. */
import { createId, LOOK_MIME, type LookAsset, MAX_LOOK_BYTES } from "@rune/document";
import { loadEngine } from "../composition/engine.ts";
import { getPlatform } from "../platform/index.ts";
import { StorageFullError } from "../platform/types.ts";

export async function readLook(
  file: File,
): Promise<{ ok: true; asset: LookAsset } | { ok: false; message: string }> {
  const fail = (why: string) => ({ ok: false, message: `${file.name}: ${why}` }) as const;
  if (file.size > MAX_LOOK_BYTES) return fail("is larger than 16 MB.");
  const text = await file.text();
  const { LookError, readCube } = await loadEngine();
  try {
    readCube(text);
    const bytes = new TextEncoder().encode(text);
    const { sha256 } = await getPlatform().blobs.put(bytes, LOOK_MIME);
    const storage = {
      key: `local/${sha256}`,
      mime: LOOK_MIME,
      bytes: bytes.length,
      sha256,
    } as const;
    const name = file.name.replace(/\.cube$/i, "").slice(0, 120) || "Look";
    return {
      ok: true,
      asset: { id: createId("a"), kind: "look", name, storage, origin: "upload" },
    };
  } catch (error) {
    if (error instanceof LookError || error instanceof StorageFullError) return fail(error.message);
    throw error;
  }
}

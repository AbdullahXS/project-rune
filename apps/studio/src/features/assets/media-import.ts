/** Footage and sound: checked, measured and stored without ever being held whole in memory. */
import { createId, type MediaAsset, type RuneDocument } from "@rune/document";
import type { FileProgress } from "../../platform/hash.ts";
import { getPlatform } from "../../platform/index.ts";
import { StorageFullError } from "../../platform/types.ts";
import { assetName, type ImportResult } from "./import.ts";

export const MEDIA_ACCEPT = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "audio/*",
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
  ".mp3",
  ".wav",
  ".aac",
  ".m4a",
  ".ogg",
  ".opus",
  ".flac",
];
const MAX_MEDIA_BYTES = 64 * 1024 ** 3;

/**
 * Stores a video or sound file. The caller adds the asset. An abort through `signal` rejects and
 * leaves nothing behind.
 */
export async function importMedia(
  file: File,
  options: FileProgress = {},
): Promise<ImportResult<MediaAsset>> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
  if (file.size === 0) return fail("is empty.");
  if (file.size > MAX_MEDIA_BYTES) return fail("is larger than 64 GB.");
  // Loaded when first needed: the decoder library is no part of the editor's start.
  const { probeMedia, MediaError } = await import("@rune/render/media");
  try {
    const probe = await probeMedia(file);
    options.signal?.throwIfAborted();
    const { sha256, size } = await getPlatform().blobs.putFile(file, probe.mime, options);
    const base = { id: createId("a"), name: assetName(file.name), origin: "upload" as const };
    const stored = { key: `local/${sha256}`, sha256, bytes: size, duration: probe.duration };
    if (probe.kind === "audio") {
      return {
        ok: true,
        asset: { ...base, kind: "audio", storage: { ...stored, mime: probe.mime } },
      };
    }
    const { mime, width, height, fps, hasAudio } = probe;
    const storage = { ...stored, mime, width, height, fps, hasAudio };
    return { ok: true, asset: { ...base, kind: "video", storage } };
  } catch (error) {
    if (error instanceof MediaError) return fail(error.message);
    if (error instanceof StorageFullError) return fail(error.message);
    throw error;
  }
}

/** What a renderer, player or waveform reads footage and sound with. */
export const storedMedia =
  (document: () => RuneDocument) =>
  async (assetId: string): Promise<Blob | null> => {
    const asset = document().assets[assetId];
    if (asset?.kind !== "video" && asset?.kind !== "audio") return null;
    return (await getPlatform().blobs.getFile(asset.storage.sha256)) ?? null;
  };

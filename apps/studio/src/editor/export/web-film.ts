/** The films that pages play, as they may leave in a website. */
import type { RuneDocument, VideoAsset } from "@rune/document";
import { stripFilm } from "@rune/print";
import { getPlatform } from "../../platform/index.ts";

/** A website is put together in memory, and nobody waits for more than this. */
export const MAX_WEB_FILM = 200 * 1024 * 1024;

/** The file for a website, or null where the picture stays a still; `warnings` says why. */
export async function webFilm(
  doc: RuneDocument,
  { id, name, storage }: VideoAsset,
  warnings: string[],
): Promise<Uint8Array | null> {
  const played = Object.values(doc.nodes).some(
    (n) => n.type === "image" && n.props.film?.assetId === id,
  );
  if (!played) return null;
  const still = (why: string) => {
    warnings.push(`The film "${name}" ${why} The page shows its picture.`);
    return null;
  };
  if (storage.mime !== "video/mp4" && storage.mime !== "video/webm") {
    return still("is of a kind that browsers cannot play. Export it as MP4 first.");
  }
  if (storage.bytes > MAX_WEB_FILM) return still("is too large for a website (over 200 MB).");
  const file = await getPlatform().blobs.getFile(storage.sha256);
  if (!file) return still("is not stored on this device.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (storage.mime === "video/webm") return bytes;
  return stripFilm(bytes) ?? still("cannot be read.");
}

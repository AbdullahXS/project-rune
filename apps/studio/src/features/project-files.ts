import { createId, type RuneDocument } from "@rune/document";
import { getPlatform } from "../platform/index.ts";
import { documentBlobs, packRune, readRunePackage, runeFileName } from "./rune-file.ts";

/** Saves the project, with its images and fonts, as a .rune file. */
export async function exportProject(doc: RuneDocument): Promise<{ missing: number }> {
  const platform = getPlatform();
  const blobs = new Map<string, Uint8Array>();
  let missing = 0;
  for (const sha of documentBlobs(doc).keys()) {
    const blob = await platform.blobs.get(sha);
    if (blob) blobs.set(sha, blob.bytes);
    else missing++;
  }
  const file = new Blob([packRune(doc, blobs) as BlobPart], { type: "application/zip" });
  await platform.files.save(file, runeFileName(doc.meta.name));
  return { missing };
}

/** Imports a package as a new project (never overwrites). Returns its id or a readable error. */
export async function importProject(
  bytes: Uint8Array,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const result = await readRunePackage(bytes);
  if (!result.ok) return { ok: false, message: result.message };
  const platform = getPlatform();
  const release = platform.blobs.holdForEditor();
  try {
    const types = documentBlobs(result.doc);
    for (const [sha, data] of result.blobs) {
      await platform.blobs.put(data, types.get(sha) ?? "application/octet-stream");
    }
    const doc = { ...result.doc, id: createId("d") };
    await platform.projects.put(doc);
    return { ok: true, id: doc.id };
  } finally {
    release();
  }
}

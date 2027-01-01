import { createId, type RuneDocument } from "@rune/document";
import { saveExport } from "../exports/save.ts";
import { getPlatform } from "../platform/index.ts";
import { StorageFullError } from "../platform/types.ts";
import { documentBlobs, packRune, readRunePackage, runeFileName } from "./rune-file.ts";

/** The project with its files as one `.rune` Blob; `missing` counts files not on this device. */
export async function runeFileOf(doc: RuneDocument): Promise<{ file: Blob; missing: number }> {
  const platform = getPlatform();
  const files = new Map<string, Blob>();
  let missing = 0;
  for (const sha of documentBlobs(doc).keys()) {
    const file = await platform.blobs.getFile(sha);
    if (file) files.set(sha, file);
    else missing++;
  }
  return { file: await packRune(doc, files), missing };
}

/** Saves the project, with its images, fonts and media, as a .rune file. */
export async function exportProject(doc: RuneDocument): Promise<{ missing: number }> {
  const { file, missing } = await runeFileOf(doc);
  await saveExport(file, runeFileName(doc.meta.name), { doc });
  return { missing };
}

/** Imports a package as a new project (never overwrites). Returns its id or a readable error. */
export async function importProject(
  source: Blob | Uint8Array,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const result = await readRunePackage(source);
  if (!result.ok) return { ok: false, message: result.message };
  const platform = getPlatform();
  const release = platform.blobs.holdForEditor();
  try {
    const types = documentBlobs(result.doc);
    const type = (sha: string) => types.get(sha) ?? "application/octet-stream";
    for (const [sha, data] of result.blobs) await platform.blobs.put(data, type(sha));
    for (const [sha, file] of result.media) {
      // Verified while reading the package.
      await platform.blobs.putFile(file, type(sha), { sha256: sha });
    }
    const doc = { ...result.doc, id: createId("d") };
    await platform.projects.put(doc);
    return { ok: true, id: doc.id };
  } catch (error) {
    if (error instanceof StorageFullError) return { ok: false, message: error.message };
    throw error;
  } finally {
    release();
  }
}

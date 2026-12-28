/** Where the model files are. The studio provides one; content packs can provide another. */
import type { ModelFile } from "./models.ts";

export interface ModelShelf {
  /** The stored file, or null when it is not on this computer. */
  get(file: ModelFile): Promise<Blob | null>;
}

/** The files of a model, or null as soon as one is missing. */
export async function filesOf(
  shelf: ModelShelf,
  files: readonly ModelFile[],
): Promise<Blob[] | null> {
  const found: Blob[] = [];
  for (const file of files) {
    const blob = await shelf.get(file);
    if (!blob || blob.size !== file.bytes) return null;
    found.push(blob);
  }
  return found;
}

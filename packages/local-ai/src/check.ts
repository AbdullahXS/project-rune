/** Looks at a model file before anything reads it. Its hash decides; the rest is a second lock. */
import { LocalAiError } from "./errors.ts";
import type { ModelFile } from "./models.ts";

/** Larger than any model in the list; nothing is read into memory beyond it. */
export const LARGEST_MODEL = 512 * 1024 * 1024;

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

export async function readModel(blob: Blob, file: ModelFile): Promise<Uint8Array<ArrayBuffer>> {
  if (blob.size !== file.bytes || blob.size > LARGEST_MODEL) throw new LocalAiError("damaged");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== file.sha256) {
    throw new LocalAiError("damaged");
  }
  return bytes;
}

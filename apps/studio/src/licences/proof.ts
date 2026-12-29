/** An invoice, contract or screenshot that proves a licence, kept beside the asset. */

import { sniffImage } from "../features/assets/sniff.ts";
import { getPlatform } from "../platform/index.ts";
import { StorageFullError } from "../platform/types.ts";
import type { Proof } from "./credit-change.ts";

export const PROOF_ACCEPT = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt"];
const MAX = 50 * 1024 * 1024;

/** By what is in the file, not by its name. */
function typeOf(bytes: Uint8Array): Proof["mime"] | null {
  if (String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return "application/pdf";
  const image = sniffImage(bytes);
  if (image === "image/png" || image === "image/jpeg" || image === "image/webp") return image;
  if (image) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : "text/plain";
  } catch {
    return null;
  }
}

export async function readProof(
  file: File,
): Promise<{ ok: true; proof: Proof } | { ok: false; message: string }> {
  if (file.size > MAX) return { ok: false, message: `${file.name}: is larger than 50 MB.` };
  if (file.size === 0) return { ok: false, message: `${file.name}: is empty.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = typeOf(bytes);
  if (!mime) return { ok: false, message: `${file.name}: use a PDF, picture or text file.` };
  try {
    const { sha256, size } = await getPlatform().blobs.put(bytes, mime);
    const name = file.name.slice(0, 120) || "Proof";
    return { ok: true, proof: { name, key: `local/${sha256}`, mime, bytes: size, sha256 } };
  } catch (error) {
    if (error instanceof StorageFullError) return { ok: false, message: error.message };
    throw error;
  }
}

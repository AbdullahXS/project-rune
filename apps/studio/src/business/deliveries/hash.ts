/** SHA-256 of a file, worked out on this device: the file itself goes nowhere. */
export const MAX_HASH_BYTES = 600 * 1024 * 1024;

export async function fileHash(file: Blob): Promise<string> {
  if (file.size > MAX_HASH_BYTES) throw new Error("Too large to check here.");
  if (!globalThis.crypto?.subtle) throw new Error("This browser can't check files here.");
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

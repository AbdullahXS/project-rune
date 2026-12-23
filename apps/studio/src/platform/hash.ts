import { Sha256 } from "./sha256.ts";

/** Lowercase hex SHA-256. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface FileProgress {
  signal?: AbortSignal;
  onProgress?(done: number, total: number): void;
}

/** Large enough to be quick, small enough that the page stays responsive between pieces. */
export const CHUNK_BYTES = 4 * 1024 * 1024;

/** A file's content in pieces; only one is in memory at a time. */
export async function* fileChunks(
  file: Blob,
  options: FileProgress = {},
): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < file.size; at += CHUNK_BYTES) {
    options.signal?.throwIfAborted();
    const piece = new Uint8Array(await file.slice(at, at + CHUNK_BYTES).arrayBuffer());
    yield piece;
    options.onProgress?.(Math.min(file.size, at + CHUNK_BYTES), file.size);
  }
}

/** `sha256Hex` of a file, without holding the file in memory. */
export async function sha256File(file: Blob, options: FileProgress = {}): Promise<string> {
  const hash = new Sha256();
  for await (const piece of fileChunks(file, options)) hash.update(piece);
  return hash.hex();
}

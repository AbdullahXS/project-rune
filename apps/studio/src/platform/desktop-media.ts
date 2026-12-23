/** Footage and sound in the Rust store, and saving large files: everything moves in pieces. */
import type { Call } from "./desktop.ts";
import { CHUNK_BYTES, type FileProgress, fileChunks, sha256File } from "./hash.ts";
import { StorageFullError } from "./types.ts";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The Rust side says a full disk in a sentence; give it the same type as on the web. */
const asError = (error: unknown): unknown =>
  /not enough free space/i.test(String(error)) ? new StorageFullError() : error;

async function append(call: Call, id: number, bytes: Uint8Array) {
  await call("upload_append", bytes, { headers: { "x-id": String(id) } });
}

/** Sends the pieces, then commits; on any failure the temporary file is removed. */
async function upload(
  call: Call,
  id: number,
  pieces: AsyncIterable<Uint8Array>,
  commit: () => Promise<unknown>,
) {
  try {
    for await (const piece of pieces) await append(call, id, piece);
    await commit();
  } catch (error) {
    await call("upload_abort", { id }).catch(() => {});
    throw asError(error);
  }
}

/** Stored as one file: MIME length (one byte), MIME, content. */
export function createMediaFiles(call: Call) {
  const size = async (key: string) => (await call("media_size", { key })) as number | null;
  const read = async (key: string, offset: number, length: number) =>
    new Uint8Array((await call("media_read", { key, offset, length })) as ArrayBuffer);
  /** A WebView Blob cannot read through Rust, so it is assembled once and shared. */
  const assembled = new Map<string, WeakRef<Blob>>();

  return {
    async has(sha256: string): Promise<boolean> {
      return (await size(sha256)) !== null;
    },

    async put(
      file: Blob,
      mime: string,
      options: FileProgress & { sha256?: string },
      /** Runs the commit in the store's queue, so it cannot cross a collection. */
      exclusive: <T>(work: () => Promise<T>) => Promise<T>,
    ): Promise<string> {
      const sha256 = options.sha256 ?? (await sha256File(file, options));
      options.signal?.throwIfAborted();
      // In the queue too: a collection under way may be about to delete this very file.
      if (await exclusive(async () => (await size(sha256)) !== null)) return sha256;
      const id = (await call("media_begin")) as number;
      const type = encoder.encode(mime).subarray(0, 255);
      async function* pieces() {
        yield new Uint8Array([type.length, ...type]);
        yield* fileChunks(file, options);
      }
      await upload(call, id, pieces(), () =>
        exclusive(() => call("media_commit", { id, key: sha256 })),
      );
      return sha256;
    },

    async get(sha256: string): Promise<Blob | undefined> {
      const total = await size(sha256);
      if (total === null) return undefined;
      const held = assembled.get(sha256)?.deref();
      if (held) return held;
      const head = await read(sha256, 0, 256);
      const start = 1 + (head[0] ?? 0);
      const parts: Blob[] = [];
      for (let at = start; at < total; at += CHUNK_BYTES) {
        // Each piece becomes a Blob at once: the WebView may move those to disk.
        parts.push(new Blob([(await read(sha256, at, CHUNK_BYTES)) as BlobPart]));
      }
      const blob = new Blob(parts, { type: decoder.decode(head.subarray(1, start)) });
      assembled.set(sha256, new WeakRef(blob));
      return blob;
    },
  };
}

/** Asks where to save and writes there; false when the person cancels. */
export async function saveInPieces(call: Call, blob: Blob, hexName: string): Promise<boolean> {
  const id = (await call("save_begin", new Uint8Array(0), {
    headers: { "x-name": hexName },
  })) as number | null;
  if (id === null) return false;
  await upload(call, id, fileChunks(blob), () => call("save_commit", { id }));
  return true;
}

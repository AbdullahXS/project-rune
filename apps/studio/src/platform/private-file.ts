/** Files in the browser's own area (`navigator.storage.getDirectory()`), written whole or not at all. */

export interface Piece {
  type?: "write";
  data: Uint8Array;
  position: number;
}

interface SyncHandle {
  write(data: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

/** Bytes held back until the end by `writeInPlace`: without them no program reads the file. */
export const HEAD = 12;

/**
 * Safari before 26 has no `createWritable`; a worker there writes straight into the file. The first
 * bytes stay zero until everything else is there, so a file left by a crash can be told apart.
 */
export function writeInPlace(file: SyncHandle): WritableStream<Piece> {
  const head = new Uint8Array(HEAD);
  file.truncate(0);
  const put = (data: Uint8Array, position: number) => {
    let done = 0;
    while (done < data.length) {
      const wrote = file.write(data.subarray(done), { at: position + done });
      if (!wrote) throw new DOMException("The file did not take more", "QuotaExceededError");
      done += wrote;
    }
  };
  return new WritableStream<Piece>({
    write({ data, position }) {
      let rest = data;
      if (position < HEAD) {
        const own = Math.min(HEAD - position, data.length);
        head.set(data.subarray(0, own), position);
        rest = data.slice();
        rest.fill(0, 0, own);
      }
      put(rest, position);
    },
    close() {
      put(head, 0);
      file.flush();
      file.close();
    },
    abort: () => file.close(),
  });
}

/** In a worker. What is written appears only when the stream is closed: there is never half a file. */
export async function writePrivate(file: FileSystemFileHandle): Promise<WritableStream<Piece>> {
  if ("createWritable" in file) {
    return (await file.createWritable()) as unknown as WritableStream<Piece>;
  }
  const handle = file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> };
  return writeInPlace(await handle.createSyncAccessHandle());
}

/** Whether a file was finished: its first bytes are the last that `writeInPlace` writes. */
export async function isWhole(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  return head.some((byte) => byte !== 0);
}

let root: Promise<FileSystemDirectoryHandle | null> | null = null;
/** The area, or null where there is none: private windows of Safari refuse it. */
export function privateFiles(): Promise<FileSystemDirectoryHandle | null> {
  root ??= (async () => (await navigator.storage?.getDirectory?.()) ?? null)().catch(() => null);
  return root;
}

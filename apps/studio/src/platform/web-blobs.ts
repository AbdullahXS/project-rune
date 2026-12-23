import type { IDBPDatabase } from "idb";
import { sha256File, sha256Hex } from "./hash.ts";
import { type BlobStore, StorageFullError } from "./types.ts";
import type { BlobRecord } from "./web.ts";

/** Every 64-hex run in a stored value. Deliberately over-inclusive: keeping too much is safe. */
export function referencedHashes(value: unknown, into: Set<string>): void {
  for (const match of (JSON.stringify(value) ?? "").matchAll(/[0-9a-f]{64}/g)) into.add(match[0]);
}

export function createBlobStore(
  // biome-ignore lint/suspicious/noExplicitAny: the schema type is private to web.ts
  db: () => Promise<IDBPDatabase<any>>,
  dbName: string,
): BlobStore {
  const lockName = `rune-editor:${dbName}`;
  let holders = 0;

  const read = async (sha256: string) =>
    (await (await db()).get("blobs", sha256)) as BlobRecord | undefined;
  const has = async (sha256: string) => (await (await db()).count("blobs", sha256)) > 0;
  /** One transaction, so a failed or interrupted write leaves nothing behind. */
  const write = async (record: BlobRecord) => {
    const tx = (await db()).transaction("blobs", "readwrite");
    try {
      await Promise.all([tx.store.put(record), tx.done]);
    } catch (error) {
      const names = [(error as Error)?.name, tx.error?.name];
      throw names.includes("QuotaExceededError") ? new StorageFullError() : error;
    }
  };

  return {
    async put(bytes, mime) {
      const sha256 = await sha256Hex(bytes);
      await write({ sha256, mime, data: bytes.slice().buffer, addedAt: Date.now() });
      return { sha256, mime, size: bytes.byteLength };
    },
    async putFile(file, mime, options = {}) {
      const sha256 = options.sha256 ?? (await sha256File(file, options));
      options.signal?.throwIfAborted();
      if (!(await has(sha256))) {
        await write({ sha256, mime, data: file.slice(0, file.size, mime), addedAt: Date.now() });
      }
      return { sha256, mime, size: file.size };
    },
    async get(sha256) {
      const record = await read(sha256);
      if (!record) return undefined;
      const { data, mime } = record;
      const buffer = data instanceof Blob ? await data.arrayBuffer() : data;
      return { sha256, mime, bytes: new Uint8Array(buffer) };
    },
    async getFile(sha256) {
      const record = await read(sha256);
      if (!record) return undefined;
      const { data, mime } = record;
      return data instanceof Blob ? data : new Blob([data], { type: mime });
    },
    has,
    holdForEditor() {
      holders++;
      let release: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      // Shared across tabs where the Web Locks API exists.
      void navigator.locks?.request(lockName, { mode: "shared" }, () => held);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        holders--;
        release();
      };
    },
    async collectGarbage(keep = []) {
      if (holders > 0) return 0;
      const sweep = async () => {
        const database = await db();
        const tx = database.transaction(
          ["documents", "kits", "backups", "history", "blobs"],
          "readwrite",
        );
        const used = new Set<string>(keep);
        for (const doc of await tx.objectStore("documents").getAll()) referencedHashes(doc, used);
        for (const doc of await tx.objectStore("backups").getAll()) referencedHashes(doc, used);
        for (const list of await tx.objectStore("history").getAll()) referencedHashes(list, used);
        for (const kit of await tx.objectStore("kits").getAll()) referencedHashes(kit, used);
        let removed = 0;
        for (const key of await tx.objectStore("blobs").getAllKeys()) {
          if (used.has(key as string)) continue;
          await tx.objectStore("blobs").delete(key);
          removed++;
        }
        await tx.done;
        return removed;
      };
      if (!navigator.locks) return sweep();
      return navigator.locks.request(lockName, { ifAvailable: true }, (lock) =>
        lock ? sweep() : 0,
      ) as Promise<number>;
    },
  };
}

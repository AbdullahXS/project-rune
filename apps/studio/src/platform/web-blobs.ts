import type { IDBPDatabase } from "idb";
import type { BlobStore } from "./types.ts";
import type { BlobRecord } from "./web.ts";

/** Lowercase hex SHA-256. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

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

  return {
    async put(bytes, mime) {
      const sha256 = await sha256Hex(bytes);
      const record: BlobRecord = {
        sha256,
        mime,
        data: bytes.slice().buffer,
        addedAt: Date.now(),
      };
      await (await db()).put("blobs", record);
      return { sha256, mime, size: bytes.byteLength };
    },
    async get(sha256) {
      const record = (await (await db()).get("blobs", sha256)) as BlobRecord | undefined;
      return record && { sha256, mime: record.mime, bytes: new Uint8Array(record.data) };
    },
    async has(sha256) {
      return (await (await db()).count("blobs", sha256)) > 0;
    },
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
        const tx = database.transaction(["documents", "kits", "blobs"], "readwrite");
        const used = new Set<string>(keep);
        for (const doc of await tx.objectStore("documents").getAll()) referencedHashes(doc, used);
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

import type { IDBPDatabase } from "idb";
import { sha256File, sha256Hex } from "./hash.ts";
import {
  type BlobStore,
  type Cleanup,
  type OnlyListed,
  StorageFullError,
  type VersionInfo,
} from "./types.ts";
import type { BlobRecord } from "./web.ts";

/** Every 64-hex run in a stored value. Deliberately over-inclusive: keeping too much is safe. */
export function referencedHashes(value: unknown, into: Set<string>): void {
  for (const match of (JSON.stringify(value) ?? "").matchAll(/[0-9a-f]{64}/g)) into.add(match[0]);
}

/** The files that a stored value of `collection` keeps, see `collectGarbage`. */
export function keptBy(
  collection: string,
  value: unknown,
  into: Set<string>,
  onlyListed: OnlyListed = new Map(),
): void {
  if (collection !== "history" || onlyListed.size === 0 || !Array.isArray(value)) {
    referencedHashes(value, into);
    return;
  }
  for (const version of value as (Partial<VersionInfo> | null)[]) {
    const automatic = version?.reason === "auto" && !version.label;
    const spared = automatic ? onlyListed.get(version.id ?? "") : undefined;
    const named = new Set<string>();
    referencedHashes(version, named);
    for (const sha of named) if (!spared?.has(sha)) into.add(sha);
  }
}

/** Everything stored that may name a file. A history names the files of its versions. */
export const FILE_USERS = ["documents", "backups", "history", "kits", "records"] as const;

/** Whether a stored value is all there. Only a record may be something else than an object. */
export const isWhole = (collection: string, value: unknown): boolean =>
  collection === "records" ? value !== undefined : typeof value === "object" && value !== null;

/** The largest file that is read into memory where the browser cannot store it as it is. */
const MAX_HELD = 512 * 1024 ** 2;

export function createBlobStore(
  // biome-ignore lint/suspicious/noExplicitAny: the schema type is private to web.ts
  db: () => Promise<IDBPDatabase<any>>,
  dbName: string,
): BlobStore {
  const lockName = `rune-editor:${dbName}`;
  let holders = 0;
  /** What was stored since each clean-up under way began. */
  const running = new Set<Set<string>>();
  const justStored = (sha256: string) => {
    for (const added of running) added.add(sha256);
  };

  const read = async (sha256: string) =>
    (await (await db()).get("blobs", sha256)) as BlobRecord | undefined;
  const has = async (sha256: string) => (await (await db()).count("blobs", sha256)) > 0;
  /** One transaction, so a failed or interrupted write leaves nothing behind. */
  const write = async (record: BlobRecord): Promise<void> => {
    const tx = (await db()).transaction("blobs", "readwrite");
    // A value the browser cannot store is refused before the transaction has begun to write.
    const put = async () => tx.store.put(record);
    try {
      await Promise.all([put(), tx.done]);
    } catch (error) {
      const names = [(error as Error)?.name, tx.error?.name];
      if (names.includes("QuotaExceededError")) throw new StorageFullError();
      const { data } = record;
      // WebKit does not store a Blob in a private window, and now and then fails to elsewhere.
      if (
        data instanceof Blob &&
        data.size <= MAX_HELD &&
        names.some((name) => name === "DataCloneError" || name === "UnknownError")
      ) {
        try {
          tx.abort();
        } catch {
          // Already over.
        }
        return write({ ...record, data: await data.arrayBuffer() });
      }
      throw error;
    }
  };

  /** One by one, since a read that fails ends the transaction around it. */
  const findUnreadable = async (): Promise<string[]> => {
    const database = await db();
    const out: string[] = [];
    for (const name of FILE_USERS) {
      for (const key of await database.getAllKeys(name)) {
        const value = await database.get(name, key).catch(() => undefined);
        if (!isWhole(name, value)) out.push(`${name}/${key}`);
      }
    }
    return out;
  };

  const sweep = async (
    keep: Iterable<string>,
    added: ReadonlySet<string>,
    onlyListed?: OnlyListed,
  ): Promise<Cleanup> => {
    const tx = (await db()).transaction([...FILE_USERS, "blobs"], "readwrite");
    const ended = tx.done.catch(() => {});
    const used = new Set<string>(keep);
    const unreadable: string[] = [];
    try {
      for (const name of FILE_USERS) {
        const store = tx.objectStore(name);
        const keys = await store.getAllKeys();
        const values = await store.getAll();
        keys.forEach((key, i) => {
          if (isWhole(name, values[i])) keptBy(name, values[i], used, onlyListed);
          else unreadable.push(`${name}/${key}`);
        });
      }
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already over.
      }
      await ended;
      const found = await findUnreadable();
      if (found.length === 0) throw error;
      return { removed: 0, unreadable: found };
    }
    let removed = 0;
    if (unreadable.length === 0) {
      const blobs = tx.objectStore("blobs");
      for (const key of (await blobs.getAllKeys()) as string[]) {
        if (used.has(key) || added.has(key)) continue;
        await blobs.delete(key);
        removed++;
      }
    }
    await tx.done;
    return { removed, unreadable };
  };

  return {
    async put(bytes, mime) {
      const sha256 = await sha256Hex(bytes);
      justStored(sha256);
      await write({ sha256, mime, data: bytes.slice().buffer, addedAt: Date.now() });
      return { sha256, mime, size: bytes.byteLength };
    },
    async putFile(file, mime, options = {}) {
      const sha256 = options.sha256 ?? (await sha256File(file, options));
      options.signal?.throwIfAborted();
      justStored(sha256);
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
    keys: async () => (await (await db()).getAllKeys("blobs")) as string[],
    unreadable: findUnreadable,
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
    async collectGarbage(keep = [], onlyListed) {
      const nothing: Cleanup = { removed: 0, unreadable: [] };
      if (holders > 0) return nothing;
      const added = new Set<string>();
      running.add(added);
      try {
        if (!navigator.locks) return await sweep(keep, added, onlyListed);
        return await navigator.locks.request(lockName, { ifAvailable: true }, (lock) =>
          lock ? sweep(keep, added, onlyListed) : nothing,
        );
      } finally {
        running.delete(added);
      }
    },
  };
}

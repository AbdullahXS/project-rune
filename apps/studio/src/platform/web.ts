import { createId, type RuneDocument } from "@rune/document";
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import { assertValue, collectionsOf, keyIn, recordKey } from "./records.ts";
import type { BrandKit, CloudLink, PlatformAdapter, ProjectSummary, VersionInfo } from "./types.ts";
import { createVersionStore, versionKey } from "./versions.ts";
import { createBlobStore } from "./web-blobs.ts";

interface RuneDB extends DBSchema {
  documents: { key: string; value: unknown };
  summaries: { key: string; value: ProjectSummary };
  kits: { key: string; value: BrandKit };
  blobs: { key: string; value: BlobRecord };
  backups: { key: string; value: unknown };
  history: { key: string; value: VersionInfo[] };
  versions: { key: string; value: Uint8Array };
  records: { key: string; value: unknown };
}

export interface BlobRecord {
  sha256: string;
  mime: string;
  /** Media is kept as a Blob, which the browser holds on disk and reads on demand. */
  data: ArrayBuffer | Blob;
  /** Epoch ms of the last `put`. */
  addedAt: number;
}

/** IndexedDB schema version. 1: documents + summaries. 2: `kits`. 3: `blobs`. 4: `backups`. 5: `history`, `versions`. 6: `records`. */
export const DB_VERSION = 6;

async function saveFile(blob: Blob, suggestedName: string): Promise<void> {
  const picker = (
    window as unknown as {
      showSaveFilePicker?: (o: { suggestedName: string }) => Promise<{
        createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }>;
      }>;
    }
  ).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({ suggestedName });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Any other picker failure: fall through to the download link.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  document.body.append(a);
  a.click();
  a.remove();
  // Safari and Firefox may first ask whether or where to save, and read the file only then.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

/** Files the person chooses; none when they change their mind. */
export function chooseFiles(accept: string[], multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = accept.join(",");
    // In the page until it answers: WebKit may clear away a loose one while the person still chooses.
    input.hidden = true;
    document.body.append(input);
    const answer = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => answer([...(input.files ?? [])]), { once: true });
    input.addEventListener("cancel", () => answer([]), { once: true });
    input.click();
  });
}

export const openFile = async (accept: string[]): Promise<File | null> =>
  (await chooseFiles(accept))[0] ?? null;

export function createWebPlatform(dbName = "rune"): PlatformAdapter {
  let dbPromise: Promise<IDBPDatabase<RuneDB>> | undefined;
  const db = () => {
    if (dbPromise) return dbPromise;
    const forget = () => {
      if (dbPromise === opening) dbPromise = undefined;
    };
    const opening = openDB<RuneDB>(dbName, DB_VERSION, {
      upgrade(database, oldVersion) {
        // Additive, per-version steps: existing stores and their data are never recreated.
        if (oldVersion < 1) {
          database.createObjectStore("documents");
          database.createObjectStore("summaries", { keyPath: "id" });
        }
        if (oldVersion < 2) {
          database.createObjectStore("kits", { keyPath: "id" });
        }
        if (oldVersion < 3) {
          database.createObjectStore("blobs", { keyPath: "sha256" });
        }
        if (oldVersion < 4) {
          database.createObjectStore("backups");
        }
        if (oldVersion < 5) {
          database.createObjectStore("history");
          database.createObjectStore("versions");
        }
        if (oldVersion < 6) {
          database.createObjectStore("records");
        }
      },
      // A newer tab wants to upgrade: let go so it is not blocked forever.
      blocking() {
        void dbPromise?.then((d) => d.close());
        dbPromise = undefined;
      },
      // Safari cuts the connection of a tab that has slept: the next save opens a new one.
      terminated: forget,
    });
    // One that could not be opened is tried again, not remembered.
    opening.catch(forget);
    dbPromise = opening;
    return opening;
  };

  return {
    blobs: createBlobStore(db, dbName),
    storage: {
      async info() {
        const estimate = await navigator.storage?.estimate?.();
        return {
          ...(estimate?.usage !== undefined && { usage: estimate.usage }),
          ...(estimate?.quota !== undefined && { quota: estimate.quota }),
          persisted: (await navigator.storage?.persisted?.()) ?? false,
        };
      },
      async persist() {
        return (await navigator.storage?.persist?.()) ?? false;
      },
    },
    projects: {
      async list() {
        const all = await (await db()).getAll("summaries");
        return all.filter((s) => !s.deletedAt).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      },
      async deleted() {
        return (await (await db()).getAll("summaries")).filter((s) => s.deletedAt);
      },
      async setDeleted(id, at) {
        const tx = (await db()).transaction("summaries", "readwrite");
        const existing = await tx.store.get(id);
        if (existing) {
          const { deletedAt: _was, ...rest } = existing;
          await tx.store.put(at ? { ...rest, deletedAt: at } : rest);
        }
        await tx.done;
      },
      async get(id) {
        return (await db()).get("documents", id);
      },
      async put(doc: RuneDocument, options) {
        const tx = (await db()).transaction(["documents", "summaries"], "readwrite");
        const summaries = tx.objectStore("summaries");
        const existing = await summaries.get(doc.id);
        if (options?.when && !options.when(existing)) {
          await tx.done;
          return false;
        }
        const copy = options?.cloud ? createId("c") : existing?.copy;
        const summary: ProjectSummary = {
          id: doc.id,
          name: doc.meta.name,
          kind: doc.meta.kind,
          ...(doc.meta.workspace && { workspace: doc.meta.workspace }),
          updatedAt: (!existing && options?.updatedAt) || new Date().toISOString(),
          pageCount: doc.pageOrder.length,
          ...(copy && { copy }),
          ...(options?.by && { by: options.by }),
        };
        const cloud =
          options?.cloud === undefined
            ? existing?.cloud && {
                ...existing.cloud,
                dirtySinceSync: true,
                changeSeq: (existing.cloud.changeSeq ?? 0) + 1,
              }
            : options.cloud;
        if (cloud) summary.cloud = cloud;
        await Promise.all([
          tx.objectStore("documents").put(doc, doc.id),
          summaries.put(summary),
          tx.done,
        ]);
        return true;
      },
      async getSummary(id) {
        return (await db()).get("summaries", id);
      },
      async updateCloud(id, update) {
        const tx = (await db()).transaction("summaries", "readwrite");
        const existing = await tx.store.get(id);
        if (!existing) {
          await tx.done;
          return undefined;
        }
        const next = update(existing);
        let result: ProjectSummary = existing;
        if (next !== undefined) {
          const { cloud: _drop, ...rest } = existing;
          result = next === null ? rest : { ...rest, cloud: next satisfies CloudLink };
          await tx.store.put(result);
        }
        await tx.done;
        return result;
      },
      async remove(id) {
        const tx = (await db()).transaction(
          ["documents", "summaries", "backups", "history", "versions", "records"],
          "readwrite",
        );
        await Promise.all([
          tx.objectStore("records").delete(`cloud-bases_${id}`),
          tx.objectStore("history").delete(id),
          tx
            .objectStore("versions")
            .delete(IDBKeyRange.bound(versionKey(id, ""), versionKey(id, "\uffff"))),
          tx.objectStore("backups").delete(id),
          tx.objectStore("documents").delete(id),
          tx.objectStore("summaries").delete(id),
          tx.done,
        ]);
      },
    },
    backups: {
      async get(id) {
        return (await db()).get("backups", id);
      },
      async put(doc) {
        await (await db()).put("backups", doc, doc.id);
      },
    },
    versions: createVersionStore({
      readList: async (id) => (await db()).get("history", id),
      writeList: async (id, list) => void (await (await db()).put("history", list, id)),
      readDocument: async (key) => (await db()).get("versions", key),
      writeDocument: async (key, bytes) => void (await (await db()).put("versions", bytes, key)),
      removeDocument: async (key) => (await db()).delete("versions", key),
      // Shared across tabs where the Web Locks API exists.
      exclusive: (work) =>
        navigator.locks ? navigator.locks.request(`rune-versions:${dbName}`, work) : work(),
    }),
    kits: {
      async list() {
        const all = await (await db()).getAll("kits");
        return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      },
      async get(id) {
        return (await db()).get("kits", id);
      },
      async put(kit) {
        await (await db()).put("kits", kit);
      },
      async remove(id) {
        await (await db()).delete("kits", id);
      },
    },
    records: {
      collections: async () => collectionsOf(await (await db()).getAllKeys("records")),
      async list(collection) {
        const range = IDBKeyRange.bound(`${collection}_`, `${collection}_\uffff`);
        const { store } = (await db()).transaction("records");
        const [keys, values] = await Promise.all([store.getAllKeys(range), store.getAll(range)]);
        return keys.map((key, i) => ({ key: keyIn(collection, key) ?? key, value: values[i] }));
      },
      async get(collection, key) {
        return (await db()).get("records", recordKey(collection, key));
      },
      async put(collection, key, value) {
        assertValue(value);
        await (await db()).put("records", value, recordKey(collection, key));
      },
      async remove(collection, key) {
        await (await db()).delete("records", recordKey(collection, key));
      },
    },
    files: { save: saveFile, open: openFile },
  };
}

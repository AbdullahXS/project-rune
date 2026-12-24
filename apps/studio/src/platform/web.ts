import type { RuneDocument } from "@rune/document";
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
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
}

export interface BlobRecord {
  sha256: string;
  mime: string;
  /** Media is kept as a Blob, which the browser holds on disk and reads on demand. */
  data: ArrayBuffer | Blob;
  /** Epoch ms of the last `put`. */
  addedAt: number;
}

/** IndexedDB schema version. 1: documents + summaries. 2: `kits`. 3: `blobs`. 4: `backups`. 5: `history`, `versions`. */
export const DB_VERSION = 5;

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
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function openFile(accept: string[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept.join(",");
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

export function createWebPlatform(dbName = "rune"): PlatformAdapter {
  let dbPromise: Promise<IDBPDatabase<RuneDB>> | undefined;
  const db = () => {
    dbPromise ??= openDB<RuneDB>(dbName, DB_VERSION, {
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
      },
      // A newer tab wants to upgrade: let go so it is not blocked forever.
      blocking() {
        void dbPromise?.then((d) => d.close());
        dbPromise = undefined;
      },
    });
    return dbPromise;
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
        return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      },
      async get(id) {
        return (await db()).get("documents", id);
      },
      async put(doc: RuneDocument, options) {
        const tx = (await db()).transaction(["documents", "summaries"], "readwrite");
        const summaries = tx.objectStore("summaries");
        const existing = await summaries.get(doc.id);
        const summary: ProjectSummary = {
          id: doc.id,
          name: doc.meta.name,
          kind: doc.meta.kind,
          ...(doc.meta.workspace && { workspace: doc.meta.workspace }),
          updatedAt: new Date().toISOString(),
          pageCount: doc.pageOrder.length,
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
          ["documents", "summaries", "backups", "history", "versions"],
          "readwrite",
        );
        await Promise.all([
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
    files: { save: saveFile, open: openFile },
  };
}

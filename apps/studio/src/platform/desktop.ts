import type { RuneDocument } from "@rune/document";
import { getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { reportError } from "../engine/errors.ts";
import { createMediaFiles, saveInPieces } from "./desktop-media.ts";
import { sha256Hex } from "./hash.ts";
import type { BrandKit, PlatformAdapter, ProjectSummary, VersionInfo } from "./types.ts";
import { createVersionStore, versionKey } from "./versions.ts";
import { openFile } from "./web.ts";
import { referencedHashes } from "./web-blobs.ts";

type Args = Record<string, unknown>;
/** The Rust commands in apps/desktop/src-tauri/src/commands.rs. Injectable for tests. */
export type Call = (
  command: string,
  args?: Args | Uint8Array,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

const tauriCall: Call = (command, args, options) => invoke(command, args, options);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** `0` = nothing; `1` + payload = found. */
function optional(reply: unknown): Uint8Array | undefined {
  const bytes = new Uint8Array(reply as ArrayBuffer);
  return bytes[0] === 1 ? bytes.subarray(1) : undefined;
}

/** `0` = nothing; `1`, name length (u32 LE), UTF-8 name, content = a file. */
export function decodeFile(reply: unknown): File | null {
  const bytes = optional(reply);
  if (!bytes) return null;
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const name = decoder.decode(bytes.subarray(4, 4 + length));
  return new File([bytes.slice(4 + length)], name);
}

const hex = (text: string) =>
  [...encoder.encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Blobs on disk: MIME length (one byte), MIME, content. */
function packBlob(bytes: Uint8Array, mime: string): Uint8Array {
  const type = encoder.encode(mime).subarray(0, 255);
  const out = new Uint8Array(1 + type.length + bytes.length);
  out[0] = type.length;
  out.set(type, 1);
  out.set(bytes, 1 + type.length);
  return out;
}

export function createDesktopPlatform(call: Call = tauriCall): PlatformAdapter {
  const get = async (collection: string, key: string) =>
    optional(await call("store_get", { collection, key }));
  const put = (collection: string, key: string, bytes: Uint8Array) =>
    call("store_put", bytes, { headers: { "x-collection": collection, "x-key": key } });
  const remove = (collection: string, key: string) => call("store_delete", { collection, key });
  const keys = async (collection: string) => (await call("store_keys", { collection })) as string[];

  /** A damaged record reads as undefined; it is never deleted, so it can still be recovered. */
  const getJson = async <T>(collection: string, key: string): Promise<T | undefined> => {
    const bytes = await get(collection, key);
    if (!bytes) return undefined;
    try {
      return JSON.parse(decoder.decode(bytes)) as T;
    } catch {
      reportError(new Error("Damaged record"), collection);
      return undefined;
    }
  };
  const putJson = (collection: string, key: string, value: unknown) =>
    put(collection, key, encoder.encode(JSON.stringify(value)));

  // The app is single-instance with one window, so a queue is enough to make each
  // read-modify-write atomic.
  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work);
    tail = run.catch(() => {});
    return run;
  };

  let holders = 0;
  const media = createMediaFiles(call);

  const summarise = (doc: RuneDocument): ProjectSummary => ({
    id: doc.id,
    name: doc.meta.name,
    kind: doc.meta.kind,
    ...(doc.meta.workspace && { workspace: doc.meta.workspace }),
    updatedAt: new Date().toISOString(),
    pageCount: doc.pageOrder.length,
  });

  /** A stored media file in the shape of a blob record, read whole. */
  const mediaRecord = async (sha256: string) => {
    const file = await media.get(sha256);
    return file && packBlob(new Uint8Array(await file.arrayBuffer()), file.type);
  };

  return {
    blobs: {
      async put(bytes, mime) {
        const sha256 = await sha256Hex(bytes);
        await exclusive(() => put("blobs", sha256, packBlob(bytes, mime)));
        return { sha256, mime, size: bytes.byteLength };
      },
      async putFile(file, mime, options = {}) {
        const sha256 = await media.put(file, mime, options, exclusive);
        return { sha256, mime, size: file.size };
      },
      async getFile(sha256) {
        const stored = await media.get(sha256);
        if (stored) return stored;
        const record = await get("blobs", sha256);
        if (!record) return undefined;
        const start = 1 + (record[0] ?? 0);
        const type = decoder.decode(record.subarray(1, start));
        return new Blob([record.slice(start)], { type });
      },
      async get(sha256) {
        const record = (await get("blobs", sha256)) ?? (await mediaRecord(sha256));
        if (!record) return undefined;
        const start = 1 + (record[0] ?? 0);
        return {
          sha256,
          mime: decoder.decode(record.subarray(1, start)),
          bytes: record.slice(start),
        };
      },
      async has(sha256) {
        return (await keys("blobs")).includes(sha256) || (await media.has(sha256));
      },
      holdForEditor() {
        holders++;
        let done = false;
        return () => {
          if (done) return;
          done = true;
          holders--;
        };
      },
      collectGarbage: (keep = []) =>
        exclusive(async () => {
          if (holders > 0) return 0;
          const used = new Set<string>(keep);
          for (const collection of ["documents", "backups", "history", "kits"]) {
            for (const key of await keys(collection)) {
              // Raw text, so even a record that no longer parses keeps its blobs.
              const bytes = await get(collection, key);
              if (bytes) referencedHashes(decoder.decode(bytes), used);
            }
          }
          let removed = 0;
          for (const collection of ["blobs", "media"]) {
            for (const key of await keys(collection)) {
              if (used.has(key)) continue;
              await remove(collection, key);
              removed++;
            }
          }
          return removed;
        }),
    },
    // Plain files in the user's profile: nothing evicts them.
    storage: {
      info: async () => ({ persisted: true }),
      persist: async () => true,
    },
    projects: {
      async list() {
        const [documents, summaries] = await Promise.all([keys("documents"), keys("summaries")]);
        const known = new Set(summaries);
        const all = await Promise.all(
          documents.map(async (id) => {
            const summary = known.has(id)
              ? await getJson<ProjectSummary>("summaries", id)
              : undefined;
            if (summary) return summary;
            // A crash between the two writes, or a damaged summary: rebuild from the document.
            const doc = await getJson<RuneDocument>("documents", id);
            return doc?.meta && Array.isArray(doc.pageOrder)
              ? { ...summarise(doc), id }
              : undefined;
          }),
        );
        return all
          .filter((s) => s !== undefined)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      },
      async get(id) {
        const bytes = await get("documents", id);
        if (!bytes) return undefined;
        const text = decoder.decode(bytes);
        try {
          return JSON.parse(text) as unknown;
        } catch {
          return text; // Raw, so the editor can offer it for recovery.
        }
      },
      put: (doc, options) =>
        exclusive(async () => {
          const existing = await getJson<ProjectSummary>("summaries", doc.id);
          const summary = summarise(doc);
          const cloud =
            options?.cloud === undefined
              ? existing?.cloud && {
                  ...existing.cloud,
                  dirtySinceSync: true,
                  changeSeq: (existing.cloud.changeSeq ?? 0) + 1,
                }
              : options.cloud;
          if (cloud) summary.cloud = cloud;
          // Summary first: a crash in between can only cause an extra sync, never a lost edit.
          await putJson("summaries", doc.id, summary);
          await putJson("documents", doc.id, doc);
        }),
      getSummary: (id) => getJson<ProjectSummary>("summaries", id),
      updateCloud: (id, update) =>
        exclusive(async () => {
          const existing = await getJson<ProjectSummary>("summaries", id);
          if (!existing) return undefined;
          const next = update(existing);
          if (next === undefined) return existing;
          const { cloud: _drop, ...rest } = existing;
          const result: ProjectSummary = next === null ? rest : { ...rest, cloud: next };
          await putJson("summaries", id, result);
          return result;
        }),
      remove: (id) =>
        exclusive(async () => {
          await remove("documents", id);
          await remove("backups", id);
          await remove("history", id);
          for (const key of await keys("versions")) {
            if (key.startsWith(versionKey(id, ""))) await remove("versions", key);
          }
          await remove("summaries", id);
        }),
    },
    backups: {
      get: (id) => getJson<unknown>("backups", id),
      async put(doc) {
        await exclusive(() => putJson("backups", doc.id, doc));
      },
    },
    versions: createVersionStore({
      readList: (id) => getJson<VersionInfo[]>("history", id),
      writeList: async (id, list) => void (await putJson("history", id, list)),
      readDocument: async (key) => (await get("versions", key))?.slice(),
      writeDocument: async (key, bytes) => void (await put("versions", key, bytes)),
      removeDocument: async (key) => void (await remove("versions", key)),
      exclusive,
    }),
    kits: {
      async list() {
        const all = await Promise.all(
          (await keys("kits")).map((id) => getJson<BrandKit>("kits", id)),
        );
        return all
          .filter((k) => k !== undefined)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      },
      get: (id) => getJson<BrandKit>("kits", id),
      async put(kit) {
        await exclusive(() => putJson("kits", kit.id, kit));
      },
      async remove(id) {
        await exclusive(() => remove("kits", id));
      },
    },
    beforeClose(ready) {
      const listening = getCurrentWindow().onCloseRequested(async (event) => {
        if (await ready()) return;
        if (!window.confirm("The last changes could not be saved. Close anyway?")) {
          event.preventDefault();
        }
      });
      return () => void listening.then((stop) => stop());
    },
    updates: {
      current: getVersion,
      check: async () => (await call("update_check")) as string | null,
      async install(onPercent) {
        const percent = new Channel<number>();
        percent.onmessage = onPercent;
        await call("update_install", { percent });
      },
    },
    files: {
      async save(blob, suggestedName) {
        await saveInPieces(call, blob, hex(suggestedName));
      },
      async open(accept) {
        // Project files can be far larger than one message: the WebView's own picker streams them.
        if (accept.includes(".rune")) return openFile(accept);
        const extensions = accept.flatMap((a) =>
          a.split(",").map((part) => part.trim().replace(/^(?:image|font)\//, "")),
        );
        return decodeFile(await call("file_open", { extensions }));
      },
    },
  };
}

/** Next project file Windows asked the app to open, or null. */
export const takeOpenedFile = async (call: Call = tauriCall) =>
  decodeFile(await call("take_opened_files"));

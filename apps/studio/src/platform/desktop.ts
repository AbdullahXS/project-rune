import { createId, type RuneDocument } from "@rune/document";
import { getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { localBase } from "../api/local.ts";
import { reportError } from "../engine/errors.ts";
import { createMediaFiles, receivedFile, saveInPieces, writeProjectFile } from "./desktop-media.ts";
import { device, isPhone } from "./device.ts";
import { sha256Hex } from "./hash.ts";
import { createLeaving } from "./leaving.ts";
import { assertValue, collectionsOf, keyIn, recordKey } from "./records.ts";
import { newerRelease } from "./releases.ts";
import type {
  BrandKit,
  PlatformAdapter,
  ProjectFile,
  ProjectSummary,
  Steps,
  VersionInfo,
} from "./types.ts";
import { createVersionStore, listAgain, versionKey } from "./versions.ts";
import { openFile } from "./web.ts";
import { FILE_USERS, isWhole, keptBy } from "./web-blobs.ts";

type Args = Record<string, unknown>;

/** Told to stop, it still answers: with an error, once nothing half made is left. */
async function copyWorkspace(call: Call, command: string, args: Args, steps: Steps) {
  const share = new Channel<number>();
  share.onmessage = steps.onStep;
  const stop = () => void call("service_copy_stop");
  steps.signal.addEventListener("abort", stop);
  try {
    return await call(command, { ...args, share });
  } catch (error) {
    throw new Error(String(error));
  } finally {
    steps.signal.removeEventListener("abort", stop);
  }
}

/** The Rust commands in apps/desktop/src-tauri/src/commands.rs. Injectable for tests. */
export type Call = (
  command: string,
  args?: Args | Uint8Array,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

/**
 * Android's WebView passes text only: bytes would arrive as a list of numbers, four times the size.
 * There they go as base64 (commands.rs).
 */
export const tauriCall: Call = (command, args, options) =>
  invoke(
    command,
    args instanceof Uint8Array && device()?.system === "android" ? { base64: base64(args) } : args,
    options,
  );

function base64(bytes: Uint8Array): string {
  let text = "";
  // In parts: a call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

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

/** Where Rune cannot replace itself: it says that there is a newer version and opens its page. */
function releasePage(call: Call): NonNullable<PlatformAdapter["updates"]> {
  let page = "";
  return {
    byHand: true,
    current: getVersion,
    async check() {
      const found = await newerRelease(device()?.system ?? "", await getVersion());
      page = found?.page ?? "";
      return found?.version ?? null;
    },
    async install() {
      if (page) await call("plugin:opener|open_url", { url: page });
    },
  };
}

const UNFINISHED = "Something is not finished, or could not be saved.";

export function createDesktopPlatform(call: Call = tauriCall): PlatformAdapter {
  const leaving = createLeaving(async () => {
    const { projectFiles } = await import("../features/desktop/project-file.ts");
    await projectFiles.catchUp(false);
  });
  let closing: Promise<unknown> | undefined;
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
  /** Undefined for whatever cannot be read in full. */
  const readWhole = async (collection: string, key: string): Promise<unknown> => {
    try {
      const bytes = await get(collection, key);
      return bytes && JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return undefined;
    }
  };
  /** Hands over everything that may name a file; answers with what cannot be read. */
  const readAll = async (take: (value: unknown, collection: string) => void): Promise<string[]> => {
    const unreadable: string[] = [];
    for (const collection of FILE_USERS) {
      for (const key of await keys(collection)) {
        const value = await readWhole(collection, key);
        if (isWhole(collection, value)) take(value, collection);
        else unreadable.push(`${collection}/${key}`);
      }
    }
    return unreadable;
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

  /** Every project there is, the deleted ones too. */
  const summariesOf = async () => {
    const [documents, summaries] = await Promise.all([keys("documents"), keys("summaries")]);
    const known = new Set(summaries);
    const all = await Promise.all(
      documents.map(async (id) => {
        const summary = known.has(id) ? await getJson<ProjectSummary>("summaries", id) : undefined;
        if (summary) return summary;
        // A crash between the two writes, or a damaged summary: rebuild from the document.
        const doc = await getJson<RuneDocument>("documents", id);
        return doc?.meta && Array.isArray(doc.pageOrder) ? { ...summarise(doc), id } : undefined;
      }),
    );
    return all.filter((s) => s !== undefined).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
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
      keys: async () => [...new Set([...(await keys("blobs")), ...(await keys("media"))])],
      unreadable: () => exclusive(() => readAll(() => {})),
      holdForEditor() {
        holders++;
        let done = false;
        return () => {
          if (done) return;
          done = true;
          holders--;
        };
      },
      collectGarbage: (keep = [], onlyListed) =>
        exclusive(async () => {
          if (holders > 0) return { removed: 0, unreadable: [] };
          const used = new Set<string>(keep);
          const unreadable = await readAll((value, collection) =>
            keptBy(collection, value, used, onlyListed),
          );
          if (unreadable.length > 0) return { removed: 0, unreadable };
          let removed = 0;
          for (const collection of ["blobs", "media"]) {
            for (const key of await keys(collection)) {
              if (used.has(key)) continue;
              await remove(collection, key);
              removed++;
            }
          }
          return { removed, unreadable };
        }),
    },
    // Plain files in the user's profile: nothing evicts them.
    storage: {
      info: async () => ({ persisted: true }),
      persist: async () => true,
    },
    projects: {
      list: async () => (await summariesOf()).filter((s) => !s.deletedAt),
      deleted: async () => (await summariesOf()).filter((s) => s.deletedAt),
      setDeleted: (id, at) =>
        exclusive(async () => {
          const existing = (await summariesOf()).find((s) => s.id === id);
          if (!existing) return;
          const { deletedAt: _was, ...rest } = existing;
          await putJson("summaries", id, at ? { ...rest, deletedAt: at } : rest);
        }),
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
          if (options?.when && !options.when(existing)) return false;
          const summary = summarise(doc);
          if (!existing && options?.updatedAt) summary.updatedAt = options.updatedAt;
          const copy = options?.cloud ? createId("c") : existing?.copy;
          if (copy) summary.copy = copy;
          if (options?.by) summary.by = options.by;
          const cloud =
            options?.cloud === undefined
              ? existing?.cloud && {
                  ...existing.cloud,
                  dirtySinceSync: true,
                  changeSeq: (existing.cloud.changeSeq ?? 0) + 1,
                }
              : options.cloud;
          if (cloud) summary.cloud = cloud;
          // Summary first: a crash in between can only cause an extra sync, never a lost edit. The
          // other way round where the summary says that the cloud's changes are in the document:
          // were they not, the next save would take them out of the cloud.
          const steps = [
            () => putJson("summaries", doc.id, summary),
            () => putJson("documents", doc.id, doc),
          ];
          for (const step of options?.cloud ? steps.reverse() : steps) await step();
          return true;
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
          await remove("records", `cloud-bases_${id}`);
          await remove("history", id);
          for (const key of await keys("versions")) {
            if (key.startsWith(versionKey(id, ""))) await remove("versions", key);
          }
          await remove("summaries", id);
          // Its file stays with the person.
          if (!isPhone()) await call("project_file_forget", { project: id });
        }),
    },
    backups: {
      get: (id) => getJson<unknown>("backups", id),
      async put(doc) {
        await exclusive(() => putJson("backups", doc.id, doc));
      },
    },
    versions: createVersionStore({
      readList: async (id) =>
        (await getJson<VersionInfo[]>("history", id)) ??
        listAgain(id, await keys("versions"), (key) => get("versions", key)),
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
    records: {
      collections: async () => collectionsOf(await keys("records")),
      async list(collection) {
        const all = await Promise.all(
          (await keys("records")).map(async (stored) => {
            const key = keyIn(collection, stored);
            const value = key && (await getJson<unknown>("records", stored));
            return key && value !== undefined ? [{ key, value }] : [];
          }),
        );
        return all.flat();
      },
      get: async (collection, key) => getJson<unknown>("records", recordKey(collection, key)),
      async put(collection, key, value) {
        const stored = recordKey(collection, key);
        assertValue(value);
        await exclusive(() => putJson("records", stored, value));
      },
      async remove(collection, key) {
        const stored = recordKey(collection, key);
        await exclusive(() => remove("records", stored));
      },
    },
    beforeClose(ready) {
      // A phone puts Rune away without asking; what is written by then is saved.
      if (isPhone()) return () => {};
      // From the first editor on: a film may still be exported when that one is gone.
      closing ??= getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await leaving.may(`${UNFINISHED} Close anyway?`))) event.preventDefault();
      });
      return leaving.add(ready);
    },
    ...(device()?.updates === false &&
      ["android", "macos"].includes(device()?.system ?? "") && {
        updates: releasePage(call),
      }),
    ...(device()?.updates !== false && {
      updates: {
        current: getVersion,
        check: async () => (await call("update_check")) as string | null,
        async install(onPercent: (percent: number) => void) {
          const percent = new Channel<number>();
          percent.onmessage = onPercent;
          await call("update_fetch", { percent });
          // The installer ends Rune at once.
          if (!(await leaving.may(`${UNFINISHED} Update anyway?`))) return false;
          await call("update_install");
        },
      },
    }),
    ...(!isPhone() && {
      projectFiles: {
        list: async () => (await call("project_file_list")) as Record<string, ProjectFile>,
        choose: async (project: string, name: string) =>
          (await call("project_file_choose", { project, name })) as string | null,
        write: (project: string, file: Blob, version: string, over = false) =>
          writeProjectFile(call, { project, file, version, over }),
        forget: async (project: string) => void (await call("project_file_forget", { project })),
      },
    }),
    ...(localBase() !== null && {
      workspaceFolder: {
        kept: async () => (await call("service_kept")) === true,
        show: async () => void (await call("service_show")),
        backup: async (name, steps) =>
          (await copyWorkspace(call, "service_backup", { name }, steps)) as number | null,
        restore: async (steps) =>
          (await copyWorkspace(call, "service_restore", {}, steps)) === true,
      },
    }),
    files: {
      async save(blob, suggestedName) {
        await saveInPieces(call, blob, hex(suggestedName));
      },
      async open(accept) {
        // Project files can be far larger than one message: the WebView's own picker streams them.
        // On a phone it does so for every file, and offers the photos too.
        if (isPhone() || accept.some((a) => a.startsWith(".rune"))) return openFile(accept);
        const extensions = accept.flatMap((a) =>
          a.split(",").map((part) => part.trim().replace(/^(?:image|font)\//, "")),
        );
        return decodeFile(await call("file_open", { extensions }));
      },
    },
  };
}

/**
 * Next project file the system asked the app to open, or null. A project that is kept in the file is
 * named by its id instead: it is in the library already.
 */
export async function takeOpenedFile(
  call: Call = tauriCall,
): Promise<File | { project: string } | null> {
  const reply = await call("take_opened_files");
  const bytes = new Uint8Array(reply as ArrayBuffer);
  if (bytes[0] === 3) return { project: decoder.decode(bytes.subarray(1)) };
  return decodeFile(reply) ?? receivedFile(call, reply);
}

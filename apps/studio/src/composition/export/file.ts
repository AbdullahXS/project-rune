import type { FileOut } from "@rune/render";
import { isTauri } from "@tauri-apps/api/core";
import { notedFile, type Origin } from "../../exports/save.ts";
import { getPlatform } from "../../platform/index.ts";
import { privateFiles } from "../../platform/private-file.ts";
import { StorageFullError } from "../../platform/types.ts";
import { type FileReply, type FileTask, FOLDER } from "./private.worker.ts";

/** The file an export goes into while it is made. Nothing is left of it when it is thrown away. */
export interface TargetFile extends FileOut {
  /** Resolves when it is where the person wanted it; false when they changed their mind then. */
  finish(type: string): Promise<boolean>;
  discard(): Promise<void>;
  /** Hands a finished file to the browser's downloads once more. */
  again?(): Promise<void>;
}

/** Every platform says a full disk in its own way. */
export const asFull = (error: unknown): unknown =>
  (error as Error)?.name === "QuotaExceededError" || /not enough free space/i.test(String(error))
    ? new StorageFullError()
    : error;

const full = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw asFull(error);
  }
};

/* ── The Windows app: Rust owns the file ────────────────────────────────────── */

export type Call = (
  command: string,
  args?: Record<string, unknown> | Uint8Array,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

const PIECE = 4 * 1024 ** 2;
const hex = (text: string) =>
  [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Null when the person cancels the window that asks where. */
export async function appFile(call: Call, name: string): Promise<TargetFile | null> {
  const none = new Uint8Array(0);
  const id = (await call("save_begin", none, { headers: { "x-name": hex(name) } })) as
    | number
    | null;
  if (id === null) return null;
  let size = 0;
  const send = (data: Uint8Array, more: Record<string, string> = {}) =>
    call("upload_append", data, { headers: { "x-id": String(id), ...more } });
  /** The other side only appends, or changes what is there: a piece may be both. */
  const put = async (data: Uint8Array, position: number) => {
    if (position < size) {
      const over = Math.min(data.length, size - position);
      await send(data.subarray(0, over), { "x-at": String(position) });
      if (over < data.length) await put(data.subarray(over), size);
      return;
    }
    // Room that is filled in at the end.
    while (size < position) {
      const gap = Math.min(PIECE, position - size);
      await send(new Uint8Array(gap));
      size += gap;
    }
    await send(data);
    size += data.length;
  };
  return {
    write: (data, position) =>
      full(async () => {
        for (let at = 0; at < data.length; at += PIECE) {
          await put(data.subarray(at, at + PIECE), position + at);
        }
      }),
    restart: () =>
      full(async () => {
        await send(none, { "x-restart": "1" });
        size = 0;
      }),
    finish: () => full(async () => (await call("save_commit", { id })) !== false),
    discard: async () => void (await call("upload_abort", { id })),
  };
}

/* ── A file the person chose in the browser ─────────────────────────────────── */

interface Writable {
  write(piece: { type: "write"; data: Uint8Array; position: number }): Promise<void>;
  truncate(size: number): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
interface PickedHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<Writable>;
  remove?(): Promise<void>;
}
type Picker = (options: { suggestedName: string }) => Promise<PickedHandle>;

export async function pickedFile(handle: PickedHandle): Promise<TargetFile> {
  const isNew = (await handle.getFile()).size === 0;
  let stream: Promise<Writable> | null = null;
  const open = () => {
    stream ??= handle.createWritable();
    return stream;
  };
  return {
    write: (data, position) =>
      full(async () => (await open()).write({ type: "write", data, position })),
    restart: () => full(async () => (await open()).truncate(0)),
    // The browser moves it into place now, all at once.
    finish: () =>
      full(async () => {
        await (await open()).close();
        return true;
      }),
    async discard() {
      // On a full disk even opening or closing it may have failed; the empty file goes all the same.
      await stream?.then((s) => s.abort()).catch(() => {});
      // The browser made an empty file when it asked. One that was there before stays as it is.
      if (isNew && (await handle.getFile()).size === 0) await handle.remove?.();
    },
  };
}

/* ── The browser's own files, then its downloads ────────────────────────────── */

/** A finished film stays this long, so that a large download is not cut off. */
const KEPT = 60 * 60 * 1000;

const films = async () => (await privateFiles())?.getDirectoryHandle(FOLDER, { create: true });

/** Removes what earlier visits left. A film being written is locked and stays. */
export async function sweepFilms(now = Date.now()): Promise<void> {
  const folder = await films();
  if (!folder) return;
  for await (const [name, handle] of folder as unknown as AsyncIterable<
    [string, FileSystemFileHandle]
  >) {
    try {
      if (now - (await handle.getFile()).lastModified > KEPT) await folder.removeEntry(name);
    } catch {
      // In use in another tab.
    }
  }
}

let made = 0;
async function privateFile(name: string): Promise<TargetFile | null> {
  const folder = await films().catch(() => null);
  if (!folder || typeof Worker === "undefined") return null;
  const worker = new Worker(new URL("./private.worker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, (reply: FileReply) => void>();
  let count = 0;
  worker.onmessage = ({ data }: MessageEvent<FileReply>) => {
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  };
  worker.onerror = (event) => {
    const error = { name: "Error", message: event.message || "The file could not be written" };
    for (const [id, end] of waiting) end({ id, error });
    waiting.clear();
  };
  type Bare = FileTask extends infer T ? (T extends { id: number } ? Omit<T, "id"> : never) : never;
  const ask = (task: Bare) =>
    full(
      () =>
        new Promise<void>((done, fail) => {
          const id = ++count;
          waiting.set(id, ({ error }) =>
            error ? fail(new DOMException(error.message, error.name)) : done(),
          );
          worker.postMessage({ id, ...task } as FileTask);
        }),
    );
  const own = `${Date.now()}-${++made}`;
  try {
    await ask({ do: "open", name: own });
  } catch {
    worker.terminate();
    return null;
  }
  let film: File | null = null;
  const save = async () => {
    if (film) await getPlatform().files.save(film, name);
  };
  return {
    write: (data, position) => ask({ do: "write", data, position }),
    restart: () => ask({ do: "restart" }),
    async finish(type) {
      await ask({ do: "finish" });
      worker.terminate();
      const file = await (await folder.getFileHandle(own)).getFile();
      // A slice of the whole keeps lying on the disk, and carries the right type.
      film = new File([file.slice(0, file.size, type)], name, { type });
      await save();
      return true;
    },
    async discard() {
      await ask({ do: "discard" }).catch(() => {});
      worker.terminate();
    },
    again: save,
  };
}

async function memoryFile(name: string): Promise<TargetFile> {
  const { MemoryOut } = await import("@rune/render");
  const out = new MemoryOut();
  let film: Blob | null = null;
  const save = async () => {
    if (film) await getPlatform().files.save(film, name);
  };
  return {
    write: (data, position) => out.write(data, position),
    restart: () => out.restart(),
    async finish(type) {
      film = out.blob(type);
      await save();
      return true;
    },
    discard: () => out.restart(),
    again: save,
  };
}

const picker = () => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;

/** False where a film stays in memory until it is done, so that a long one may not fit. */
export const canStream = async (): Promise<boolean> =>
  isTauri() || Boolean(picker()) || (await privateFiles()) !== null;

/**
 * Room for a film in the browser's own files, in bytes; null where it goes straight to a place the
 * person picks. A private window keeps those files in memory and so gives much less.
 */
export async function roomLeft(): Promise<number | null> {
  if (isTauri() || picker() || !(await privateFiles())) return null;
  const { quota, usage } = await navigator.storage.estimate();
  return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
}

/**
 * Asks where to save, before the work begins: only a click may open that window in a browser. Null
 * when the person cancels. Browsers that do not ask save to the downloads when it is done.
 * `origin`: what the film is made from, for the list of exports.
 */
export async function chooseFile(name: string, origin: Origin): Promise<TargetFile | null> {
  const file = await place(name);
  return file && notedFile(file, name, origin);
}

async function place(name: string): Promise<TargetFile | null> {
  if (isTauri()) return appFile((await import("../../platform/desktop.ts")).tauriCall, name);
  const pick = picker();
  if (pick) {
    try {
      return await pickedFile(await pick({ suggestedName: name }));
    } catch (error) {
      if ((error as Error).name === "AbortError") return null;
      // Any other failure: the downloads will do.
    }
  }
  return (await privateFile(name)) ?? memoryFile(name);
}

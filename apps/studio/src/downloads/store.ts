/**
 * Where large optional files are kept, by the SHA-256 of their content. It does not know what is in
 * them. In the Windows app the Rust side downloads and holds them (downloads.rs); in a browser a
 * file chosen from disk is kept in a database of its own, so nothing here can touch the projects.
 */
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { type DBSchema, openDB } from "idb";
import type { Sliced } from "../features/zip.ts";
import type { Call } from "../platform/desktop.ts";
import { sha256File } from "../platform/hash.ts";
import { StorageFullError } from "../platform/types.ts";

/** A file that is read in parts, wherever it is. A `Blob` is one. */
export interface PartialFile extends Sliced<PartialFile> {}

export interface Wanted {
  url: string;
  sha256: string;
  bytes: number;
}

export interface Stored {
  sha256: string;
  bytes: number;
  /** False for a download that was not finished. */
  whole: boolean;
}

export interface Watch {
  signal?: AbortSignal;
  onProgress?(bytes: number): void;
}

export interface DownloadStore {
  list(): Promise<Stored[]>;
  /** A kept file, or one that waits for `keep`. */
  open(sha256: string): Promise<PartialFile | null>;
  /**
   * Downloads and checks size and hash; the file then waits for `keep`. A download that was stopped
   * or failed goes on from there. Rejects with the signal's reason when stopped. Missing where a
   * page cannot do this.
   */
  fetch?(file: Wanted, watch?: Watch): Promise<void>;
  /** Takes a file the person chose instead. Missing where `fetch` is there. */
  take?(chosen: Blob, file: Wanted, watch?: Watch): Promise<void>;
  /** From now on the file counts as there. */
  keep(sha256: string): Promise<void>;
  /** Removes a file, finished or not. */
  remove(sha256: string): Promise<void>;
}

/** Longest piece the Rust side hands over at once. */
const PIECE = 16 * 1024 * 1024;

const inWords = (error: unknown): Error =>
  /not enough free space/i.test(String(error)) ? new StorageFullError() : new Error(String(error));

export function createDesktopStore(shelf: string, call: Call = invoke): DownloadStore {
  const part = (sha256: string, from: number, to: number): PartialFile => ({
    size: to - from,
    slice: (a, b) => part(sha256, Math.min(to, from + a), Math.min(to, from + b)),
    async arrayBuffer() {
      const read = async (offset: number) =>
        new Uint8Array(
          (await call("download_read", {
            shelf,
            sha256,
            offset,
            length: Math.min(PIECE, to - offset),
          })) as ArrayBuffer,
        );
      const whole = new Uint8Array(to - from);
      for (let at = from; at < to; ) {
        const piece = await read(at);
        if (piece.length === 0) throw new Error("The file ends too early");
        whole.set(piece, at - from);
        at += piece.length;
      }
      return whole.buffer;
    },
  });
  const list = async () => (await call("download_list", { shelf })) as Stored[];
  return {
    list,
    async open(sha256) {
      const found = (await list()).filter((f) => f.sha256 === sha256);
      const file = found.find((f) => f.whole) ?? found[0];
      return file ? part(sha256, 0, file.bytes) : null;
    },
    async fetch({ url, sha256, bytes }, { signal, onProgress } = {}) {
      signal?.throwIfAborted();
      const progress = new Channel<number>();
      progress.onmessage = (have) => onProgress?.(have);
      const stop = () => void call("download_stop", { sha256 });
      signal?.addEventListener("abort", stop, { once: true });
      try {
        const done = await call("download_fetch", { shelf, address: url, sha256, bytes, progress });
        signal?.throwIfAborted();
        if (!done) throw new Error("The download was stopped");
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        throw inWords(error);
      } finally {
        signal?.removeEventListener("abort", stop);
      }
    },
    keep: async (sha256) => void (await call("download_keep", { shelf, sha256 })),
    remove: async (sha256) => void (await call("download_remove", { shelf, sha256 })),
  };
}

interface DownloadsDB extends DBSchema {
  /** Bytes where the browser cannot store a Blob, as in a private window of Safari. */
  files: { key: [shelf: string, sha256: string]; value: Blob | ArrayBuffer };
}

export function createWebStore(shelf: string, name = "rune-downloads"): DownloadStore {
  let opened: ReturnType<typeof openDB<DownloadsDB>> | undefined;
  const db = () => {
    if (opened) return opened;
    // Opened again after a failure, or when the browser cut the connection of a sleeping tab.
    const forget = () => {
      if (opened === opening) opened = undefined;
    };
    const opening = openDB<DownloadsDB>(name, 1, {
      upgrade: (database) => void database.createObjectStore("files"),
      terminated: forget,
    });
    opening.catch(forget);
    opened = opening;
    return opening;
  };
  const read = async (key: [string, string]) => {
    const found = await (await db()).get("files", key);
    return found instanceof ArrayBuffer ? new Blob([found]) : found;
  };
  /** Checked, and not stored yet: a reload forgets them, so nothing half done stays. */
  const waiting = new Map<string, Blob>();
  return {
    async list() {
      const all = await (await db()).getAllKeys("files");
      const mine = all.filter(([s]) => s === shelf);
      return Promise.all(
        mine.map(async (key) => ({
          sha256: key[1],
          bytes: (await read(key))?.size ?? 0,
          whole: true,
        })),
      );
    },
    async open(sha256) {
      return waiting.get(sha256) ?? (await read([shelf, sha256])) ?? null;
    },
    async take(chosen, { sha256, bytes }, { signal, onProgress } = {}) {
      if (chosen.size !== bytes) throw new Error("This is another file.");
      const found = await sha256File(chosen, {
        ...(signal && { signal }),
        onProgress: (done) => onProgress?.(done),
      });
      if (found !== sha256) throw new Error("This is another file.");
      waiting.set(sha256, chosen);
    },
    async keep(sha256) {
      const file = waiting.get(sha256);
      if (!file) throw new Error("This file was not checked");
      const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
      if (quota !== undefined && usage !== undefined && quota - usage < file.size) {
        throw new StorageFullError();
      }
      const put = async (value: Blob | ArrayBuffer) =>
        void (await (await db()).put("files", value, [shelf, sha256]));
      try {
        await put(file).catch(async (error: Error) => {
          if (error?.name !== "DataCloneError") throw error;
          await put(await file.arrayBuffer());
        });
      } catch (error) {
        throw (error as Error)?.name === "QuotaExceededError" ? new StorageFullError() : error;
      }
      waiting.delete(sha256);
    },
    async remove(sha256) {
      waiting.delete(sha256);
      await (await db()).delete("files", [shelf, sha256]);
    },
  };
}

/** `shelf` is one of those named in downloads.rs. */
export const createDownloadStore = (shelf: string): DownloadStore =>
  isTauri() ? createDesktopStore(shelf) : createWebStore(shelf);

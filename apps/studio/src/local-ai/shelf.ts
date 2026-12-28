/**
 * The model files on this computer, in the browser's own file area (which the Windows app has
 * too). Named by their hash, so a file cannot pass for another. Never part of a project.
 */
import { LocalAiError, MODELS, type Model, type ModelFile, type ModelShelf } from "@rune/local-ai";

const FOLDER = "models";

/** What `navigator.storage.getDirectory()` answers with, as far as it is used here. */
export type Root = Pick<FileSystemDirectoryHandle, "getDirectoryHandle">;

/** The release with the model files, by the names in the list. */
export const MODEL_RELEASE =
  "https://github.com/AbdullahXS/project-rune/releases/download/models-1/";

interface Watch {
  signal?: AbortSignal;
  onProgress?(bytes: number): void;
}
interface Wanted {
  url: string;
  sha256: string;
  bytes: number;
}
/** The content packs' store of large files (downloads/store.ts), as far as it is used here. */
export interface Downloads {
  list(): Promise<{ sha256: string; bytes: number; whole: boolean }[]>;
  open(sha256: string): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  fetch?(file: Wanted, watch?: Watch): Promise<void>;
  take?(chosen: Blob, file: Wanted, watch?: Watch): Promise<void>;
  keep(sha256: string): Promise<void>;
  remove(sha256: string): Promise<void>;
}

export interface Store extends ModelShelf {
  has(model: Model): Promise<boolean>;
  /**
   * Keeps every chosen file that belongs to a model, whatever its name. Answers with the models
   * that are complete now, and the names of files that belong to none.
   */
  add(files: readonly Blob[]): Promise<{ ready: Model[]; unknown: string[] }>;
  /** Downloads what is missing of a model. Not there where this copy of Rune cannot download. */
  fetch?(
    model: Model,
    watch: { signal: AbortSignal; onProgress(bytes: number): void },
  ): Promise<void>;
  remove(model: Model): Promise<void>;
  onChange(listener: () => void): () => void;
}

const all: readonly Model[] = MODELS;
const known = new Map(all.flatMap((m) => m.files.map((f) => [f.sha256, f] as const)));
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

export function createStore(root: () => Promise<Root>): Store {
  const listeners = new Set<() => void>();
  const folder = async (create: boolean) =>
    (await root()).getDirectoryHandle(FOLDER, { create }).catch((error: unknown) => {
      if (create) throw error;
      return null;
    });
  const get = async (file: ModelFile): Promise<Blob | null> => {
    try {
      const handle = await (await folder(false))?.getFileHandle(file.sha256);
      return (await handle?.getFile()) ?? null;
    } catch {
      return null;
    }
  };
  const has = async (model: Model) => {
    for (const file of model.files) if ((await get(file))?.size !== file.bytes) return false;
    return true;
  };
  const keep = async (blob: Blob): Promise<boolean> => {
    // Only a file of a size on the list is read at all.
    if (![...known.values()].some((f) => f.bytes === blob.size)) return false;
    const bytes = await blob.arrayBuffer();
    const file = known.get(hex(await crypto.subtle.digest("SHA-256", bytes)));
    if (!file) return false;
    const directory = (await folder(true)) as FileSystemDirectoryHandle;
    const handle = await directory.getFileHandle(file.sha256, { create: true });
    // Written beside the real file and put in its place when closed, so a crash leaves no half.
    const writer = await handle.createWritable();
    try {
      await writer.write(bytes);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => {});
      await directory.removeEntry(file.sha256).catch(() => {});
      if (error instanceof DOMException && error.name === "QuotaExceededError") {
        throw new LocalAiError("failed", "There is not enough free space for this model.");
      }
      throw error;
    }
    return true;
  };
  const tell = () => {
    for (const listener of listeners) listener();
  };
  return {
    get,
    has,
    async add(files) {
      const before = new Set<string>();
      for (const m of all) if (await has(m)) before.add(m.id);
      const unknown: string[] = [];
      try {
        for (const file of files) {
          if (!(await keep(file))) unknown.push(file instanceof File ? file.name : "This file");
        }
      } finally {
        tell();
      }
      const ready: Model[] = [];
      for (const m of all) if (!before.has(m.id) && (await has(m))) ready.push(m);
      return { ready, unknown };
    },
    async remove(model) {
      const directory = await folder(false);
      for (const file of model.files) {
        await directory?.removeEntry(file.sha256).catch(() => {});
      }
      tell();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The same shelf on top of the store the content packs use, which can download in the Windows app. */
export function createDownloadShelf(downloads: Downloads): Store {
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const wanted = (file: ModelFile): Wanted => ({
    url: MODEL_RELEASE + file.name,
    sha256: file.sha256,
    bytes: file.bytes,
  });
  const whole = async () =>
    new Set((await downloads.list()).filter((f) => f.whole).map((f) => f.sha256));
  const has = async (model: Model) => {
    const here = await whole();
    return model.files.every((f) => here.has(f.sha256));
  };
  const take = async (blob: Blob) => {
    for (const file of known.values()) {
      if (file.bytes !== blob.size || !downloads.take) continue;
      try {
        await downloads.take(blob, wanted(file));
      } catch {
        continue;
      }
      await downloads.keep(file.sha256);
      return true;
    }
    return false;
  };
  const { fetch } = downloads;
  return {
    has,
    async get(file) {
      if (!(await whole()).has(file.sha256)) return null;
      const found = await downloads.open(file.sha256);
      return found && (found instanceof Blob ? found : new Blob([await found.arrayBuffer()]));
    },
    async add(files) {
      const before = await whole();
      const unknown: string[] = [];
      try {
        for (const file of files) {
          if (!(await take(file))) unknown.push(file instanceof File ? file.name : "This file");
        }
      } finally {
        tell();
      }
      const now = await whole();
      const complete = (m: Model, here: Set<string>) => m.files.every((f) => here.has(f.sha256));
      return { ready: all.filter((m) => complete(m, now) && !complete(m, before)), unknown };
    },
    ...(fetch && {
      async fetch(model, { signal, onProgress }) {
        const here = await whole();
        let done = 0;
        try {
          for (const file of model.files) {
            if (!here.has(file.sha256)) {
              await fetch.call(downloads, wanted(file), {
                signal,
                onProgress: (n) => onProgress(done + n),
              });
              await downloads.keep(file.sha256);
            }
            done += file.bytes;
            onProgress(done);
          }
        } catch (error) {
          // The store's errors are written for people.
          if (signal.aborted) throw error;
          throw new LocalAiError("failed", error instanceof Error ? error.message : undefined);
        } finally {
          tell();
        }
      },
    }),
    async remove(model) {
      for (const file of model.files) await downloads.remove(file.sha256);
      tell();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const own = createStore(async () => {
  if (!navigator.storage?.getDirectory) throw new LocalAiError("unsupported");
  return navigator.storage.getDirectory();
});

let current: Store = own;
export const store = (): Store => current;
/** For the lead: `connectDownloads(createDownloadStore("models"))`, once, before the first use. */
export const connectDownloads = (downloads: Downloads): void => {
  current = createDownloadShelf(downloads);
};

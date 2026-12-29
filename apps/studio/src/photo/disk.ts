/** The file in the browser's own area that takes what memory has no room for. */
import type { Store } from "@rune/raster";

const FOLDER = "photo-tiles";
const MB = 1024 * 1024;
interface Handle {
  write(bytes: Uint8Array, o: { at: number }): number;
  read(into: Uint8Array, o: { at: number }): number;
}

const folder = async (create: boolean) =>
  (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create });

/** Removes the files of photo editors that are closed. One that is open holds on to its own. */
export async function sweep(): Promise<void> {
  try {
    const dir = await folder(false);
    const names: string[] = [];
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      names.push(name);
    for (const name of names) await dir.removeEntry(name).catch(() => {});
  } catch {
    // There is no such folder, or no such area in this browser.
  }
}

/** Only in a worker. Null: this browser has none, or there is too little space. */
export async function openStore(): Promise<Store | null> {
  try {
    await sweep();
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    // Projects are kept in the same space and come first.
    const limit = Math.min(16_384 * MB, Math.floor((quota - usage) * 0.3));
    if (limit < 256 * MB) return null;
    const file = await (await folder(true)).getFileHandle(crypto.randomUUID(), { create: true });
    const open = (file as unknown as { createSyncAccessHandle?(): Promise<Handle> })
      .createSyncAccessHandle;
    if (!open) return null;
    const handle = await open.call(file);
    const whole = (many: number, wanted: number) => {
      if (many !== wanted) throw new Error("The disk is full.");
    };
    return {
      limit,
      write: (bytes, at) => whole(handle.write(bytes, { at }), bytes.length),
      read: (into, at) => whole(handle.read(into, { at }), into.length),
    };
  } catch {
    return null;
  }
}

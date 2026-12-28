// @vitest-environment node
import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import type { Call } from "../platform/desktop.ts";
import { sha256Hex } from "../platform/hash.ts";
import { StorageFullError } from "../platform/types.ts";
import { createInstaller } from "./installer.ts";
import { createDesktopStore, createWebStore, type DownloadStore, type Wanted } from "./store.ts";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = (_: number) => {};
  },
  invoke: async () => {},
  isTauri: () => false,
}));

const content = Uint8Array.from({ length: 5000 }, (_, i) => i % 251);
const wanted: Wanted = {
  url: "https://github.com/AbdullahXS/project-rune/releases/download/packs/a",
  sha256: await sha256Hex(content),
  bytes: content.length,
};

/** The Rust commands in memory. `gate` lets a test hold a download half way. */
function fakeRust() {
  const files = new Map<string, { bytes: Uint8Array; whole: boolean }>();
  let stopped = false;
  const rust = {
    files,
    from: [] as number[],
    fails: "",
    gate: undefined as Promise<void> | undefined,
    call: (async (command, args) => {
      const a = args as unknown as {
        sha256: string;
        offset: number;
        length: number;
        progress: { onmessage(n: number): void };
      };
      switch (command) {
        case "download_list":
          return [...files].map(([sha256, f]) => ({
            sha256,
            bytes: f.bytes.length,
            whole: f.whole,
          }));
        case "download_fetch": {
          stopped = false;
          const have = files.get(a.sha256)?.bytes.length ?? 0;
          rust.from.push(have);
          const { progress } = a;
          files.set(a.sha256, { bytes: content.slice(0, Math.max(have, 2000)), whole: false });
          progress.onmessage(Math.max(have, 2000));
          await rust.gate;
          if (stopped) return false;
          if (rust.fails) throw rust.fails;
          files.set(a.sha256, { bytes: content, whole: false });
          progress.onmessage(content.length);
          return true;
        }
        case "download_stop":
          stopped = true;
          return;
        case "download_read":
          return files.get(a.sha256)?.bytes.slice(a.offset, a.offset + a.length).buffer;
        case "download_keep":
          (files.get(a.sha256) as { whole: boolean }).whole = true;
          return;
        case "download_remove":
          files.delete(a.sha256);
      }
    }) as Call,
  };
  return rust;
}

let n = 0;
const web = () => createWebStore("packs", `downloads-${++n}`);

describe("the stores", () => {
  const stores: [string, () => DownloadStore, (s: DownloadStore) => Promise<void>][] = [
    ["web", web, (s) => s.take!(new Blob([content]), wanted)],
    ["desktop", () => createDesktopStore("packs", fakeRust().call), (s) => s.fetch!(wanted)],
  ];
  it.each(stores)("%s keeps, reads in parts and removes", async (_name, create, bring) => {
    const store = create();
    expect(await store.list()).toEqual([]);
    await bring(store);
    await store.keep(wanted.sha256);
    expect(await store.list()).toEqual([{ sha256: wanted.sha256, bytes: 5000, whole: true }]);
    const file = (await store.open(wanted.sha256))!;
    const part = file.slice(1000, 3000).slice(10, 20);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(content.slice(1010, 1020));
    await store.remove(wanted.sha256);
    expect(await store.open(wanted.sha256)).toBeNull();
  });

  it("refuses a chosen file that is another one", async () => {
    const other = content.slice();
    other[7]! ^= 1;
    await expect(web().take!(new Blob([other]), wanted)).rejects.toThrow("another file");
    await expect(web().take!(new Blob(["x"]), wanted)).rejects.toThrow("another file");
  });
});

describe("the installer", () => {
  it("installs only what passes the check, and leaves nothing of what does not", async () => {
    const rust = fakeRust();
    const seen: string[] = [];
    const installer = createInstaller(createDesktopStore("packs", rust.call), async (file) => {
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(content);
      if (seen.length === 0) {
        seen.push("refused");
        throw new Error("Not a pack.");
      }
    });
    expect(await installer.add(wanted)).toBe(false);
    expect(installer.states().get(wanted.sha256)).toEqual({
      at: "paused",
      bytes: 0,
      problem: "Not a pack.",
    });
    expect(rust.files.size).toBe(0);
    expect(await installer.add(wanted)).toBe(true);
    expect(installer.states().get(wanted.sha256)).toEqual({ at: "ready" });
    await installer.remove(wanted.sha256);
    expect(installer.states().size).toBe(0);
    expect(rust.files.size).toBe(0);
  });

  it("pauses, is still paused after a restart, and goes on from there", async () => {
    const rust = fakeRust();
    let open = () => {};
    rust.gate = new Promise((done) => {
      open = done;
    });
    const make = () => createInstaller(createDesktopStore("packs", rust.call), async () => {});
    const first = make();
    const adding = first.add(wanted);
    await vi.waitFor(() =>
      expect(first.states().get(wanted.sha256)).toEqual({ at: "loading", bytes: 2000 }),
    );
    first.pause(wanted.sha256);
    open();
    expect(await adding).toBe(false);
    expect(first.states().get(wanted.sha256)).toEqual({ at: "paused", bytes: 2000 });

    const second = make();
    await second.refresh();
    expect(second.states().get(wanted.sha256)).toEqual({ at: "paused", bytes: 2000 });
    expect(await second.add(wanted)).toBe(true);
    expect(rust.from).toEqual([0, 2000]);
  });

  it("says what went wrong and keeps the part that came", async () => {
    const rust = fakeRust();
    rust.fails = "There is not enough free space on this device to store this file.";
    const installer = createInstaller(createDesktopStore("packs", rust.call), async () => {});
    await installer.add(wanted);
    expect(installer.states().get(wanted.sha256)).toEqual({
      at: "paused",
      bytes: 2000,
      problem: new StorageFullError().message,
    });
  });
});

import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { type Call, createDesktopPlatform } from "./desktop.ts";
import type { PlatformAdapter } from "./types.ts";
import { createWebPlatform } from "./web.ts";

/** The few Rust commands that records need, with the same wire format and allowed keys. */
function fakeRust(): Call {
  const store = new Map<string, Uint8Array>();
  return async (command, args, options) => {
    const a = (args ?? {}) as Record<string, string>;
    const h = options?.headers ?? {};
    const name = (collection = "", key = "") => {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(key)) throw new Error("bad key");
      return `${collection}/${key}`;
    };
    if (command === "store_put")
      return void store.set(name(h["x-collection"], h["x-key"]), (args as Uint8Array).slice());
    if (command === "store_delete") return void store.delete(name(a.collection, a.key));
    if (command === "store_get") {
      const found = store.get(name(a.collection, a.key));
      return new Uint8Array(found ? [1, ...found] : [0]).buffer;
    }
    if (command === "store_keys")
      return [...store.keys()].flatMap((k) =>
        k.startsWith(`${a.collection}/`) ? [k.slice(k.indexOf("/") + 1)] : [],
      );
    if (command === "media_size") return null;
    throw new Error(`unexpected ${command}`);
  };
}

let counter = 0;
const adapters: [string, () => PlatformAdapter][] = [
  ["web", () => createWebPlatform(`records-${++counter}`)],
  ["desktop", () => createDesktopPlatform(fakeRust())],
];

describe.each(adapters)("records on %s", (_name, make) => {
  it("are kept by collection and key", async () => {
    const { records } = make();
    expect(await records.list("presets")).toEqual([]);
    await records.put("presets", "b", { name: "Soft" });
    await records.put("presets", "a", [1, 2]);
    await records.put("presets-old", "a", "other");
    await records.put("presets", "b", { name: "Softer" });
    const all = await records.list("presets");
    expect(all.sort((x, y) => x.key.localeCompare(y.key))).toEqual([
      { key: "a", value: [1, 2] },
      { key: "b", value: { name: "Softer" } },
    ]);
    expect(await records.get("presets-old", "a")).toBe("other");
    await records.remove("presets", "a");
    expect(await records.get("presets", "a")).toBeUndefined();
    expect(await records.list("presets")).toHaveLength(1);
  });

  it("take a file's hash as key, and no path", async () => {
    const { records } = make();
    await records.put("a".repeat(30), "f".repeat(64), true);
    expect(await records.get("a".repeat(30), "f".repeat(64))).toBe(true);
    for (const [collection, key] of [
      ["Mine", "a"],
      ["my_assets", "a"],
      ["mine", ""],
      ["mine", "../a"],
      ["mine", "f".repeat(65)],
    ] as const) {
      await expect(records.put(collection, key, 1)).rejects.toThrow();
    }
  });

  it("say which collections there are", async () => {
    const { records } = make();
    expect(await records.collections()).toEqual([]);
    await records.put("presets", "a_b", 1);
    await records.put("presets", "c", 1);
    await records.put("my-assets", "a", 1);
    expect((await records.collections()).sort()).toEqual(["my-assets", "presets"]);
    await records.remove("my-assets", "a");
    expect(await records.collections()).toEqual(["presets"]);
  });

  it("keep the files they name", async () => {
    const { records, blobs } = make();
    const kept = await blobs.put(new Uint8Array([1]), "image/png");
    const other = await blobs.put(new Uint8Array([2]), "image/png");
    await records.put("my-assets", "x", { files: [{ sha256: kept.sha256 }] });
    expect((await blobs.collectGarbage()).removed).toBe(1);
    expect(await blobs.has(kept.sha256)).toBe(true);
    expect(await blobs.has(other.sha256)).toBe(false);
    await records.remove("my-assets", "x");
    expect((await blobs.collectGarbage()).removed).toBe(1);
  });
});

it("come to a database of an earlier Rune without touching what is in it", async () => {
  const name = "records-upgrade";
  const old = await openDB(name, 5, {
    upgrade(db) {
      db.createObjectStore("documents");
      db.createObjectStore("summaries", { keyPath: "id" });
      db.createObjectStore("kits", { keyPath: "id" });
      db.createObjectStore("blobs", { keyPath: "sha256" });
      db.createObjectStore("backups");
      db.createObjectStore("history");
      db.createObjectStore("versions");
    },
  });
  await old.put("documents", { id: "d_1" }, "d_1");
  old.close();
  const p = createWebPlatform(name);
  await p.records.put("mine", "a", 1);
  expect(await p.records.get("mine", "a")).toBe(1);
  expect(await p.projects.get("d_1")).toEqual({ id: "d_1" });
});

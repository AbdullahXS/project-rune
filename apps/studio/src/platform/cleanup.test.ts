// @vitest-environment node
import "fake-indexeddb/auto";
import { createDocument } from "@rune/document";
import { openDB } from "idb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Call, createDesktopPlatform } from "./desktop.ts";
import type { PlatformAdapter } from "./types.ts";
import { createWebPlatform } from "./web.ts";

interface Store {
  platform: PlatformAdapter;
  /** Leaves in the store what a crash or a bad disk leaves. */
  damage(collection: string, key: string, how: "cut" | "empty" | "throws"): Promise<void>;
  /** Runs once, as soon as the clean-up has begun to read. */
  during(work: () => void): void;
}

function desktop(): Store {
  const store = new Map<string, Uint8Array>();
  const bad = new Map<string, "empty" | "throws">();
  let work: (() => void) | undefined;
  const call: Call = async (command, args, options) => {
    const a = (args ?? {}) as Record<string, string>;
    const h = options?.headers ?? {};
    const name = `${a.collection}/${a.key}`;
    if (command === "store_put")
      return void store.set(`${h["x-collection"]}/${h["x-key"]}`, (args as Uint8Array).slice());
    if (command === "store_delete") return void store.delete(name);
    if (command === "store_get") {
      if (bad.get(name) === "throws") throw new Error("The disk could not be read");
      const found = bad.has(name) ? undefined : store.get(name);
      return new Uint8Array(found ? [1, ...found] : [0]).buffer;
    }
    if (command === "store_keys") {
      const now = work;
      work = undefined;
      now?.();
      return [...store.keys()].flatMap((k) =>
        k.startsWith(`${a.collection}/`) ? [k.slice(k.indexOf("/") + 1)] : [],
      );
    }
    if (command === "media_size") return store.get(`media/${a.key}`)?.length ?? null;
    throw new Error(`unexpected ${command}`);
  };
  return {
    platform: createDesktopPlatform(call),
    async damage(collection, key, how) {
      const name = `${collection}/${key}`;
      const whole = store.get(name) as Uint8Array;
      if (how === "cut") store.set(name, whole.slice(0, 20));
      else bad.set(name, how);
    },
    during(next) {
      work = next;
    },
  };
}

let counter = 0;
function web(): Store {
  const name = `cleanup-${++counter}`;
  return {
    platform: createWebPlatform(name),
    async damage(collection, key, how) {
      const database = await openDB(name);
      if (how === "throws") {
        const { get, getAll } = IDBObjectStore.prototype;
        const fail = () => {
          throw new DOMException("The value could not be read", "DataError");
        };
        vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (
          this: IDBObjectStore,
          k,
        ) {
          return this.name === collection && k === key ? fail() : get.call(this, k);
        });
        vi.spyOn(IDBObjectStore.prototype, "getAll").mockImplementation(function (
          this: IDBObjectStore,
        ) {
          return this.name === collection ? fail() : getAll.call(this);
        });
      } else {
        const inline = database.transaction(collection).store.keyPath !== null;
        const value = how === "cut" ? "{" : undefined;
        if (!inline) await database.put(collection, value, key);
      }
      database.close();
    },
    during(next) {
      const { getAllKeys } = IDBObjectStore.prototype;
      vi.spyOn(IDBObjectStore.prototype, "getAllKeys").mockImplementationOnce(function (
        this: IDBObjectStore,
      ) {
        next();
        return getAllKeys.call(this);
      });
    },
  };
}

afterEach(() => void vi.restoreAllMocks());

describe.each([
  ["web", web],
  ["desktop", desktop],
])("clean-up on %s", (_name, make) => {
  /** A project whose picture is named near its end, and one file that nobody names. */
  const filled = async () => {
    const made = make();
    const { blobs, projects } = made.platform;
    const used = await blobs.put(new Uint8Array([1]), "image/png");
    const unused = await blobs.put(new Uint8Array([2]), "image/png");
    const doc = createDocument({ name: "One" });
    const whole = { ...doc, meta: { ...doc.meta, name: used.sha256 } };
    return { ...made, blobs, projects, used, unused, doc: whole };
  };

  it("removes what nobody names, and lists what is there", async () => {
    const { blobs, projects, doc, used, unused } = await filled();
    await projects.put(doc);
    expect((await blobs.keys()).sort()).toEqual([used.sha256, unused.sha256].sort());
    expect(await blobs.collectGarbage()).toEqual({ removed: 1, unreadable: [] });
    expect(await blobs.keys()).toEqual([used.sha256]);
  });

  it.each(["cut", "empty", "throws"] as const)(
    "removes nothing beside a project, a backup or a record that is %s",
    async (how) => {
      for (const collection of ["documents", "backups", "records"] as const) {
        const { platform, blobs, damage, doc } = await filled();
        if (collection === "documents") await platform.projects.put(doc);
        else if (collection === "backups") await platform.backups.put(doc);
        else await platform.records.put("templates", "a", doc);
        const key = collection === "records" ? "templates_a" : doc.id;
        // A record may be any value, so on the web only a missing one is damage.
        const cut = collection === "records" && how === "cut" && make === web;
        await damage(collection, key, cut ? "empty" : how);
        const result = await blobs.collectGarbage();
        expect(result).toEqual({ removed: 0, unreadable: [`${collection}/${key}`] });
        expect(await blobs.unreadable()).toEqual(result.unreadable);
        expect(await blobs.keys()).toHaveLength(2);
        vi.restoreAllMocks();
      }
    },
  );

  it("keeps a file that is added while it runs, new or stored before", async () => {
    const { blobs, projects, during, doc, unused } = await filled();
    await projects.put(doc);
    let adding: Promise<unknown> | undefined;
    during(() => {
      adding = Promise.all([
        blobs.put(new Uint8Array([2]), "image/png"),
        blobs.put(new Uint8Array([3]), "image/png"),
      ]);
    });
    await blobs.collectGarbage();
    await adding;
    expect(await blobs.has(unused.sha256)).toBe(true);
    expect(await blobs.keys()).toHaveLength(3);
  });

  describe("files that an automatic version only lists", () => {
    /** A project with one automatic version that lists both files, and what was found about it. */
    const listed = async () => {
      const made = await filled();
      const { versions } = made.platform;
      await made.projects.put(made.doc);
      const asset = { storage: { sha256: made.unused.sha256 } };
      const assets = { a_1: asset, a_2: { x: made.used.sha256 } };
      const then = { ...made.doc, assets } as unknown as typeof made.doc;
      const { id } = await versions.add(then, { reason: "auto" });
      const found = new Map([[id, new Set([made.unused.sha256])]]);
      return { ...made, versions, then, id, found };
    };
    const left = ({ blobs, unused }: Awaited<ReturnType<typeof listed>>) =>
      blobs.has(unused.sha256);

    it("stay without being told so, as before", async () => {
      const all = await listed();
      expect((await all.blobs.collectGarbage()).removed).toBe(0);
      expect((await all.blobs.collectGarbage([], new Map())).removed).toBe(0);
      expect(await left(all)).toBe(true);
    });
    it("go when they were found unused there, and nothing else goes", async () => {
      const all = await listed();
      expect(await all.blobs.collectGarbage([], all.found)).toEqual({ removed: 1, unreadable: [] });
      expect(await all.blobs.keys()).toEqual([all.used.sha256]);
      // The version itself stays as it was.
      expect(await all.versions.get(all.doc.id, all.id)).toEqual(all.then);
    });
    it("stay when the version was named meanwhile", async () => {
      const all = await listed();
      await all.versions.rename(all.doc.id, all.id, "Approved");
      expect((await all.blobs.collectGarbage([], all.found)).removed).toBe(0);
      expect(await left(all)).toBe(true);
    });
    it("stay when another version was added meanwhile", async () => {
      for (const reason of ["auto", "restore", "manual"] as const) {
        const all = await listed();
        await all.versions.add(all.then, { reason });
        expect((await all.blobs.collectGarbage([], all.found)).removed).toBe(0);
        expect(await left(all)).toBe(true);
      }
    });
    it("stay when a project, a record or the caller names them", async () => {
      const all = await listed();
      expect((await all.blobs.collectGarbage([all.unused.sha256], all.found)).removed).toBe(0);
      await all.platform.records.put("templates", "a", { file: all.unused.sha256 });
      expect((await all.blobs.collectGarbage([], all.found)).removed).toBe(0);
    });
  });

  it("refuses a record without a value", async () => {
    await expect(make().platform.records.put("mine", "a", undefined)).rejects.toThrow("value");
  });
});

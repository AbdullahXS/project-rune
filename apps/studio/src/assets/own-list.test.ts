import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOwnList } from "./own-list.ts";

const store = new Map<string, unknown>();
let full = false;
const records = {
  collections: async () => ["own-brushes"],
  list: async () => [...store].map(([key, value]) => ({ key, value })),
  get: async (_: string, key: string) => store.get(key),
  put: async (_: string, key: string, value: unknown) => {
    if (full) throw new Error("full");
    store.set(key, value);
  },
  remove: async (_: string, key: string) => void store.delete(key),
};
const make = () =>
  createOwnList<{ name: string }>({
    collection: "own-brushes",
    old: "rune.test.brushes",
    parse: (raw) => (typeof (raw as { name?: unknown }).name === "string" ? (raw as never) : null),
    platform: () => ({ records }) as never,
  });

beforeEach(() => {
  store.clear();
  full = false;
});
afterEach(() => localStorage.clear());

describe("own lists", () => {
  it("brings the old list over once and then drops it", async () => {
    localStorage.setItem("rune.test.brushes", JSON.stringify([{ name: "Ink" }, { name: "Chalk" }]));
    expect((await make().load()).map((i) => i.value.name)).toEqual(["Ink", "Chalk"]);
    expect(localStorage.getItem("rune.test.brushes")).toBeNull();
    expect(await make().load()).toHaveLength(2);
  });

  it("keeps the old list when it cannot be stored, and doubles nothing later", async () => {
    localStorage.setItem("rune.test.brushes", JSON.stringify([{ name: "Ink" }]));
    full = true;
    await expect(make().load()).rejects.toThrow("full");
    expect(localStorage.getItem("rune.test.brushes")).not.toBeNull();
    full = false;
    expect(await make().load()).toHaveLength(1);
  });

  it("leaves what it does not know in the store and out of the list", async () => {
    store.set("later", { shape: 3 });
    const list = make();
    expect(await list.load()).toEqual([]);
    expect(store.has("later")).toBe(true);
  });

  it("adds, changes and removes, and tells who listens", async () => {
    const list = make();
    let told = 0;
    list.subscribe(() => told++);
    const id = await list.put({ name: "Ink" });
    await list.put({ name: "Black ink" }, id);
    expect(list.all()).toEqual([{ id, value: { name: "Black ink" } }]);
    await list.remove(id);
    expect(list.all()).toEqual([]);
    expect(store.size).toBe(0);
    expect(told).toBe(4);
  });

  it("shows nothing it could not store", async () => {
    const list = make();
    await list.load();
    full = true;
    await expect(list.put({ name: "Ink" })).rejects.toThrow("full");
    expect(list.all()).toEqual([]);
  });
});

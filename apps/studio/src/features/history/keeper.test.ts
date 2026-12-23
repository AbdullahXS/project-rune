import { createDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import type { VersionInfo, VersionStore } from "../../platform/types.ts";
import { createKeeper, EVERY, outgrown } from "./keeper.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const version = (hoursAgo: number, over: Partial<VersionInfo> = {}): VersionInfo => ({
  id: `v${hoursAgo}`,
  at: new Date(NOW - hoursAgo * HOUR).toISOString(),
  label: "",
  reason: "auto",
  pages: 1,
  size: 1,
  files: [],
  ...over,
});

describe("which versions are kept", () => {
  it("keeps the last day whole, then one a day, then one a week", () => {
    // Two of one day, three days in one old week.
    const all = [1, 2, 3, 26, 28, 24 * 62, 24 * 63, 24 * 64].map((h) => version(h));
    expect(outgrown(all, NOW)).toEqual(["v28", `v${24 * 63}`, `v${24 * 64}`]);
  });

  it("never drops what a person named or what a restore replaced", () => {
    const all = [version(50), version(51, { label: "Sent" }), version(52, { reason: "restore" })];
    expect(outgrown(all, NOW)).toEqual([]);
  });
});

function memory(): VersionStore {
  let list: VersionInfo[] = [];
  const docs = new Map<string, unknown>();
  return {
    list: async () => list,
    get: async (_, id) => docs.get(id),
    add: async (doc, { reason, at = "", label = "" }) => {
      const info = version(0, { id: `n${docs.size}`, at, reason, label });
      docs.set(info.id, doc);
      list = [info, ...list];
      return info;
    },
    rename: async () => {},
    remove: async (_, ids) => {
      list = list.filter((v) => !ids.includes(v.id));
    },
  };
}

describe("automatic versions", () => {
  it("keeps one at opening and one for every ten minutes of work", async () => {
    let time = NOW;
    const store = memory();
    const keeper = createKeeper(store, () => time);
    const doc = createDocument({ name: "One" });
    await keeper.opened(doc);
    await keeper.saved({ ...doc, meta: { ...doc.meta, name: "Two" } });
    expect(await store.list(doc.id)).toHaveLength(1);
    time += EVERY;
    await keeper.saved({ ...doc, meta: { ...doc.meta, name: "Three" } });
    expect(await store.list(doc.id)).toHaveLength(2);
  });

  it("adds nothing when a project is only opened again", async () => {
    const store = memory();
    const doc = createDocument({ name: "One" });
    await createKeeper(store).opened(doc);
    await createKeeper(store).opened(structuredClone(doc));
    expect(await store.list(doc.id)).toHaveLength(1);
  });
});

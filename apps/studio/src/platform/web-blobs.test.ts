import "fake-indexeddb/auto";
import { createDocument } from "@rune/document";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./hash.ts";
import { createWebPlatform, DB_VERSION } from "./web.ts";

const bytes = (...n: number[]) => new Uint8Array(n);
let dbCounter = 0;
const fresh = () => `blobs-test-${++dbCounter}`;

describe("blob store", () => {
  it("stores content once, addressed by its hash", async () => {
    const p = createWebPlatform(fresh());
    const a = await p.blobs.put(bytes(1, 2, 3), "image/png");
    const b = await p.blobs.put(bytes(1, 2, 3), "image/png");
    expect(a.sha256).toBe(await sha256Hex(bytes(1, 2, 3)));
    expect(b.sha256).toBe(a.sha256);
    expect(await p.blobs.has(a.sha256)).toBe(true);
    expect([...((await p.blobs.get(a.sha256))?.bytes ?? [])]).toEqual([1, 2, 3]);
    expect(await p.blobs.get("0".repeat(64))).toBeUndefined();
  });

  it("collects only blobs no stored project or keep list mentions", async () => {
    const p = createWebPlatform(fresh());
    const used = await p.blobs.put(bytes(1), "image/png");
    const kept = await p.blobs.put(bytes(2), "image/png");
    const unused = await p.blobs.put(bytes(3), "image/png");
    const doc = createDocument({ name: "x" });
    await p.projects.put({ ...doc, meta: { ...doc.meta, name: used.sha256 } });
    expect((await p.blobs.collectGarbage([kept.sha256])).removed).toBe(1);
    expect(await p.blobs.has(used.sha256)).toBe(true);
    expect(await p.blobs.has(kept.sha256)).toBe(true);
    expect(await p.blobs.has(unused.sha256)).toBe(false);
  });

  it("keeps an earlier version and its files until the project is deleted", async () => {
    const p = createWebPlatform(fresh());
    const old = await p.blobs.put(bytes(7), "image/png");
    const doc = createDocument({ name: "x" });
    const earlier = { ...doc, meta: { ...doc.meta, name: old.sha256 } };
    await p.backups.put(earlier);
    await p.projects.put(doc);
    expect(await p.backups.get(doc.id)).toEqual(earlier);
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    await p.projects.remove(doc.id);
    expect(await p.backups.get(doc.id)).toBeUndefined();
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
  });

  it("collects nothing while an editor is open", async () => {
    const p = createWebPlatform(fresh());
    const blob = await p.blobs.put(bytes(9), "image/png");
    const release = p.blobs.holdForEditor();
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    release();
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
    expect(await p.blobs.has(blob.sha256)).toBe(false);
  });

  it("upgrades a version 2 database without losing data", async () => {
    const name = fresh();
    const doc = createDocument({ name: "Old project" });
    const v2 = await openDB(name, 2, {
      upgrade(db) {
        db.createObjectStore("documents");
        db.createObjectStore("summaries", { keyPath: "id" });
        db.createObjectStore("kits", { keyPath: "id" });
      },
    });
    await v2.put("documents", doc, doc.id);
    await v2.put("summaries", { id: doc.id, name: "Old project", updatedAt: "2026-01-01" });
    await v2.put("kits", { id: "k1", name: "Kit", updatedAt: "2026-01-01" });
    v2.close();

    const p = createWebPlatform(name);
    expect(await p.projects.get(doc.id)).toEqual(doc);
    expect((await p.projects.list()).map((s) => s.name)).toEqual(["Old project"]);
    expect((await p.kits.list()).map((k) => k.name)).toEqual(["Kit"]);
    await p.blobs.put(bytes(1), "image/png");
    const after = await openDB(name);
    expect(after.version).toBe(DB_VERSION);
    after.close();
  });
});

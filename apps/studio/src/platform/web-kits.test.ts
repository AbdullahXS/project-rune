import { createDocument, sequentialIds, VisualDNASchema } from "@rune/document";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import type { BrandKit } from "./types.ts";
import { createWebPlatform, DB_VERSION } from "./web.ts";

const kit = (id: string, name: string, at: string): BrandKit => ({
  id,
  name,
  dna: createDocument({ name: "x", ids: sequentialIds() }).dna,
  createdAt: at,
  updatedAt: at,
});

describe("brand kit storage", () => {
  it("put / get / list (newest first) / remove", async () => {
    const p = createWebPlatform(`kits-${Math.random()}`);
    await p.kits.put(kit("a", "A", "2026-01-01T00:00:00.000Z"));
    await p.kits.put(kit("b", "B", "2026-02-01T00:00:00.000Z"));
    expect((await p.kits.list()).map((k) => k.id)).toEqual(["b", "a"]);
    const got = await p.kits.get("a");
    expect(got?.name).toBe("A");
    expect(VisualDNASchema.safeParse(got?.dna).success).toBe(true);
    await p.kits.put({ ...kit("a", "A2", "2026-03-01T00:00:00.000Z") });
    expect((await p.kits.list()).map((k) => k.name)).toEqual(["A2", "B"]);
    await p.kits.remove("a");
    expect(await p.kits.get("a")).toBeUndefined();
  });

  it("upgrading a v1 database keeps existing projects and adds the kits store", async () => {
    expect(DB_VERSION).toBeGreaterThanOrEqual(2);
    const name = `upgrade-${Math.random()}`;
    const doc = createDocument({ name: "Old project", ids: sequentialIds() });
    // Exactly what the previous release created.
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore("documents");
        db.createObjectStore("summaries", { keyPath: "id" });
      },
    });
    await old.put("documents", doc, doc.id);
    await old.put("summaries", {
      id: doc.id,
      name: doc.meta.name,
      kind: doc.meta.kind,
      updatedAt: "2026-01-01T00:00:00.000Z",
      pageCount: 1,
    });
    old.close();

    const p = createWebPlatform(name);
    const list = await p.projects.list();
    expect(list.map((s) => s.name)).toEqual(["Old project"]);
    expect(await p.projects.get(doc.id)).toEqual(doc);
    expect(await p.kits.list()).toEqual([]);
    await p.kits.put(kit("k", "Kit", "2026-01-01T00:00:00.000Z"));
    expect((await p.kits.list()).length).toBe(1);
    expect((await p.projects.list()).length).toBe(1);
  });
});

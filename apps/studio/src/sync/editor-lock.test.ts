// @vitest-environment node
// The real Web Locks, which the other tests of the engine do not have.
import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import type { Api } from "../api/client.ts";
import { createWebPlatform } from "../platform/web.ts";
import { holdOpen } from "./editor-lock.ts";
import { createSyncEngine } from "./engine.ts";

/** A project synced at revision 1 while the cloud is at 2, on a server that counts downloads. */
async function behind() {
  // The database's own name counts: the lock against clearing files is named after it.
  vi.stubGlobal("indexedDB", new IDBFactory());
  const platform = createWebPlatform();
  const mine = createDocument({ name: "Mine", kind: "website", ids: sequentialIds("lock") });
  const document: RuneDocument = { ...mine, meta: { ...mine.meta, name: "Theirs" } };
  const remote = { id: "r1", name: "Theirs", revision: 2, org_id: null, document };
  const count = { downloads: 0 };
  const api = {
    isSignedIn: () => true,
    projects: {
      list: async () => ({ ok: true, data: [remote] }),
      get: async () => {
        count.downloads++;
        return { ok: true, data: remote };
      },
    },
  } as unknown as Api;
  await platform.projects.put(mine, {
    cloud: {
      remoteId: "r1",
      baseRevision: 1,
      lastSyncedAt: "2026-01-01T00:00:00.000Z",
      dirtySinceSync: false,
      changeSeq: 0,
    },
  });
  const name = async () => (await platform.projects.getSummary(mine.id))?.name;
  return { engine: createSyncEngine({ api, platform }), id: mine.id, name, count };
}

it("stores the newer version of an untouched project, and then does not load it again", async () => {
  const { engine, name, count } = await behind();
  expect(await engine.refreshClean()).toBe(1);
  expect(await name()).toBe("Theirs");
  expect(await engine.refreshClean()).toBe(0);
  expect(count.downloads).toBe(1);
});

it("opens the newer version", async () => {
  const { engine, id, name } = await behind();
  expect(await engine.download("r1")).toMatchObject({ ok: true, data: { localId: id } });
  expect(await name()).toBe("Theirs");
});

it("leaves a project alone while it is open, without loading it", async () => {
  const { engine, id, name, count } = await behind();
  const other = await holdOpen("d_other");
  const close = await holdOpen(id);
  expect(await engine.refreshClean()).toBe(0);
  expect([await name(), count.downloads]).toEqual(["Mine", 0]);
  close();
  expect(await engine.refreshClean()).toBe(1);
  other();
});

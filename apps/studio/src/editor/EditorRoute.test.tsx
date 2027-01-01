import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import type { Api } from "../api/client.ts";
import { createWebPlatform } from "../platform/web.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { readLeftover, unkept } from "../store/leftover.ts";
import { createSyncEngine } from "../sync/engine.ts";
import type { LiveEvent } from "../sync/live.ts";
import { EditorRoute } from "./EditorRoute.tsx";

const app = vi.hoisted(() => ({}) as { platform: unknown; engine: unknown; store: unknown });
const heard = vi.hoisted(() => new Set<(e: unknown) => void>());
vi.mock("../platform/index.ts", () => ({ getPlatform: () => app.platform }));
vi.mock("../sync/instance.ts", () => ({ getSyncEngine: () => app.engine }));
vi.mock("../sync/live.ts", () => ({
  live: {
    subscribe: (listener: (e: unknown) => void) => {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  },
}));
const session = { status: "signedIn" };
vi.mock("../sync/hooks.ts", async () => {
  const { useSyncExternalStore } = await import("react");
  type Engine = ReturnType<typeof createSyncEngine>;
  return {
    useSession: () => session,
    useLinks: () => {
      const engine = app.engine as Engine;
      return useSyncExternalStore(engine.subscribe, engine.links);
    },
    useSyncStatus: (id: string) => {
      const engine = app.engine as Engine;
      return useSyncExternalStore(engine.subscribe, () => engine.getStatus(id));
    },
  };
});
vi.mock("../sync/presence.ts", () => ({
  usePresence: () => [],
  useTheirSelection: () => [],
  alsoOn: () => [],
  listNames: () => "",
}));
// Of the editor, only what tells of the cloud.
vi.mock("./Editor.tsx", async () => {
  const { PresenceStatus } = await import("../sync/PresenceStatus.tsx");
  const { useEditor, useEditorStore } = await import("./store-context.tsx");
  return {
    Editor: () => {
      app.store = useEditorStore();
      return <PresenceStatus projectId={useEditor((s) => s.doc.id)} />;
    },
  };
});

const named = (doc: RuneDocument, name: string) => ({ ...doc, meta: { ...doc.meta, name } });
const nameOf = (doc: unknown) => (doc as RuneDocument).meta.name;

/** What is on screen may take a moment to be so. */
const seen = (check: () => void, timeout = 3000) => vi.waitFor(check, timeout);

/** Someone has a synced project open and a colleague saves the next revision. */
async function open() {
  const platform = createWebPlatform(`route-${Math.random()}`);
  const doc = createDocument({ name: "First", kind: "website", ids: sequentialIds("route") });
  const cloud = { revision: 1, document: doc as unknown };
  /** What happens while the cloud's version is on its way. */
  const during = { download: async () => {} };
  const api = {
    isSignedIn: () => true,
    projects: {
      list: async () => ({ ok: true, data: [{ id: "r1", revision: cloud.revision }] }),
      get: async () => {
        const data = { id: "r1", name: "", org_id: null, ...cloud };
        await during.download();
        return { ok: true, data };
      },
      putDocument: async (_: string, body: { baseRevision: number; document: unknown }) => {
        if (body.baseRevision !== cloud.revision)
          return { ok: false, error: { kind: "conflict", code: "revision_conflict" } };
        cloud.revision += 1;
        cloud.document = body.document;
        return { ok: true, data: { revision: cloud.revision } };
      },
    },
  } as unknown as Api;
  const kept: string[] = [];
  const labels: (string | undefined)[] = [];
  platform.versions.add = async (version, info) => {
    kept.push(nameOf(version));
    labels.push(info.label);
    return { ...info, id: "v", at: "", label: "", pages: 1, size: 0, files: [] };
  };
  const engine = createSyncEngine({ api, platform, debounceMs: 5 });
  Object.assign(app, { platform, engine });
  await platform.projects.put(doc, {
    cloud: {
      remoteId: "r1",
      baseRevision: 1,
      lastSyncedAt: "2026-01-01T00:00:00.000Z",
      dirtySinceSync: false,
      changeSeq: 0,
    },
  });
  const host = document.body.appendChild(window.document.createElement("div"));
  let root: Root;
  const show = async () => {
    app.store = undefined;
    root = createRoot(host);
    root.render(
      <StrictMode>
        <EditorRoute id={doc.id} />
      </StrictMode>,
    );
    await seen(() => expect(app.store).toBeDefined());
  };
  const store = () => app.store as EditorStore;
  await show();
  // It has asked once whether it missed something.
  await seen(() => expect(heard.size).toBe(1));
  await engine.pushNow(doc.id);
  const rename = (name: string) =>
    store()
      .getState()
      .dispatch([{ type: "meta.update", params: { name } }], { label: "Rename" });
  const theirs = () => Object.assign(cloud, { revision: 2, document: named(doc, "Theirs") });
  const notice = async () => {
    const event: LiveEvent = { topic: "project", object_id: "r1", revision: 2 };
    await seen(() => expect(heard.size).toBe(1));
    for (const listener of heard) listener(event);
  };
  const settled = (phase: string) =>
    seen(() => expect(engine.getStatus(doc.id).phase).toBe(phase), 3000);
  const stored = async () => nameOf(await platform.projects.get(doc.id));
  const close = () => root.unmount();
  /** What another tab with this project has: its own engine over the same storage. */
  const otherTab = createSyncEngine({ api, platform, debounceMs: 5 });
  return {
    ...{ id: doc.id, platform, engine, cloud, during, kept, labels, host, store, otherTab },
    ...{ rename, theirs, notice, settled, stored, show, close },
  };
}

beforeEach(() => {
  app.store = undefined;
  heard.clear();
  localStorage.clear();
});

it("keeps the stored copy while it is open, so that a colleague's save ends in a conflict", async () => {
  const t = await open();
  t.theirs();
  expect(await t.engine.refreshClean()).toBe(0);
  t.rename("Mine");
  await t.settled("conflict");
  expect([nameOf(t.cloud.document), await t.stored()]).toEqual(["Theirs", "Mine"]);
  t.close();
  // Closed again, it may be brought up to date.
  await t.platform.projects.updateCloud(
    t.id,
    (s) => s.cloud && { ...s.cloud, conflict: false, dirtySinceSync: false },
  );
  await vi.waitFor(async () => expect(await t.engine.refreshClean()).toBe(1));
});

it("takes in what a colleague saved, by itself, and says nothing", async () => {
  const t = await open();
  t.theirs();
  await t.notice();
  await seen(() => expect(t.store().getState().doc.meta.name).toBe("Theirs"));
  await t.settled("idle");
  expect([await t.stored(), t.host.textContent]).toEqual(["Theirs", ""]);
  // The editor goes on with it: its next change is stored and sent.
  t.rename("Ours");
  await seen(() => expect(nameOf(t.cloud.document)).toBe("Ours"));
  t.close();
});

// This project was linked before the version both had in common was kept: nothing to compare with.
it.each([
  ["stored", true],
  ["not stored yet", false],
])("keeps a change made while theirs loads and asks, %s", async (_, flushed) => {
  const t = await open();
  t.theirs();
  t.during.download = async () => {
    t.rename("Mine");
    if (flushed) await t.store().getState().flush();
  };
  await t.notice();
  await t.settled("conflict");
  expect([nameOf(t.cloud.document), await t.stored()]).toEqual(["Theirs", "Mine"]);
  t.close();
});

it("keeps a change made while theirs is being stored", async () => {
  const t = await open();
  t.theirs();
  const { put } = t.platform.projects;
  t.platform.projects.put = async (doc, options) => {
    if (options?.cloud) t.rename("Mine");
    return put(doc, options);
  };
  await t.notice();
  await seen(() => expect(nameOf(t.cloud.document)).toBe("Mine"));
  expect([await t.stored(), t.cloud.revision]).toEqual(["Mine", 3]);
  t.close();
});

it("never stores an older design over the version another tab took from the cloud", async () => {
  const t = await open();
  t.theirs();
  expect(await t.otherTab.adoptCloudVersion(t.id)).toMatchObject({ ok: true });
  t.rename("Mine");
  await seen(() => expect(t.kept).toContain("Mine"));
  await seen(() => expect(t.store().getState().doc.meta.name).toBe("Theirs"));
  // It is said, and a version with a name is not thinned out.
  expect(t.labels[t.kept.indexOf("Mine")]).toBe("Your changes, not in the design");
  const notice = () => document.querySelector(".file-notice")?.textContent;
  await seen(() => expect(notice()).toContain("Your changes are in the history"));
  expect([nameOf(t.cloud.document), await t.stored()]).toEqual(["Theirs", "Theirs"]);
  // From then on it is stored and sent as usual.
  t.rename("Ours");
  await seen(() => expect(nameOf(t.cloud.document)).toBe("Ours"));
  t.close();
});

it("puts what a closed tab left behind in the history when another took the cloud's version", async () => {
  const t = await open();
  t.theirs();
  await t.otherTab.adoptCloudVersion(t.id);
  const { put } = t.platform.projects;
  t.platform.projects.put = () => new Promise(() => {});
  t.rename("Mine");
  window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  t.close();
  t.platform.projects.put = put;
  await t.show();
  expect([t.store().getState().doc.meta.name, await t.stored()]).toEqual(["Theirs", "Theirs"]);
  expect(t.kept).toContain("Mine");
  expect(t.labels[t.kept.indexOf("Mine")]).toBe("Your changes, not in the design");
  const notice = () => document.querySelector<HTMLElement>(".file-notice");
  expect(notice()?.textContent).toContain("Your changes are in the history");
  notice()?.querySelector("button")?.click();
  await seen(() => expect(notice()).toBeNull());
  t.close();
});

it("keeps a change that could not be stored when the editor was left", async () => {
  const t = await open();
  const { put } = t.platform.projects;
  t.platform.projects.put = async () => {
    throw new Error("The disk is broken");
  };
  t.rename("Mine");
  t.close();
  await seen(() => expect(readLeftover(t.id)?.doc.meta.name).toBe("Mine"));
  t.platform.projects.put = put;
  // Left, so the project may be replaced again.
  t.theirs();
  await vi.waitFor(async () => expect(await t.otherTab.refreshClean()).toBe(1));
  await t.show();
  expect(t.store().getState().doc.meta.name).toBe("Theirs");
  expect(t.kept).toContain("Mine");
  t.close();
});

it("keeps a design too large for the browser's small storage, too", async () => {
  const t = await open();
  const { put } = t.platform.projects;
  t.platform.projects.put = async () => {
    throw new Error("The disk is broken");
  };
  const refuses = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  t.rename("Mine");
  t.close();
  await seen(() => expect(unkept.getState()).toEqual([{ id: t.id, name: "Mine" }]));
  const notice = () => document.querySelector('.file-notice[role="alert"]');
  await seen(() => expect(notice()?.textContent).toContain("changes to Mine are not saved"));
  t.platform.projects.put = put;
  await t.show();
  expect([t.store().getState().doc.meta.name, await t.stored()]).toEqual(["Mine", "Mine"]);
  expect(unkept.getState()).toEqual([]);
  await seen(() => expect(notice()).toBeNull());
  refuses.mockRestore();
  t.close();
});

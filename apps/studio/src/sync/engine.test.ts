import {
  commit,
  createDocument,
  loadDocument,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { createApi } from "../api/client.ts";
import type { PlatformAdapter } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";
import { createSyncEngine } from "./engine.ts";
import { badgeFor, mergeProjects } from "./status.ts";

const BASE = "http://api.test";
const USER = { id: "u1", email: "a@b.co", display_name: "A" };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Remote {
  id: string;
  name: string;
  kind: string;
  revision: number;
  document: unknown;
  updated_at: string;
  versions?: { id: string; label: string; document: unknown }[];
}

/** Tiny in-memory stand-in for the backend: only the behaviour the sync engine relies on. */
function createFakeServer() {
  const projects = new Map<string, Remote>();
  const state = {
    offline: false,
    puts: [] as { baseRevision: number }[],
    nextId: 1,
    /** Of the person in the organisation; the server also refuses to change rules then. */
    role: null as string | null,
  };
  const stamp = () => new Date().toISOString();
  const summary = (p: Remote) => ({
    ...p,
    folder: null,
    schema_version: 1,
    created_at: p.updated_at,
    org_id: state.role ? "o1" : null,
  });
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    const method = req.method;
    if (path === "/auth/login") return json(200, { user: USER, expires_in: 900 });
    if (path === "/projects" && method === "GET")
      return json(200, { items: [...projects.values()].map(summary), next_cursor: null });
    if (path === "/projects" && method === "POST") {
      const body = (await req.json()) as { name: string; kind: string; document: unknown };
      const id = `00000000-0000-4000-8000-${String(state.nextId++).padStart(12, "0")}`;
      const p: Remote = {
        id,
        name: body.name,
        kind: body.kind,
        revision: 1,
        document: body.document,
        updated_at: stamp(),
      };
      projects.set(id, p);
      return json(201, summary(p) && { ...summary(p), document: p.document });
    }
    const v = /^\/projects\/([^/]+)\/snapshots(?:\/(.+))?$/.exec(path);
    const of = v?.[1] ? projects.get(v[1]) : undefined;
    if (of) {
      of.versions ??= [];
      if (method === "POST") {
        const { label } = (await req.json()) as { label: string };
        of.versions.unshift({ id: `v${of.versions.length}`, label, document: of.document });
        return json(201, of.versions[0]);
      }
      return json(200, v?.[2] ? of.versions.find((x) => x.id === v[2]) : of.versions);
    }
    const m = /^\/projects\/([^/]+)(\/document)?$/.exec(path);
    const p = m?.[1] ? projects.get(m[1]) : undefined;
    if (!m || !p) return json(404, { error: { code: "not_found", message: "Not found" } });
    if (method === "GET")
      return json(200, { ...summary(p), document: p.document, role: state.role });
    if (method === "PUT") {
      const body = (await req.json()) as { base_revision: number; document: unknown };
      state.puts.push({ baseRevision: body.base_revision });
      if (state.role === "guest")
        return json(403, {
          error: { code: "rules_kept", message: "Only owners can change rules here." },
        });
      if (body.base_revision !== p.revision)
        return json(409, {
          error: {
            code: "revision_conflict",
            message: "The project has a newer revision",
            details: { current_revision: p.revision, base_revision: body.base_revision },
          },
        });
      p.revision += 1;
      p.document = body.document;
      p.updated_at = stamp();
      return json(200, { revision: p.revision, updated_at: p.updated_at, role: state.role });
    }
    return json(405, { error: {} });
  }) as typeof fetch;
  return { projects, state, fetchMock };
}

async function setup() {
  const server = createFakeServer();
  const api = createApi({ baseUrl: BASE, fetch: server.fetchMock });
  const dbName = `sync-${Math.random()}`;
  const platform = createWebPlatform(dbName);
  const engine = createSyncEngine({
    api,
    platform,
    debounceMs: 5,
    backoffBaseMs: 10,
    backoffMaxMs: 40,
  });
  await api.login("a@b.co", "correct horse battery");
  const newDoc = (name = "Site") =>
    createDocument({ name, kind: "website", ids: sequentialIds(name) });
  return { server, api, platform, engine, dbName, newDoc };
}

async function waitFor<T>(
  read: () => Promise<T> | T,
  ok: (v: T) => boolean,
  ms = 2000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() - start > ms)
      throw new Error(`waitFor timed out; last value: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const rename = (doc: RuneDocument, name: string): RuneDocument => {
  const r = commit(doc, [{ type: "meta.update", params: { name } }], { actor: "user" });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};

async function uploaded() {
  const ctx = await setup();
  const doc = ctx.newDoc();
  await ctx.platform.projects.put(doc);
  const up = await ctx.engine.upload(doc.id);
  if (!up.ok) throw new Error(up.message);
  return { ...ctx, doc, remoteId: up.data.remoteId };
}

describe("sync engine", () => {
  it("knows the role of the person, and says when it may not change rules", async () => {
    const { platform, engine, server, doc } = await uploaded();
    const role = async () => (await platform.projects.getSummary(doc.id))?.cloud?.role;
    expect(await role()).toBeNull();
    server.state.role = "creator";
    await platform.projects.put(rename(doc, "One"));
    await engine.pushNow(doc.id);
    expect(await role()).toBe("creator");

    server.state.role = "guest";
    await platform.projects.put(rename(doc, "Two"));
    await engine.pushNow(doc.id);
    expect(engine.getStatus(doc.id)).toEqual({
      phase: "error",
      message: "Only owners can change rules here. Your changes stay on this device.",
    });
    // Nothing is lost: the copy here still waits.
    expect((await platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync).toBe(true);
  });

  it("keeps a version in the cloud with the last change in it, and reads it back", async () => {
    const { platform, engine, server, doc } = await uploaded();
    await platform.projects.put(rename(doc, "Two"));
    expect(await engine.keepCloudVersion(doc.id, "Sent to client")).toEqual({
      ok: true,
      data: undefined,
    });
    const listed = await engine.cloudVersions(doc.id);
    expect(listed.ok && listed.data.map((v) => v.label)).toEqual(["Sent to client"]);
    const read = await engine.cloudVersion(doc.id, "v0");
    expect(read.ok && read.data.meta.name).toBe("Two");

    // Not kept without the last change: that would be another design than the one on the screen.
    await platform.projects.put(rename(doc, "Three"));
    server.state.offline = true;
    const refused = await engine.keepCloudVersion(doc.id, "Later");
    expect(refused).toEqual({ ok: false, message: "Can't reach the server." });
    expect((await engine.cloudVersions(doc.id)).ok).toBe(false);
  });

  it("asks for the role where a project was linked before there were any", async () => {
    const { platform, engine, server, doc } = await uploaded();
    server.state.role = "manager";
    await platform.projects.updateCloud(doc.id, ({ cloud }) => {
      if (!cloud) return null;
      const { role: _, ...older } = cloud;
      return older;
    });
    await engine.learnRole(doc.id);
    expect((await platform.projects.getSummary(doc.id))?.cloud?.role).toBe("manager");
  });

  it("uploads a local project and links it", async () => {
    const { platform, doc, remoteId, server } = await uploaded();
    const s = await platform.projects.getSummary(doc.id);
    expect(s?.cloud).toMatchObject({ remoteId, baseRevision: 1, dirtySinceSync: false });
    expect(server.projects.get(remoteId)?.name).toBe("Site");
    expect(badgeFor(s as never)).toBe("synced");
  });

  it("pushes after a local save and stores the new revision", async () => {
    const { platform, engine, doc, remoteId, server } = await uploaded();
    await platform.projects.put(rename(doc, "Renamed"));
    expect((await platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync).toBe(true);
    await engine.notifyLocalChange(doc.id);
    const cloud = await waitFor(
      async () => (await platform.projects.getSummary(doc.id))?.cloud,
      (c) => c?.baseRevision === 2,
    );
    expect(cloud).toMatchObject({ dirtySinceSync: false, baseRevision: 2 });
    expect(server.state.puts.at(-1)).toEqual({ baseRevision: 1 });
    expect(((server.projects.get(remoteId) as Remote).document as RuneDocument).meta.name).toBe(
      "Renamed",
    );
    expect(engine.getStatus(doc.id).phase).toBe("idle");
  });

  it("stays dirty when edits land while a push is in flight", async () => {
    const { platform, engine, doc, server } = await uploaded();
    await platform.projects.put(rename(doc, "One"));
    const first = engine.pushNow(doc.id);
    await platform.projects.put(rename(doc, "Two")); // during the first request
    await first;
    await waitFor(
      async () => (await platform.projects.getSummary(doc.id))?.cloud,
      (c) => c?.baseRevision === 3 && c.dirtySinceSync === false,
    );
    expect(server.state.puts.map((p) => p.baseRevision)).toEqual([1, 2]);
  });

  /** As for a project linked before Rune kept the version both had in common. */
  const forget = (platform: PlatformAdapter, id: string) =>
    platform.records.remove("cloud-bases", id);

  it("flags a 409 as a conflict without overwriting either side", async () => {
    const { platform, engine, doc, remoteId, server } = await uploaded();
    await forget(platform, doc.id);
    const theirs = rename(doc, "Theirs");
    const remote = server.projects.get(remoteId) as Remote;
    remote.document = theirs;
    remote.revision = 2;
    await platform.projects.put(rename(doc, "Mine"));
    await engine.pushNow(doc.id);
    const s = await platform.projects.getSummary(doc.id);
    expect(s?.cloud).toMatchObject({ conflict: true, dirtySinceSync: true, baseRevision: 1 });
    expect(badgeFor(s as never)).toBe("conflict");
    expect(engine.getStatus(doc.id).phase).toBe("conflict");
    expect((remote.document as RuneDocument).meta.name).toBe("Theirs");
    expect(
      (loadDocument(await platform.projects.get(doc.id)) as { doc: RuneDocument }).doc.meta.name,
    ).toBe("Mine");
    // No further automatic pushes while conflicted.
    await engine.notifyLocalChange(doc.id);
    await new Promise((r) => setTimeout(r, 30));
    expect(server.state.puts).toHaveLength(1);
  });

  async function conflicted() {
    const ctx = await uploaded();
    await forget(ctx.platform, ctx.doc.id);
    const remote = ctx.server.projects.get(ctx.remoteId) as Remote;
    remote.document = rename(ctx.doc, "Theirs");
    remote.revision = 2;
    await ctx.platform.projects.put(rename(ctx.doc, "Mine"));
    await ctx.engine.pushNow(ctx.doc.id);
    return { ...ctx, remote };
  }

  it("Keep both: mine becomes a new cloud + local project, this one takes the cloud version", async () => {
    const { platform, engine, doc, server, remote } = await conflicted();
    const r = await engine.keepBoth(doc.id);
    expect(r.ok).toBe(true);
    const list = await platform.projects.list();
    expect(list).toHaveLength(2);
    const original = list.find((p) => p.id === doc.id);
    const copy = list.find((p) => p.id !== doc.id);
    expect(original).toMatchObject({ name: "Theirs" });
    expect(original?.cloud).toMatchObject({ baseRevision: 2, dirtySinceSync: false });
    expect(original?.cloud?.conflict).toBeUndefined();
    expect(copy?.name).toBe("Mine (my changes)");
    expect(copy?.cloud?.remoteId).not.toBe(remote.id);
    expect(server.projects.size).toBe(2);
    expect(engine.getStatus(doc.id).phase).toBe("idle");
  });

  it("Keep both: what an open editor stores meanwhile goes to the history", async () => {
    const { platform, engine, doc } = await conflicted();
    const { put } = platform.projects;
    const history: string[] = [];
    platform.versions.add = async (version, info) => {
      history.push(version.meta.name);
      return { ...info, id: "v", at: "", label: "", pages: 1, size: 0, files: [] };
    };
    platform.projects.put = async (written, options) => {
      const stored = await put(written, options);
      if (written.id !== doc.id) await put(rename(doc, "Mine, later"));
      return stored;
    };
    expect((await engine.keepBoth(doc.id)).ok).toBe(true);
    const names = (await platform.projects.list()).map((p) => p.name);
    expect(names.sort()).toEqual(["Mine (my changes)", "Theirs"]);
    expect(history).toEqual(["Mine, later"]);
  });

  it("Use cloud version: discards local changes and clears the conflict", async () => {
    const { platform, engine, doc, server } = await conflicted();
    expect((await engine.adoptCloudVersion(doc.id)).ok).toBe(true);
    const s = await platform.projects.getSummary(doc.id);
    expect(s?.name).toBe("Theirs");
    expect(s?.cloud).toMatchObject({ baseRevision: 2, dirtySinceSync: false });
    expect(server.projects.size).toBe(1);
  });

  it("stays dirty and retries with backoff while offline, then catches up", async () => {
    const { platform, engine, doc, server } = await uploaded();
    server.state.offline = true;
    await platform.projects.put(rename(doc, "Offline edit"));
    await engine.pushNow(doc.id);
    expect(engine.getStatus(doc.id)).toMatchObject({ phase: "offline" });
    expect((await platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync).toBe(true);
    await new Promise((r) => setTimeout(r, 60)); // a couple of failed retries
    expect(engine.getStatus(doc.id).phase).toBe("offline");
    server.state.offline = false;
    await waitFor(
      async () => (await platform.projects.getSummary(doc.id))?.cloud,
      (c) => c?.dirtySinceSync === false && c.baseRevision === 2,
    );
    expect(engine.getStatus(doc.id).phase).toBe("idle");
  });

  it("downloads a cloud-only project into local storage", async () => {
    const { platform, engine, newDoc, server } = await setup();
    const remoteDoc = newDoc("Elsewhere");
    server.projects.set("00000000-0000-4000-8000-0000000000aa", {
      id: "00000000-0000-4000-8000-0000000000aa",
      name: "Elsewhere",
      kind: "website",
      revision: 4,
      document: remoteDoc,
      updated_at: new Date().toISOString(),
    });
    const r = await engine.download("00000000-0000-4000-8000-0000000000aa");
    expect(r).toMatchObject({ ok: true });
    const list = await platform.projects.list();
    expect(list[0]?.cloud).toMatchObject({ baseRevision: 4, dirtySinceSync: false });
    // Opening it again reuses the local copy.
    const again = await engine.download("00000000-0000-4000-8000-0000000000aa");
    expect(again).toMatchObject({ ok: true, data: { localId: list[0]?.id } });
    expect(await platform.projects.list()).toHaveLength(1);
  });

  it("rejects an invalid remote document with a clear message and stores nothing", async () => {
    const { platform, engine, server } = await setup();
    const id = "00000000-0000-4000-8000-0000000000bb";
    server.projects.set(id, {
      id,
      name: "Broken",
      kind: "website",
      revision: 1,
      document: { not: "a rune document" },
      updated_at: new Date().toISOString(),
    });
    const r = await engine.download(id);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/isn't a valid Rune document/);
    expect(await platform.projects.list()).toEqual([]);
  });

  it("legacy summaries without link metadata still load and show as local", async () => {
    const { platform, dbName, newDoc } = await setup();
    const legacy = newDoc("Legacy");
    await platform.projects.list(); // creates the database
    const db = await openDB(dbName);
    await db.put("documents", legacy, legacy.id);
    await db.put("summaries", {
      id: legacy.id,
      name: "Legacy",
      kind: "website",
      updatedAt: "2025-01-01T00:00:00.000Z",
      pageCount: 1,
    });
    db.close();
    const list = await platform.projects.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.cloud).toBeUndefined();
    expect(badgeFor(list[0] as never)).toBe("local");
    // A save keeps it local-only (no link is invented).
    await platform.projects.put(legacy);
    expect((await platform.projects.getSummary(legacy.id))?.cloud).toBeUndefined();
  });

  it("merges local and cloud lists with the right badges", async () => {
    const { platform, engine, newDoc, server } = await setup();
    const local = newDoc("Local");
    await platform.projects.put(local);
    const synced = newDoc("Synced");
    await platform.projects.put(synced);
    await engine.upload(synced.id);
    server.projects.set("r-only", {
      id: "r-only",
      name: "Cloud",
      kind: "ui",
      revision: 1,
      document: {},
      updated_at: new Date().toISOString(),
    });
    const remote = await (async () => {
      const api = createApi({ baseUrl: BASE, fetch: server.fetchMock });
      const r = await api.projects.list();
      if (!r.ok) throw new Error("list failed");
      return r.data;
    })();
    const rows = mergeProjects(await platform.projects.list(), remote);
    const badges = Object.fromEntries(rows.map((r) => [r.name, r.badge]));
    expect(badges).toEqual({ Local: "local", Synced: "synced", Cloud: "cloud" });
    expect(mergeProjects(await platform.projects.list(), null)).toHaveLength(2);
  });
});

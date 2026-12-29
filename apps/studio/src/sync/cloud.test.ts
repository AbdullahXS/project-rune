import {
  commit,
  createDocument,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { createApi } from "../api/client.ts";
import { sha256Hex } from "../platform/hash.ts";
import { createWebPlatform } from "../platform/web.ts";
import { createEditorStore } from "../store/editor-store.ts";
import { createAssetLedger } from "./assets.ts";
import { createSyncEngine } from "./engine.ts";

const USER = { id: "u1", email: "a@b.co", display_name: "A" };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const missing = () => json(404, { error: { code: "not_found", message: "Not found" } });

interface Remote {
  id: string;
  name: string;
  kind: string;
  revision: number;
  document: RuneDocument;
  updated_at: string;
  org_id: string | null;
  workspace_id: string | null;
}

/** jsdom's Blob has no arrayBuffer(). */
const read = (blob: Blob) =>
  new Promise<Uint8Array>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });

/**
 * Stand-in for the backend. Like the real one it re-encodes uploads (here: appends a byte), so the
 * stored hash differs from the uploaded one.
 */
function fakeServer() {
  const projects = new Map<string, Remote>();
  const files = new Map<string, Map<string, Uint8Array>>();
  const log: string[] = [];
  const state = {
    offline: false,
    next: 1,
    failUploads: 0,
    /** Saves that are stored while the answer never arrives. */
    loseAnswers: 0,
    /** Runs when a save is stored, before the answer goes out. */
    stored: async () => {},
  };
  const out = (p: Remote) => ({
    ...p,
    folder: null,
    schema_version: 1,
    created_at: p.updated_at,
  });
  const add = (body: { name: string; kind: string; document: RuneDocument }, org?: string[]) => {
    const p: Remote = {
      id: `00000000-0000-4000-8000-${String(state.next++).padStart(12, "0")}`,
      revision: 1,
      updated_at: new Date().toISOString(),
      org_id: org?.[0] ?? null,
      workspace_id: org?.[1] ?? null,
      ...body,
    };
    projects.set(p.id, p);
    files.set(p.id, new Map());
    return p;
  };

  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    const { method } = req;
    log.push(`${method} ${path}`);
    if (path === "/auth/login") return json(200, { user: USER, expires_in: 900 });
    if (path === "/orgs") return json(200, [{ id: "org1" }]);
    const inOrg = /^\/orgs\/([^/]+)\/projects$/.exec(path);
    if (inOrg && method === "POST") {
      const body = (await req.json()) as {
        name: string;
        kind: string;
        workspace_id: string;
        document: RuneDocument;
      };
      const { workspace_id, ...rest } = body;
      return json(201, out(add(rest, [inOrg[1] as string, workspace_id])));
    }
    if (inOrg)
      return json(200, {
        items: [...projects.values()].filter((p) => p.org_id === inOrg[1]).map(out),
      });
    if (path === "/projects" && method === "GET")
      return json(200, { items: [...projects.values()].filter((p) => !p.org_id).map(out) });
    if (path === "/projects") return json(201, out(add(await req.json())));
    const m = /^\/projects\/([^/]+)(?:\/(document|move|assets\/([0-9a-f]{64})))?$/.exec(path);
    const p = m?.[1] ? projects.get(m[1]) : undefined;
    if (!m || !p) return missing();
    if (m[3]) {
      const data = files.get(p.id)?.get(m[3]);
      return data ? new Response(data as Uint8Array<ArrayBuffer>, { status: 200 }) : missing();
    }
    if (m[2] === "move") {
      const { workspace_id } = (await req.json()) as { workspace_id: string };
      Object.assign(p, { org_id: "org1", workspace_id });
      return json(200, out(p));
    }
    if (m[2] === "document") {
      const body = (await req.json()) as { base_revision: number; document: RuneDocument };
      if (body.base_revision !== p.revision)
        return json(409, {
          error: { code: "revision_conflict", details: { current_revision: p.revision } },
        });
      p.revision += 1;
      p.document = body.document;
      p.name = body.document.meta.name;
      await state.stored();
      if (state.loseAnswers > 0) {
        state.loseAnswers--;
        throw new TypeError("Failed to fetch");
      }
      return json(200, { revision: p.revision, updated_at: new Date().toISOString() });
    }
    if (method === "DELETE") {
      projects.delete(p.id);
      return new Response(null, { status: 204 });
    }
    return json(200, out(p));
  }) as typeof fetch;

  const sendForm = async (url: string, form: FormData) => {
    if (state.offline) throw new TypeError("Failed to fetch");
    const id = url.split("/").at(-2) as string;
    log.push(`UPLOAD ${id}`);
    if (state.failUploads > 0) {
      state.failUploads--;
      throw new TypeError("Failed to fetch");
    }
    const sent = await read(form.get("file") as Blob);
    const stored = new Uint8Array([...sent, 0]);
    const sha256 = await sha256Hex(stored);
    files.get(id)?.set(sha256, stored);
    return {
      status: 201,
      body: { sha256, mime: "image/png", bytes: stored.byteLength, width: 4, height: 4, key: "k" },
    };
  };

  return { projects, files, log, state, fetchMock, sendForm };
}

/** One "browser": its own database and ledger against a shared server. */
async function device(server: ReturnType<typeof fakeServer>) {
  const api = createApi({
    baseUrl: "http://api.test",
    fetch: server.fetchMock,
    sendForm: server.sendForm,
  });
  const platform = createWebPlatform(`cloud-${Math.random()}`);
  const memory = new Map<string, string>();
  const engine = createSyncEngine({
    api,
    platform,
    debounceMs: 5,
    backoffBaseMs: 10,
    backoffMaxMs: 20,
    ledger: createAssetLedger({
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
    }),
    whileNoEditor: async (write) => {
      await write();
      return true;
    },
  });
  await api.login("a@b.co", "correct horse battery");
  return { api, platform, engine };
}

const PIXELS = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

async function withImage(d: Awaited<ReturnType<typeof device>>, name = "Poster") {
  const info = await d.platform.blobs.put(PIXELS, "image/png");
  const doc = createDocument({ name, kind: "website", ids: sequentialIds(name) });
  const made: RuneDocument = {
    ...doc,
    assets: {
      a_pixel01: {
        id: "a_pixel01",
        kind: "image",
        name: "pixel",
        origin: "upload",
        storage: {
          key: `local/${info.sha256}`,
          mime: "image/png",
          bytes: info.size,
          width: 4,
          height: 4,
          sha256: info.sha256,
        },
      },
    },
  };
  await d.platform.projects.put(made);
  return { doc: made, sha: info.sha256 };
}

const imageSha = (doc: unknown) =>
  ((doc as RuneDocument).assets.a_pixel01 as { storage: { sha256: string } }).storage.sha256;

const rename = (doc: RuneDocument, name: string) => {
  const r = commit(doc, [{ type: "meta.update", params: { name } }], { actor: "user" });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};

const until = async (ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 400; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("timed out");
};

describe("project files travel with the project", () => {
  it("uploads before the document push and sends the server's hash, keeping the local one", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc, sha } = await withImage(a);
    const up = await a.engine.upload(doc.id);
    expect(up.ok).toBe(true);
    const writes = server.log.filter((l) => /^(UPLOAD|PUT)/.test(l));
    expect(writes.map((l) => l.split(" ")[0])).toEqual(["UPLOAD", "PUT"]);
    const remote = [...server.projects.values()][0] as Remote;
    const stored = imageSha(remote.document);
    expect(stored).not.toBe(sha);
    expect(server.files.get(remote.id)?.has(stored)).toBe(true);
    expect(imageSha(await a.platform.projects.get(doc.id))).toBe(sha);
    expect((await a.platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync).toBe(false);

    // A later push does not send the file again.
    await a.platform.projects.put(rename(doc, "Poster two"));
    await a.engine.pushNow(doc.id);
    expect(server.log.filter((l) => l.startsWith("UPLOAD"))).toHaveLength(1);
  });

  it("opens in a fresh browser with its image intact and verified", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const up = await a.engine.upload(doc.id);
    if (!up.ok) throw new Error(up.message);
    const b = await device(server);
    const down = await b.engine.download(up.data.remoteId);
    if (!down.ok) throw new Error(down.message);
    expect(down.data.missing).toBe(0);
    const local = await b.platform.projects.get(down.data.localId);
    const blob = await b.platform.blobs.get(imageSha(local));
    expect(blob && [...blob.bytes]).toEqual([...PIXELS, 0]);
  });

  it("refuses a download whose bytes do not match the hash and stores nothing", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const up = await a.engine.upload(doc.id);
    if (!up.ok) throw new Error(up.message);
    for (const [key] of server.files.get(up.data.remoteId) ?? [])
      server.files.get(up.data.remoteId)?.set(key, new Uint8Array([9]));
    const b = await device(server);
    const down = await b.engine.download(up.data.remoteId);
    expect(down.ok).toBe(false);
    expect(await b.platform.projects.list()).toEqual([]);
  });

  it("keeps the document back until a failed file upload succeeds", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    server.state.failUploads = 2;
    await a.engine.upload(doc.id);
    expect(server.log.some((l) => l.startsWith("PUT"))).toBe(false);
    expect(a.engine.getStatus(doc.id).phase).toBe("offline");
    await until(async () => !(await a.platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync);
    expect(server.log.filter((l) => l.startsWith("PUT"))).toHaveLength(1);
  });
});

describe("organisation projects", () => {
  it("creates in a workspace with its files", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const r = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    expect(r.ok).toBe(true);
    const remote = [...server.projects.values()][0] as Remote;
    expect(remote).toMatchObject({ org_id: "org1", workspace_id: "ws1" });
    expect(server.files.get(remote.id)?.has(imageSha(remote.document))).toBe(true);
  });

  it("says that a project was linked, also when nothing is left to send", async () => {
    const a = await device(fakeServer());
    const doc = createDocument({ name: "Plain" });
    await a.platform.projects.put(doc);
    // What the editor knows at the moment it is told.
    const told: number[] = [];
    a.engine.subscribe(() => told.push(a.engine.links()));
    expect((await a.engine.uploadToWorkspace(doc.id, "org1", "ws1")).ok).toBe(true);
    expect(told).toContain(1);
  });

  it("moves a linked personal project once it is fully synced", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    await a.engine.upload(doc.id);
    await a.platform.projects.put(rename(doc, "Moved"));
    const r = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    expect(r.ok).toBe(true);
    const remote = [...server.projects.values()][0] as Remote;
    expect(remote).toMatchObject({ org_id: "org1", name: "Moved" });
    expect(server.projects.size).toBe(1);
  });

  it("does not move while offline, and keeps the edits", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    await a.engine.upload(doc.id);
    await a.platform.projects.put(rename(doc, "Unsent"));
    server.state.offline = true;
    const r = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    expect(r.ok).toBe(false);
    expect((await a.platform.projects.getSummary(doc.id))?.cloud?.dirtySinceSync).toBe(true);
  });

  it("refreshes a clean project when the cloud is newer, but never a dirty one", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const made = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    if (!made.ok) throw new Error(made.message);
    const b = await device(server);
    const down = await b.engine.download(made.data.remoteId);
    if (!down.ok) throw new Error(down.message);

    await a.platform.projects.put(rename(doc, "From A"));
    await a.engine.pushNow(doc.id);
    expect(await b.engine.refreshClean()).toBe(1);
    expect((await b.platform.projects.getSummary(down.data.localId))?.name).toBe("From A");

    const mine = (await b.platform.projects.get(down.data.localId)) as RuneDocument;
    await b.platform.projects.put(rename(mine, "B unsent"));
    await a.platform.projects.put(rename(doc, "From A again"));
    await a.engine.pushNow(doc.id);
    expect(await b.engine.refreshClean()).toBe(0);
    expect((await b.platform.projects.getSummary(down.data.localId))?.name).toBe("B unsent");
  });

  it("opens a detached copy for viewers and reuses it until the cloud changes", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const made = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    if (!made.ok) throw new Error(made.message);
    const v = await device(server);
    const first = await v.engine.downloadCopy(made.data.remoteId);
    if (!first.ok) throw new Error(first.message);
    const again = await v.engine.downloadCopy(made.data.remoteId, first.data);
    expect(again.ok && again.data.localId).toBe(first.data.localId);
    expect((await v.platform.projects.list())[0]).toMatchObject({ name: "Poster (view copy)" });
    expect((await v.platform.projects.list())[0]?.cloud).toBeUndefined();
  });

  it("deletes the cloud copy and keeps the local one", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const up = await a.engine.upload(doc.id);
    if (!up.ok) throw new Error(up.message);
    expect((await a.engine.deleteCloudCopy(up.data.remoteId)).ok).toBe(true);
    expect(server.projects.size).toBe(0);
    const summary = await a.platform.projects.getSummary(doc.id);
    expect(summary).toBeDefined();
    expect(summary?.cloud).toBeUndefined();
  });

  it("keeps both on conflict inside the same workspace, files included", async () => {
    const server = fakeServer();
    const a = await device(server);
    const { doc } = await withImage(a);
    const made = await a.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    if (!made.ok) throw new Error(made.message);
    const remote = server.projects.get(made.data.remoteId) as Remote;
    remote.document = rename(remote.document, "Theirs");
    remote.revision += 1;
    await a.platform.records.remove("cloud-bases", doc.id);
    await a.platform.projects.put(rename(doc, "Mine"));
    await a.engine.pushNow(doc.id);
    expect(a.engine.getStatus(doc.id).phase).toBe("conflict");
    const kept = await a.engine.keepBoth(doc.id);
    if (!kept.ok) throw new Error(kept.message);
    const copy = [...server.projects.values()].find((p) => p.id !== remote.id) as Remote;
    expect(copy.workspace_id).toBe("ws1");
    expect(server.files.get(copy.id)?.has(imageSha(copy.document))).toBe(true);
  });
});

describe("two people in one project", () => {
  const addPage = (id: string, name: string): Operation => ({
    type: "page.add",
    params: { pageId: id, name, slug: name.toLowerCase() },
  });
  const change = (doc: RuneDocument, ...ops: Operation[]) => {
    const r = commit(doc, ops, { actor: "user" });
    if (!r.ok) throw new Error(r.error.message);
    return r.doc;
  };
  const pages = (doc: unknown) =>
    Object.values((doc as RuneDocument).pages)
      .map((p) => p.name)
      .sort();

  /** Ann made it, Bob opened it. Both have the same revision. */
  async function both() {
    const server = fakeServer();
    const ann = await device(server);
    const { doc } = await withImage(ann);
    const made = await ann.engine.uploadToWorkspace(doc.id, "org1", "ws1");
    if (!made.ok) throw new Error(made.message);
    const bob = await device(server);
    const down = await bob.engine.download(made.data.remoteId);
    if (!down.ok) throw new Error(down.message);
    const remote = server.projects.get(made.data.remoteId) as Remote;
    const read = async (d: typeof ann) => (await d.platform.projects.get(doc.id)) as RuneDocument;
    return { server, ann, bob, remote, id: doc.id, read };
  }

  it("keeps the changes of both, without asking, and then rests", async () => {
    const { server, ann, bob, remote, id, read } = await both();
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await bob.platform.projects.put(change(await read(bob), addPage("p_bobpage1", "Bob")));
    await ann.engine.pushNow(id);
    await bob.engine.pushNow(id);
    expect(bob.engine.getStatus(id).phase).toBe("idle");
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["Ann", "Bob"]));
    await ann.engine.news(id, remote.revision);
    expect(await read(ann)).toEqual(await read(bob));
    const { revision } = remote;
    const puts = server.log.filter((l) => l.startsWith("PUT")).length;
    for (const d of [ann, bob, ann, bob]) await d.engine.news(id, Number.POSITIVE_INFINITY);
    expect(remote.revision).toBe(revision);
    expect(server.log.filter((l) => l.startsWith("PUT"))).toHaveLength(puts);
  });

  it("brings an hour offline together with what others did", async () => {
    const { server, ann, bob, remote, id, read } = await both();
    server.state.offline = true;
    for (const name of ["One", "Two", "Three"]) {
      const page = addPage(`p_${name.toLowerCase()}page`, name);
      await bob.platform.projects.put(change(await read(bob), page));
      await bob.engine.pushNow(id);
    }
    server.state.offline = false;
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await ann.engine.pushNow(id);
    await until(async () => !(await bob.platform.projects.getSummary(id))?.cloud?.dirtySinceSync);
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["Ann", "One", "Two", "Three"]));
  });

  it("says when both changed the same, and keeps the other one's in the history", async () => {
    const { ann, bob, remote, id, read } = await both();
    const history: string[] = [];
    bob.platform.versions.add = async (version, info) => {
      history.push(version.meta.name);
      return { ...info, id: "v", at: "", label: "", pages: 1, size: 0, files: [] };
    };
    await ann.platform.projects.put(rename(await read(ann), "By Ann"));
    await ann.engine.pushNow(id);
    await bob.platform.projects.put(rename(await read(bob), "By Bob"));
    await bob.engine.pushNow(id);
    expect(remote.name).toBe("By Bob");
    expect(bob.engine.takenIn(id)?.clashes).toEqual([{ name: "Project name", kind: "mine" }]);
    expect(history).toEqual(["By Ann"]);
  });

  it("comes into an open editor, which goes on, but not in the middle of a drag", async () => {
    const { ann, bob, remote, id, read } = await both();
    const { projects } = bob.platform;
    const store = createEditorStore({
      doc: await read(bob),
      autosaveMs: 5,
      save: async (doc) => void (await projects.put(doc)),
    });
    let busy = true;
    const detach = bob.engine.attach(id, {
      busy: () => busy,
      takeIn: store.getState().takeIn,
    });
    const doing = (op: Operation) => store.getState().dispatch([op], { label: "Page" });
    doing(addPage("p_bobpage1", "Bob"));
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await ann.engine.pushNow(id);
    await bob.engine.news(id, remote.revision);
    expect(pages(store.getState().doc)).not.toContain("Ann");
    busy = false;
    await bob.engine.news(id, remote.revision);
    expect(pages(store.getState().doc)).toEqual(expect.arrayContaining(["Ann", "Bob"]));
    // Both added to the list of pages, so that step cannot be taken back any more; a new one can.
    doing({ type: "page.update", params: { pageId: "p_bobpage1", name: "Bob two" } });
    store.getState().undo();
    expect(pages(store.getState().doc)).toEqual(expect.arrayContaining(["Ann", "Bob"]));
    await store.getState().flush();
    await bob.engine.pushNow(id);
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["Ann", "Bob"]));
    expect(await read(bob)).toEqual(store.getState().doc);
    detach();
    store.dispose();
  });

  it("asks when it cannot know: a rule of the design broken only by both together", async () => {
    const { ann, bob, remote, id, read } = await both();
    const head = (doc: RuneDocument) => doc.pages[doc.pageOrder[0] as string]?.rootId as string;
    const start = change(await read(ann), {
      type: "node.insert",
      params: {
        parentId: head(await read(ann)),
        node: {
          id: "n_box000001",
          type: "section",
          children: [{ id: "n_text00001", type: "text", props: { text: "Hi" } }],
        },
      },
    });
    await ann.platform.projects.put(start);
    await ann.engine.pushNow(id);
    await bob.engine.news(id, remote.revision);
    const rules = { nodeId: "n_text00001", rules: { size: { max: 40 } } };
    await ann.platform.projects.put(change(start, { type: "node.setRules", params: rules }));
    await ann.engine.pushNow(id);
    const big = { nodeId: "n_box000001", target: "base", set: { fontSize: 60 } };
    await bob.platform.projects.put(
      change(await read(bob), { type: "node.updateStyle", params: big }),
    );
    await bob.engine.pushNow(id);
    expect(bob.engine.getStatus(id).phase).toBe("conflict");
    expect(bob.engine.getStatus(id).message).toContain("not allowed");
  });

  const words = (doc: unknown, id = "n_words0001") =>
    ((doc as RuneDocument).nodes[id]?.props as { text?: string } | undefined)?.text;
  const say = (text: string): Operation => ({
    type: "node.updateProps",
    params: { nodeId: "n_words0001", props: { text } },
  });
  const idle = (d: Awaited<ReturnType<typeof device>>, id: string) =>
    until(async () => !(await d.platform.projects.getSummary(id))?.cloud?.dirtySinceSync);

  /** As `both`, with a text in it. */
  async function withWords() {
    const all = await both();
    const { ann, bob, remote, id, read } = all;
    const doc = await read(ann);
    const head = doc.pages[doc.pageOrder[0] as string]?.rootId;
    const child = { id: "n_words0001", type: "text", props: { text: "one" } };
    const node = { id: "n_box000001", type: "section", children: [child] };
    await ann.platform.projects.put(
      change(doc, { type: "node.insert", params: { parentId: head, node } }),
    );
    await ann.engine.pushNow(id);
    await bob.engine.news(id, remote.revision);
    return all;
  }

  it("a save that arrived without its answer is not taken for somebody else's work", async () => {
    const { server, ann, bob, remote, id, read } = await withWords();
    const both = change(await read(bob), addPage("p_draftpage", "Draft"), say("one two"));
    await bob.platform.projects.put(both);
    server.state.loseAnswers = 1;
    await bob.engine.pushNow(id);
    expect(pages(remote.document)).toContain("Draft");
    // Bob goes on: the page goes again, and the text gets another word.
    const on = change(
      both,
      { type: "page.delete", params: { pageId: "p_draftpage" } },
      say("one two three"),
    );
    await bob.platform.projects.put(on);
    // Ann works on top of it before Bob is back.
    await ann.engine.news(id, remote.revision);
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await ann.engine.pushNow(id);
    await bob.engine.pushNow(id);
    await idle(bob, id);
    expect(words(remote.document)).toBe("one two three");
    expect(pages(remote.document)).toContain("Ann");
    expect(pages(remote.document)).not.toContain("Draft");
    expect(bob.engine.takenIn(id)?.clashes).toEqual([]);
  });

  it("keeps the common version for as long as others' changes cannot come in", async () => {
    const { ann, bob, remote, id, read } = await withWords();
    await bob.platform.projects.put(change(await read(bob), addPage("p_bobpage1", "Bob")));
    // Another window replaces the stored project each time, or the disk is busy.
    const detach = bob.engine.attach(id, {
      busy: () => false,
      takeIn: async (make) => {
        make(await read(bob));
        return false;
      },
    });
    for (const name of ["One", "Two", "Three"]) {
      const page = addPage(`p_${name.toLowerCase()}page`, name);
      await ann.platform.projects.put(change(await read(ann), page));
      await ann.engine.pushNow(id);
      await bob.engine.news(id, remote.revision);
    }
    detach();
    await bob.engine.pushNow(id);
    await idle(bob, id);
    expect(bob.engine.getStatus(id).phase).toBe("idle");
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["One", "Two", "Three", "Bob"]));
  });

  it("two tabs of one person: what the other tab took in and added stays unsent, not forgotten", async () => {
    const { server, ann, bob, remote, id, read } = await withWords();
    // The other tab cannot send at the moment.
    const cut = {
      ok: false,
      error: { kind: "network", status: 0, code: "network", message: "" },
    } as const;
    const projects = { ...bob.api.projects, putDocument: async () => cut };
    const tab = createSyncEngine({
      api: { ...bob.api, projects } as typeof bob.api,
      platform: bob.platform,
      debounceMs: 60_000,
      backoffBaseMs: 60_000,
      ledger: createAssetLedger(undefined),
      whileNoEditor: async (write) => {
        await write();
        return true;
      },
    });
    // Unsent since the last change came in.
    await bob.platform.projects.put(change(await read(bob), addPage("p_bobpage1", "Bob")));
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await ann.engine.pushNow(id);
    server.state.stored = async () => {
      server.state.stored = async () => {};
      // The answer is still on its way: the other tab hears of the new version, and has a change.
      await bob.platform.projects.put(change(await read(bob), addPage("p_tabpage01", "Tab")));
      await tab.news(id, remote.revision);
    };
    await bob.engine.pushNow(id);
    expect((await bob.platform.projects.getSummary(id))?.cloud?.dirtySinceSync).toBe(true);
    tab.dispose();
    await bob.engine.pushNow(id);
    await idle(bob, id);
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["Ann", "Bob", "Tab"]));
  });

  it("a cloud that was set back to an older version is asked about, not asked for ever", async () => {
    const { server, bob, remote, id, read } = await withWords();
    remote.revision = 1;
    await bob.platform.projects.put(change(await read(bob), addPage("p_bobpage1", "Bob")));
    const puts = () => server.log.filter((l) => l.startsWith("PUT")).length;
    const before = puts();
    setTimeout(() => server.projects.clear(), 1500);
    await bob.engine.pushNow(id);
    expect(puts() - before).toBeLessThan(3);
    expect(bob.engine.getStatus(id).phase).toBe("conflict");
    expect(pages(await read(bob))).toContain("Bob");
  });

  it("waits for the update when the others have a newer Rune, and then goes on by itself", async () => {
    const { ann, bob, remote, id, read } = await withWords();
    await ann.platform.projects.put(change(await read(ann), addPage("p_annpage1", "Ann")));
    await ann.engine.pushNow(id);
    const known = remote.document;
    remote.document = { ...known, fromTheFuture: {} } as unknown as RuneDocument;
    await bob.platform.projects.put(change(await read(bob), addPage("p_bobpage1", "Bob")));
    await bob.engine.pushNow(id);
    expect(bob.engine.getStatus(id)).toMatchObject({
      phase: "error",
      message: expect.stringContaining("Update Rune"),
    });
    expect(pages(await read(bob))).toContain("Bob");
    remote.document = known;
    await bob.engine.pushNow(id);
    await idle(bob, id);
    expect(pages(remote.document)).toEqual(expect.arrayContaining(["Ann", "Bob"]));
  });

  it("five people typing: every word arrives, with few requests for each", async () => {
    const { server, ann, bob, remote, id, read } = await withWords();
    const people = [ann, bob];
    for (let i = 0; i < 3; i++) {
      const d = await device(server);
      await d.engine.download(remote.id);
      people.push(d);
    }
    // Everybody hears of every save, as over the stream.
    server.state.stored = async () => {
      const { revision } = remote;
      setTimeout(() => {
        for (const d of people) void d.engine.news(id, revision);
      }, 1);
    };
    const start = server.log.length;
    const rounds = 6;
    for (let round = 0; round < rounds; round++) {
      await Promise.all(
        people.map(async (d, i) => {
          const page = addPage(`p_five${i}x${round}`, `Five ${i} ${round}`);
          page.params = { ...(page.params as object), slug: `five-${i}-${round}` };
          const doc = await read(d);
          const next = change(doc, page);
          // As the editor does: what came in meanwhile is not written over.
          const { copy } = (await d.platform.projects.getSummary(id)) ?? {};
          const written = await d.platform.projects.put(
            (await read(d)) === doc ? next : change(await read(d), page),
            { when: (s) => s?.copy === copy },
          );
          if (!written) await d.platform.projects.put(change(await read(d), page));
          await d.engine.pushNow(id);
        }),
      );
      await new Promise((done) => setTimeout(done, 20));
    }
    for (const d of people) await idle(d, id);
    const requests = server.log.length - start;
    expect(pages(remote.document).filter((n) => n.startsWith("Five"))).toHaveLength(30);
    expect(requests / (people.length * rounds)).toBeLessThan(16);
    // Thirty saves on five devices: passes in 13 s on a busy PC.
  }, 60_000);
});

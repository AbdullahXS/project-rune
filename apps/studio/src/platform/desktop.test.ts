// @vitest-environment node
import "fake-indexeddb/auto";
import { createDocument } from "@rune/document";
import { describe, expect, it, vi } from "vitest";
import { type Call, createDesktopPlatform, takeOpenedFile } from "./desktop.ts";
import { type CloudLink, type PlatformAdapter, type ProjectSummary, sameCopy } from "./types.ts";
import { createWebPlatform } from "./web.ts";

/** In-memory double of the Rust commands, with the same wire format. */
function fakeRust() {
  const store = new Map<string, Uint8Array>();
  const saved: { name: string; bytes: Uint8Array }[] = [];
  const uploads = new Map<number, { name: string; pieces: number[] }>();
  let next = 0;
  const found = (bytes?: Uint8Array) =>
    (bytes ? new Uint8Array([1, ...bytes]) : new Uint8Array([0])).buffer;
  const call: Call = async (command, args, options) => {
    const a = (args ?? {}) as Record<string, string>;
    const h = options?.headers ?? {};
    switch (command) {
      case "store_get":
        return found(store.get(`${a.collection}/${a.key}`));
      case "store_put":
        return void store.set(`${h["x-collection"]}/${h["x-key"]}`, (args as Uint8Array).slice());
      case "store_delete":
        return void store.delete(`${a.collection}/${a.key}`);
      case "store_keys":
        return [...store.keys()]
          .filter((k) => k.startsWith(`${a.collection}/`))
          .map((k) => k.slice(k.indexOf("/") + 1));
      case "media_begin":
      case "save_begin": {
        const id = ++next;
        uploads.set(id, { name: h["x-name"] ?? "", pieces: [] });
        return id;
      }
      case "upload_append":
        return void uploads.get(Number(h["x-id"]))?.pieces.push(...(args as Uint8Array));
      case "upload_abort":
        return void uploads.delete(Number(a.id));
      case "media_commit":
      case "save_commit": {
        const up = uploads.get(Number(a.id));
        if (!up) throw new Error("unknown upload");
        uploads.delete(Number(a.id));
        const bytes = new Uint8Array(up.pieces);
        if (command === "media_commit") store.set(`media/${a.key}`, bytes);
        else saved.push({ name: up.name, bytes });
        return;
      }
      case "media_size":
        return store.get(`media/${a.key}`)?.length ?? null;
      case "media_read": {
        const { offset, length } = args as unknown as { offset: number; length: number };
        return store.get(`media/${a.key}`)?.slice(offset, offset + length).buffer;
      }
      case "take_opened_files": {
        const name = new TextEncoder().encode("Café.rune");
        return found(new Uint8Array([name.length, 0, 0, 0, ...name, 7, 8]));
      }
      case "project_file_forget":
        return;
      default:
        throw new Error(`unexpected ${command}`);
    }
  };
  return { call, store, saved, uploads };
}

let counter = 0;
const adapters: [string, () => PlatformAdapter][] = [
  ["web", () => createWebPlatform(`contract-${++counter}`)],
  ["desktop", () => createDesktopPlatform(fakeRust().call)],
];
const link: CloudLink = {
  remoteId: "r1",
  baseRevision: 3,
  lastSyncedAt: "2026-01-01T00:00:00.000Z",
  dirtySinceSync: false,
  changeSeq: 0,
};

describe.each(adapters)("%s platform contract", (_name, create) => {
  it("stores, lists and removes projects", async () => {
    const p = create();
    const doc = createDocument({ name: "One" });
    expect(await p.projects.get(doc.id)).toBeUndefined();
    await p.projects.put(doc);
    expect(await p.projects.get(doc.id)).toEqual(doc);
    expect(await p.projects.list()).toMatchObject([{ id: doc.id, name: "One", pageCount: 1 }]);
    await p.projects.remove(doc.id);
    expect(await p.projects.list()).toEqual([]);
  });

  it("puts a deleted project out of sight with its versions, and brings it back", async () => {
    const p = create();
    const doc = createDocument({ name: "One" });
    const names = async (list: Promise<ProjectSummary[]>) => (await list).map((s) => s.name);
    await p.projects.put(doc);
    await p.versions.add(doc, { reason: "manual", label: "First" });
    await p.projects.setDeleted(doc.id, "2026-01-01T00:00:00.000Z");
    expect(await names(p.projects.list())).toEqual([]);
    expect(await p.projects.deleted()).toMatchObject([
      { id: doc.id, name: "One", deletedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    await p.projects.setDeleted(doc.id, null);
    expect(await names(p.projects.list())).toEqual(["One"]);
    expect(await p.projects.deleted()).toEqual([]);
    expect(await p.versions.list(doc.id)).toMatchObject([{ label: "First" }]);
    // An editor that is still open stores its work: then the project is wanted again.
    await p.projects.setDeleted(doc.id, "2026-01-01T00:00:00.000Z");
    await p.projects.put(doc);
    expect(await names(p.projects.list())).toEqual(["One"]);
    await p.projects.setDeleted("d_missing00", null);
    expect(await names(p.projects.list())).toEqual(["One"]);
  });

  it("marks linked projects dirty on every write, even concurrent ones", async () => {
    const p = create();
    const doc = createDocument({ name: "Linked" });
    await p.projects.put(doc, { cloud: link });
    expect((await p.projects.getSummary(doc.id))?.cloud).toEqual(link);
    await Promise.all([p.projects.put(doc), p.projects.put(doc), p.projects.put(doc)]);
    expect((await p.projects.getSummary(doc.id))?.cloud).toMatchObject({
      dirtySinceSync: true,
      changeSeq: 3,
    });
    await p.projects.updateCloud(doc.id, () => null);
    expect((await p.projects.getSummary(doc.id))?.cloud).toBeUndefined();
    expect(await p.projects.updateCloud("d_missing00", () => link)).toBeUndefined();
  });

  it("asks in the same step as the write whether the project is still the one that was opened", async () => {
    const p = create();
    const doc = createDocument({ name: "One" });
    const named = (name: string) => ({ ...doc, meta: { ...doc.meta, name } });
    const summary = () => p.projects.getSummary(doc.id);
    expect(await p.projects.put(doc)).toBe(true);
    expect((await summary())?.copy).toBeUndefined();
    await p.projects.put(doc, { cloud: link });
    const opened = (await summary())?.copy;
    expect(opened).toBeTruthy();
    // Changes, and losing the cloud copy, do not make it another one.
    await p.projects.put(doc);
    await p.projects.updateCloud(doc.id, () => null);
    expect((await summary())?.copy).toBe(opened);
    const [taken, saved] = await Promise.all([
      p.projects.put(named("Theirs"), { cloud: link }),
      p.projects.put(named("Mine"), { when: (stored) => sameCopy(stored, opened) }),
    ]);
    expect([taken, saved]).toEqual([true, false]);
    expect(await summary()).toMatchObject({ name: "Theirs", cloud: link });
    expect(await p.projects.get(doc.id)).toMatchObject({ meta: { name: "Theirs" } });
    // Deleted meanwhile: an open editor still stores what it holds.
    await p.projects.remove(doc.id);
    const later = { when: (stored?: ProjectSummary) => sameCopy(stored, opened) };
    expect(await p.projects.put(doc, later)).toBe(true);
    expect(await p.projects.put(doc, later)).toBe(true);
  });

  it("keeps an earlier version and its files until the project is deleted", async () => {
    const p = createDesktopPlatform(fakeRust().call);
    const old = await p.blobs.put(new Uint8Array([7]), "image/png");
    const doc = createDocument({ name: "x" });
    await p.backups.put({ ...doc, meta: { ...doc.meta, name: old.sha256 } });
    await p.projects.put(doc);
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    await p.projects.remove(doc.id);
    expect(await p.backups.get(doc.id)).toBeUndefined();
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
  });

  it("keeps versions, and their files, until the project is deleted", async () => {
    const p = create();
    const doc = createDocument({ name: "One" });
    await p.projects.put(doc);
    const picture = await p.blobs.put(new Uint8Array([4, 5]), "image/png");
    const asset = { id: "a_pic00001", kind: "image", storage: { sha256: picture.sha256 } };
    const withPicture = { ...doc, assets: { a_pic00001: asset } } as unknown as typeof doc;
    const [first, second] = [
      await p.versions.add(withPicture, { reason: "auto", at: "2026-01-01T00:00:00.000Z" }),
      await p.versions.add(doc, { reason: "manual", label: "Sent" }),
    ];
    expect((await p.versions.list(doc.id)).map((v) => v.id)).toEqual([second.id, first.id]);
    expect(await p.versions.get(doc.id, first.id)).toEqual(withPicture);
    // No project mentions the picture any more, but the version does.
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    await p.versions.rename(doc.id, first.id, "With picture");
    expect((await p.versions.list(doc.id))[1]?.label).toBe("With picture");
    await p.versions.remove(doc.id, [second.id]);
    expect(await p.versions.get(doc.id, second.id)).toBeUndefined();

    await p.projects.remove(doc.id);
    expect(await p.versions.list(doc.id)).toEqual([]);
    expect(await p.versions.get(doc.id, first.id)).toBeUndefined();
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
  });

  it("keeps kits and collects only unused blobs", async () => {
    const p = create();
    const used = await p.blobs.put(new Uint8Array([1, 2]), "image/png");
    const unused = await p.blobs.put(new Uint8Array([3]), "font/woff2");
    expect(await p.blobs.get(used.sha256)).toEqual({
      sha256: used.sha256,
      mime: "image/png",
      bytes: new Uint8Array([1, 2]),
    });
    const { dna } = createDocument({ name: "x" });
    const at = "2026-01-01T00:00:00.000Z";
    await p.kits.put({ id: "kit1", name: used.sha256, dna, createdAt: at, updatedAt: at });
    const release = p.blobs.holdForEditor();
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    release();
    // Browsers free the cross-tab lock a moment later; until then a sweep safely does nothing.
    await vi.waitFor(async () => expect((await p.blobs.collectGarbage()).removed).toBe(1));
    expect(await p.blobs.has(used.sha256)).toBe(true);
    expect(await p.blobs.has(unused.sha256)).toBe(false);
    await p.kits.remove("kit1");
    expect(await p.kits.list()).toEqual([]);
  });
});

it("finds the versions again when their list is damaged", async () => {
  const { call, store } = fakeRust();
  const p = createDesktopPlatform(call);
  const doc = createDocument({ name: "One" });
  await p.projects.put(doc);
  const picture = await p.blobs.put(new Uint8Array([4, 5]), "image/png");
  const asset = { id: "a_pic00001", kind: "image", storage: { sha256: picture.sha256 } };
  const at = (updatedAt: string, assets = {}) =>
    ({ ...doc, assets, meta: { ...doc.meta, updatedAt } }) as unknown as typeof doc;
  const old = at("2026-01-01T00:00:00.000Z", { a_pic00001: asset });
  const [first, second] = [
    await p.versions.add(old, { reason: "auto" }),
    await p.versions.add(at("2026-01-02T00:00:00.000Z"), { reason: "auto" }),
  ];
  store.set(`history/${doc.id}`, new TextEncoder().encode('[{"id":"v_'));
  // Another project's version, and one that cannot be read either.
  await p.versions.add(createDocument({ name: "Two" }), { reason: "auto" });
  store.set(`versions/${doc.id}_v_torn`, new Uint8Array([1, 2, 3]));

  const found = await p.versions.list(doc.id);
  expect(found.map((v) => v.id)).toEqual([second.id, first.id]);
  expect(found[1]).toMatchObject({ at: "2026-01-01T00:00:00.000Z", pages: 1 });
  expect((await p.blobs.collectGarbage()).removed).toBe(0);
  // Nobody knows any more which ones a person made, so none is thinned out by itself.
  expect(found.every((v) => v.reason === "manual")).toBe(true);

  const third = await p.versions.add(doc, { reason: "auto" });
  expect((await p.versions.list(doc.id)).map((v) => v.id)).toEqual([third.id, second.id, first.id]);
  expect(await p.versions.get(doc.id, first.id)).toEqual(old);
});

describe("desktop specifics", () => {
  it("deletes a project whose summary was lost", async () => {
    const { call, store } = fakeRust();
    const p = createDesktopPlatform(call);
    const doc = createDocument({ name: "One" });
    await p.projects.put(doc);
    store.delete(`summaries/${doc.id}`);
    expect(await p.projects.list()).toMatchObject([{ name: "One" }]);
    await p.projects.setDeleted(doc.id, "2026-01-01T00:00:00.000Z");
    expect(await p.projects.list()).toEqual([]);
    expect(await p.projects.deleted()).toMatchObject([{ name: "One" }]);
  });

  it("stores a media file again that a collection is just deleting", async () => {
    const rust = fakeRust();
    const film = new Blob([new Uint8Array([9, 9, 9])]);
    let again: Promise<unknown> | undefined;
    const p: PlatformAdapter = createDesktopPlatform(async (command, args, options) => {
      if (command === "store_delete" && !again) {
        p.blobs.holdForEditor();
        again = p.blobs.putFile(film, "video/mp4");
        await new Promise((done) => setTimeout(done, 20));
      }
      return rust.call(command, args, options);
    });
    const { sha256 } = await p.blobs.putFile(film, "video/mp4");
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
    await again;
    expect(await p.blobs.has(sha256)).toBe(true);
  });

  it("lists a project whose summary was lost and returns damaged data raw", async () => {
    const rust = fakeRust();
    const p = createDesktopPlatform(rust.call);
    const doc = createDocument({ name: "Survivor" });
    await p.projects.put(doc);
    rust.store.delete(`summaries/${doc.id}`);
    expect(await p.projects.list()).toMatchObject([{ id: doc.id, name: "Survivor" }]);
    rust.store.set(`documents/${doc.id}`, new TextEncoder().encode('{"half'));
    expect(await p.projects.get(doc.id)).toBe('{"half');
  });

  it("never says that the cloud's changes are in a document that was not written", async () => {
    const rust = fakeRust();
    const doc = createDocument({ name: "Before" });
    await createDesktopPlatform(rust.call).projects.put(doc, { cloud: link });
    // The app dies after the first of the two writes, whichever that is.
    for (const cloud of [{ ...link, baseRevision: 4 }, undefined]) {
      let writes = 0;
      const { projects } = createDesktopPlatform(async (command, args, options) => {
        if (command === "store_put" && ++writes > 1) throw "gone";
        return rust.call(command, args, options);
      });
      const next = { ...doc, meta: { ...doc.meta, name: cloud ? "Theirs" : "Mine" } };
      await expect(projects.put(next, cloud && { cloud })).rejects.toBeTruthy();
      const again = createDesktopPlatform(rust.call).projects;
      const stored = (await again.get(doc.id)) as typeof doc;
      const summary = await again.getSummary(doc.id);
      expect(stored.meta.name).toBe("Theirs");
      expect(summary?.cloud?.baseRevision).toBe(3);
      if (!cloud) expect(summary?.cloud?.dirtySinceSync).toBe(true);
    }
  });

  it("passes file names and content through the binary format", async () => {
    const rust = fakeRust();
    await createDesktopPlatform(rust.call).files.save(new Blob(["hi"]), "Café.rune");
    expect(rust.saved[0]?.name).toBe("436166c3a92e72756e65");
    const file = (await takeOpenedFile(rust.call)) as File;
    expect(file.name).toBe("Café.rune");
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([7, 8]);
  });

  it("names a project that is kept in the file, and writes that file in one step", async () => {
    const known = new Uint8Array([3, ...new TextEncoder().encode("d_1")]).buffer;
    expect(await takeOpenedFile(async () => known)).toEqual({ project: "d_1" });

    const asked: unknown[] = [];
    let fails = false;
    const call: Call = async (command, args) => {
      asked.push(args instanceof Uint8Array ? [command, args.length] : [command, args]);
      if (command === "project_file_begin") return 7;
      if (command === "project_file_commit" && fails) throw "The disk is gone.";
    };
    const { projectFiles } = createDesktopPlatform(call);
    await projectFiles?.write("d_1", new Blob(["abc"]), "2026-12-29");
    expect(asked).toEqual([
      ["project_file_begin", { project: "d_1", over: false }],
      ["upload_append", 3],
      ["project_file_commit", { project: "d_1", id: 7, version: "2026-12-29", over: false }],
    ]);
    fails = true;
    await expect(projectFiles?.write("d_1", new Blob(["abc"]), "", true)).rejects.toBeTruthy();
    expect(asked.at(-1)).toEqual(["upload_abort", { id: 7 }]);
  });
});

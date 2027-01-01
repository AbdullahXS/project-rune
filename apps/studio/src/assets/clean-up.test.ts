// @vitest-environment node
import {
  type Asset,
  commit,
  createDocument,
  createId,
  loadDocument,
  type RuneDocument,
} from "@rune/document";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformAdapter } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";
import { choiceKey, freed, planCleanUp, runCleanUp } from "./clean-up.ts";
import { withoutLost } from "./old-versions.ts";
import { unusedAssets, usedAssets } from "./used.ts";

let platform: PlatformAdapter;
let count = 0;
const nothing = new Map<string, string>();
beforeEach(() => {
  platform = createWebPlatform(`clean-${++count}`);
});
afterEach(() => vi.unstubAllGlobals());

/** A stored picture. The same `content` gives the same file. */
async function picture(content: string, name = content): Promise<Asset & { kind: "image" }> {
  const info = await platform.blobs.put(new TextEncoder().encode(content), "image/png");
  return {
    id: createId("a"),
    kind: "image",
    name,
    origin: "upload",
    storage: {
      key: `local/${info.sha256}`,
      mime: "image/png",
      bytes: info.size,
      width: 4,
      height: 3,
      sha256: info.sha256,
    },
  };
}

/** A project that holds `unused` and shows `used`. */
function project(name: string, unused: Asset[], used: Asset[] = []): RuneDocument {
  const doc = createDocument({ name });
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const section = createId("n");
  const result = commit(
    doc,
    [
      ...[...unused, ...used].map((asset) => ({ type: "asset.add", params: { asset } })),
      { type: "node.insert", params: { parentId, node: { id: section, type: "section" } } },
      ...used.map((asset) => ({
        type: "node.insert",
        params: {
          parentId: section,
          node: { type: "image", props: { assetId: asset.id } },
        },
      })),
    ],
    { actor: "user" },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}
const save = async (doc: RuneDocument) => {
  await platform.projects.put(doc);
  return doc;
};
const sha = (a: Asset) => (a.kind === "vector" ? "" : a.storage.sha256);
const has = (a: Asset) => platform.blobs.has(sha(a));
const plan = () => planCleanUp(platform, nothing);
const offered = async () =>
  (await plan()).projects.flatMap((p) => p.removable.map((r) => r.asset.name));
/** Everything there could be chosen, also what is not offered. */
const everything = (...docs: RuneDocument[]) =>
  new Set(docs.flatMap((d) => Object.keys(d.assets).map((id) => choiceKey(d.id, id))));

describe("clean-up", () => {
  it("removes what one project holds unused, and nothing it shows", async () => {
    const [gone, shown] = [await picture("gone"), await picture("shown")];
    const doc = await save(project("Poster", [gone], [shown]));
    const found = await plan();
    expect(found.projects.map((p) => p.removable.map((r) => r.asset.name))).toEqual([["gone"]]);
    const chosen = everything(doc);
    expect(freed(found, chosen)).toBe(4);
    expect(await runCleanUp(platform, chosen, nothing)).toMatchObject({
      ok: true,
      assets: 1,
      files: 1,
      bytes: 4,
      skipped: [],
    });
    expect([await has(gone), await has(shown)]).toEqual([false, true]);
    const left = (await platform.projects.get(doc.id)) as RuneDocument;
    expect(Object.keys(left.assets)).toEqual([shown.id]);
  });

  it("removes only what was chosen", async () => {
    const [a, b] = [await picture("a"), await picture("b")];
    const doc = await save(project("Poster", [a, b]));
    await runCleanUp(platform, new Set([choiceKey(doc.id, a.id)]), nothing);
    expect([await has(a), await has(b)]).toEqual([false, true]);
  });

  it("keeps a file another project shows", async () => {
    const a = await picture("logo");
    const doc = await save(project("Old", [a]));
    await save(project("Shop", [], [{ ...a, id: createId("a") }]));
    const { projects } = await plan();
    expect(projects[0]?.removable).toEqual([]);
    expect(projects[0]?.kept[0]?.why).toBe("Shop");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
    expect(((await platform.projects.get(doc.id)) as RuneDocument).assets[a.id]).toBeDefined();
  });

  it("keeps the files of a deleted project that may come back", async () => {
    const [shown, old] = [await picture("shown"), await picture("old")];
    const bin = await save(project("Bin", [], [shown]));
    await platform.versions.add(
      { ...project("Before", [], [old]), id: bin.id },
      { reason: "auto" },
    );
    await platform.projects.setDeleted(bin.id, "2026-01-01T00:00:00.000Z");
    const doc = await save(project("Mine", [shown, old]));
    expect(await offered()).toEqual([]);
    await runCleanUp(platform, everything(doc), nothing);
    expect([await has(shown), await has(old)]).toEqual([true, true]);
  });

  it("frees a file two projects hold unused only when both let go", async () => {
    const a = await picture("twice");
    const one = await save(project("One", [a]));
    const two = await save(project("Two", [{ ...a, id: createId("a") }]));
    const first = everything(one);
    expect(freed(await plan(), first)).toBe(0);
    await runCleanUp(platform, first, nothing);
    expect(await has(a)).toBe(true);
    await runCleanUp(platform, everything(two), nothing);
    expect(await has(a)).toBe(false);
  });

  it.each([
    ["templates", "a template"],
    ["my-assets", "My assets"],
    ["shared-parts", "a shared part"],
    ["own-brushes", "a brush of your own"],
  ])("keeps a file named in %s", async (collection, why) => {
    const a = await picture("named");
    const doc = await save(project("Poster", [a]));
    await platform.records.put(collection, "one", { v: 1, inside: { deep: [sha(a)] } });
    expect((await plan()).projects[0]?.kept[0]?.why).toBe(why);
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it("keeps a file named by a record it does not know", async () => {
    const [a, b] = [await picture("theirs"), await picture("free")];
    const doc = await save(project("Poster", [a, b]));
    await platform.records.put("some-other-track", "one", { file: sha(a) });
    await runCleanUp(platform, everything(doc), nothing);
    expect([await has(a), await has(b)]).toEqual([true, false]);
  });

  it("keeps a file a brand kit names", async () => {
    const a = await picture("brand");
    const doc = await save(project("Poster", [a]));
    await platform.kits.put({
      id: "k1",
      name: "House",
      dna: { file: sha(a) } as never,
      createdAt: "",
      updatedAt: "",
    });
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("the kit House");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it("offers a file that automatic versions only list, and leaves their text alone", async () => {
    const [a, b] = [await picture("listed"), await picture("not chosen")];
    const doc = await save(project("Poster", [a, b]));
    const { id } = await platform.versions.add(doc, { reason: "auto" });
    await platform.versions.add(doc, { reason: "auto" });
    expect(await offered()).toEqual(["listed", "not chosen"]);
    expect((await plan()).projects[0]?.removable[0]?.inVersions).toBe(true);
    const only = new Set([choiceKey(doc.id, a.id)]);
    expect(await runCleanUp(platform, only, nothing)).toMatchObject({ files: 1, bytes: 6 });
    expect([await has(a), await has(b)]).toEqual([false, true]);
    expect(await platform.versions.get(doc.id, id)).toEqual(doc);

    // It can still be looked at and brought back, without the entry whose file is gone.
    const loaded = loadDocument(await platform.versions.get(doc.id, id));
    if (!loaded.ok) throw new Error(loaded.message);
    const then = await withoutLost(loaded.doc, platform.blobs);
    const now = loadDocument(await platform.projects.get(doc.id));
    if (!now.ok) throw new Error(now.message);
    const back = commit(now.doc, [{ type: "version.restore", params: { document: then } }], {
      actor: "user",
    });
    expect(back.ok && Object.keys(back.doc.assets)).toEqual([b.id]);
  });

  it("keeps a file that one automatic version still shows", async () => {
    const a = await picture("shown then");
    const doc = await save(project("Poster", [a]));
    await platform.versions.add(doc, { reason: "auto" });
    await platform.versions.add({ ...project("Poster", [], [a]), id: doc.id }, { reason: "auto" });
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("an earlier version of Poster");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it("keeps a file that a version of another project shows", async () => {
    const a = await picture("shown there");
    const doc = await save(project("Poster", [a]));
    const other = await save(project("Shop", []));
    const then = { ...project("Shop", [], [{ ...a, id: createId("a") }]), id: other.id };
    await platform.versions.add(then, { reason: "auto" });
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("an earlier version of Shop");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it.each([
    { reason: "manual", label: "Approved" },
    { reason: "auto", label: "Named later" },
    { reason: "restore" },
  ] as const)("keeps a file listed in a version of kind $reason $label", async (info) => {
    const a = await picture("earlier");
    const doc = await save(project("Poster", [a]));
    await platform.versions.add(doc, info);
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("an earlier version of Poster");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it.each([
    ["is damaged", async () => ({ nodes: "?" })],
    ["is gone", async () => undefined],
    ["belongs to a newer Rune", async () => ({ schemaVersion: 9999 })],
    [
      "cannot be reached",
      async () => {
        throw new Error("disk");
      },
    ],
  ])("keeps everything a version names that %s", async (_how, get) => {
    const a = await picture("unknown");
    const doc = await save(project("Poster", [a]));
    await platform.versions.add(doc, { reason: "auto" });
    platform.versions.get = get;
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("an earlier version of Poster");
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it("keeps a file when the version is named between the list and the removal", async () => {
    const a = await picture("just named");
    const doc = await save(project("Poster", [a]));
    const { id } = await platform.versions.add(doc, { reason: "auto" });
    const { collectGarbage } = platform.blobs;
    platform.blobs.collectGarbage = async (...args) => {
      await platform.versions.rename(doc.id, id, "Approved");
      return collectGarbage(...args);
    };
    await runCleanUp(platform, everything(doc), nothing);
    expect(await has(a)).toBe(true);
  });

  it("keeps a file the last good copy still shows, and lightens one that does not", async () => {
    const [a, b] = [await picture("wanted"), await picture("never")];
    const doc = await save(project("Poster", [a, b]));
    await platform.backups.put({ ...project("Poster", [b], [a]), id: doc.id });
    expect(await offered()).toEqual(["never"]);
    expect((await plan()).projects[0]?.kept[0]?.why).toBe("the last good copy of Poster");
    await runCleanUp(platform, everything(doc), nothing);
    expect([await has(a), await has(b)]).toEqual([true, false]);
    const backup = (await platform.backups.get(doc.id)) as RuneDocument;
    expect(Object.keys(backup.assets)).toEqual([a.id]);
  });

  it("keeps a file of the clipboard or of changes not stored yet", async () => {
    const a = await picture("copied");
    const doc = await save(project("Poster", [a]));
    const device = new Map([[sha(a), "the clipboard"]]);
    expect((await planCleanUp(platform, device)).projects[0]?.kept[0]?.why).toBe("the clipboard");
    await runCleanUp(platform, everything(doc), device);
    expect(await has(a)).toBe(true);
  });

  it("removes nothing at all while one project cannot be read", async () => {
    const a = await picture("free");
    const doc = await save(project("Poster", [a]));
    const broken = await save(project("Broken", []));
    // What a newer Rune, or a damaged disk, leaves behind.
    await platform.projects.put({ ...broken, nodes: { n_x: { nonsense: true } } } as never);
    expect(await plan()).toEqual({
      damaged: [{ kind: "project", id: broken.id, name: "Broken" }],
      open: false,
      projects: [],
      onlyListed: new Map(),
    });
    expect(await runCleanUp(platform, everything(doc), nothing)).toMatchObject({
      ok: false,
      reason: "damaged",
    });
    expect(await has(a)).toBe(true);
    expect(((await platform.projects.get(doc.id)) as RuneDocument).assets[a.id]).toBeDefined();
  });

  it("tells a project of a newer Rune from a broken one, and removes nothing either", async () => {
    const a = await picture("free");
    const doc = await save(project("Poster", [a]));
    const later = await save(project("Later", []));
    await platform.projects.put({ ...later, schemaVersion: 9999 } as never);
    expect((await plan()).damaged).toEqual([
      { kind: "project", id: later.id, name: "Later", newer: true },
    ]);
    expect((await runCleanUp(platform, everything(doc), nothing)).ok).toBe(false);
    expect(await has(a)).toBe(true);
  });

  it.each(["backup", "history", "record"])(
    "removes nothing while a %s cannot be read",
    async (kind) => {
      const a = await picture("free");
      const doc = await save(project("Poster", [a]));
      if (kind === "backup") await platform.backups.put({ id: doc.id, assets: "?" } as never);
      if (kind === "history") platform.versions.list = async () => ({ broken: true }) as never;
      if (kind === "record") await platform.records.put("templates", "t1", null);
      expect((await plan()).damaged[0]?.kind).toBe(kind);
      expect((await runCleanUp(platform, everything(doc), nothing)).ok).toBe(false);
      expect(await has(a)).toBe(true);
    },
  );

  it("removes nothing while a second window has a project open", async () => {
    const a = await picture("free");
    const doc = await save(project("Poster", [a]));
    vi.stubGlobal("navigator", {
      locks: {
        query: async () => ({ held: [{ name: "rune-editor:rune", mode: "shared" }], pending: [] }),
        request: async () => {
          throw new Error("must not be asked");
        },
      },
    });
    expect(await plan()).toMatchObject({ damaged: [], open: true, projects: [] });
    expect(await runCleanUp(platform, everything(doc), nothing)).toMatchObject({ reason: "open" });
    vi.unstubAllGlobals();
    expect(await has(a)).toBe(true);
  });

  it("does not trust a list that has grown old", async () => {
    const a = await picture("came back");
    const doc = await save(project("Poster", [a]));
    const chosen = everything(doc);
    expect(await offered()).toEqual(["came back"]);
    // Placed again in another tab, between the list and the press on the button.
    await save({ ...project("Poster", [], [a]), id: doc.id });
    expect(await runCleanUp(platform, chosen, nothing)).toMatchObject({ assets: 0, files: 0 });
    expect(await has(a)).toBe(true);
  });
});

describe("what a project needs", () => {
  it("includes the original of an adjusted picture and its mask", async () => {
    const [source, mask, other] = [await picture("s"), await picture("m"), await picture("o")];
    const copy = {
      ...(await picture("c")),
      edit: { source: source.id, adjust: { mask: { asset: mask.id } } },
    } as Asset;
    const doc = project("P", [source, mask, other], []);
    const all = { ...doc, assets: { ...doc.assets, [copy.id]: copy } };
    expect(unusedAssets(all).length).toBe(4);
    const shown = project("P", [source, mask, other], [copy]);
    expect([...usedAssets(shown)].sort()).toEqual([source.id, mask.id, copy.id].sort());
  });
});

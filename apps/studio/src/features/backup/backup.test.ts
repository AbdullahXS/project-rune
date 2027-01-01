// @vitest-environment node
import { commit, createDocument, createId, loadDocument, type RuneDocument } from "@rune/document";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { choiceKey, runCleanUp } from "../../assets/clean-up.ts";
import type { BrandKit, CloudLink, PlatformAdapter } from "../../platform/types.ts";
import { createWebPlatform } from "../../platform/web.ts";
import { openZip, writeZip } from "../zip.ts";
import { makeBackup, restoreBackup } from "./backup.ts";

/** What the device remembers for a person. Node has no storage of its own to test with. */
let settings: Record<string, string> = {};
beforeEach(() => {
  settings = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => settings[key] ?? null,
    setItem: (key: string, value: string) => {
      settings[key] = value;
    },
  });
});

const device = () => createWebPlatform(`backup-${Math.random()}`);
const named = (doc: RuneDocument, name: string): RuneDocument => ({
  ...doc,
  meta: { ...doc.meta, name },
});
const picture = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

/** A project with a picture, two earlier versions and a brand kit. */
async function filled(platform: PlatformAdapter) {
  const file = await platform.blobs.put(picture, "image/png");
  const start = createDocument({ name: "Shop" });
  const doc: RuneDocument = {
    ...start,
    assets: {
      a_logo01: {
        id: "a_logo01",
        name: "Logo",
        kind: "image",
        origin: "upload",
        storage: {
          key: "logo.png",
          mime: "image/png",
          bytes: file.size,
          width: 1,
          height: 1,
          sha256: file.sha256,
        },
      },
    },
  };
  await platform.projects.put(doc);
  await platform.versions.add(named(doc, "First"), { reason: "auto", at: "2026-01-01T00:00:00Z" });
  await platform.versions.add(named(doc, "Second"), {
    reason: "manual",
    label: "Shown to the client",
    at: "2026-02-01T00:00:00Z",
  });
  const kit: BrandKit = {
    id: "k_1",
    name: "House",
    dna: doc.dna,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
  await platform.kits.put(kit);
  await platform.records.put("my-assets", file.sha256, { name: "Logo", sha256: file.sha256 });
  // Of a track this file knows nothing about.
  await platform.records.put("somebody-elses", "x", [1, 2]);
  return { doc, kit, sha: file.sha256 };
}

/** Everything on the device, to see that nothing of it changed. */
async function everything(platform: PlatformAdapter) {
  const projects = await platform.projects.list();
  return {
    projects: await Promise.all(projects.map(async (p) => [p, await platform.projects.get(p.id)])),
    versions: await Promise.all(projects.map((p) => platform.versions.list(p.id))),
    kits: await platform.kits.list(),
    records: await Promise.all(
      (await platform.records.collections()).map((name) => platform.records.list(name)),
    ),
    settings: { ...settings },
  };
}

describe("a backup of everything", () => {
  it("comes back on an empty device with versions, kits, files and dates", async () => {
    const from = device();
    const { doc, kit, sha } = await filled(from);
    localStorage.setItem("rune.theme", "dark");
    localStorage.setItem("rune.appearance", '{"size":120}');
    localStorage.setItem("rune.server", "https://rune.example.com");
    const steps: number[] = [];
    const backup = await makeBackup(from, { onStep: (n) => steps.push(n) });
    expect(backup).toMatchObject({ projects: 1, missing: [] });
    expect(backup.name).toMatch(/^Rune-\d{4}-\d\d-\d\d\.runebackup$/);
    expect(steps.at(-1)).toBe(1);

    const to = device();
    settings = {};
    localStorage.setItem("rune.theme", "light");
    const result = await restoreBackup(to, backup.file);
    expect(result).toEqual({
      ok: true,
      added: ["Shop"],
      copies: [],
      stayed: [],
      damaged: [],
      damagedVersions: 0,
      missing: [],
      kits: { added: 1, stayed: 0 },
      records: { added: 2, stayed: 0 },
      files: { added: 1, stayed: 0 },
      settings: { added: 1, stayed: 1 },
    });
    // A choice made here stays, and what belongs to the other device stays there.
    expect({ ...settings }).toEqual({ "rune.theme": "light", "rune.appearance": '{"size":120}' });
    expect(await to.projects.get(doc.id)).toEqual(await from.projects.get(doc.id));
    expect((await to.projects.getSummary(doc.id))?.updatedAt).toBe(
      (await from.projects.getSummary(doc.id))?.updatedAt,
    );
    expect((await to.blobs.get(sha))?.bytes).toEqual(picture);
    expect(await to.kits.get("k_1")).toEqual(kit);
    expect(await to.records.get("my-assets", sha)).toEqual({ name: "Logo", sha256: sha });
    expect(await to.records.get("somebody-elses", "x")).toEqual([1, 2]);
    const versions = await to.versions.list(doc.id);
    expect(versions.map((v) => [v.at, v.label, v.reason])).toEqual([
      ["2026-02-01T00:00:00Z", "Shown to the client", "manual"],
      ["2026-01-01T00:00:00Z", "", "auto"],
    ]);
    expect(versions[0]?.files).toEqual([sha]);
    expect(await to.versions.get(doc.id, versions[1]!.id)).toMatchObject({
      meta: { name: "First" },
    });
  });

  /** The project holds a picture it does not show, and has one automatic version. */
  async function withVersion(platform: PlatformAdapter, shown: boolean) {
    const { doc, sha } = await filled(platform);
    const others = await platform.versions.list(doc.id);
    await platform.versions.remove(
      doc.id,
      others.map((v) => v.id),
    );
    await platform.records.remove("my-assets", sha);
    const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
    const section = { id: createId("n"), type: "section" };
    const image = { type: "image", props: { assetId: "a_logo01" } };
    const placed = commit(
      doc,
      [
        { type: "node.insert", params: { parentId, node: section } },
        { type: "node.insert", params: { parentId: section.id, node: image } },
      ],
      { actor: "user" },
    );
    if (!placed.ok) throw new Error(placed.error.message);
    const { id } = await platform.versions.add(shown ? placed.doc : doc, { reason: "auto" });
    return { doc, sha, id };
  }
  /** As after a damaged disk: the file is named, but not there. */
  const lose = (platform: PlatformAdapter, sha: string) => {
    const { has, get, getFile } = platform.blobs;
    platform.blobs.has = async (s) => s !== sha && has(s);
    platform.blobs.get = async (s) => (s === sha ? undefined : get(s));
    platform.blobs.getFile = async (s) => (s === sha ? undefined : getFile(s));
  };

  it("misses nothing after a clean-up, and its old versions open again", async () => {
    const from = device();
    const { doc, sha, id } = await withVersion(from, false);
    const chosen = new Set([choiceKey(doc.id, "a_logo01")]);
    expect(await runCleanUp(from, chosen, new Map())).toMatchObject({ ok: true, files: 1 });
    expect(await from.blobs.has(sha)).toBe(false);
    const before = await from.versions.get(doc.id, id);
    const backup = await makeBackup(from);
    expect(backup.missing).toEqual([]);
    expect(await from.versions.get(doc.id, id)).toEqual(before);

    const to = device();
    expect(await restoreBackup(to, backup.file)).toMatchObject({
      ok: true,
      added: ["Shop"],
      damagedVersions: 0,
      missing: [],
    });
    const [version] = await to.versions.list(doc.id);
    const old = loadDocument(await to.versions.get(doc.id, version!.id));
    expect(old.ok && old.doc.assets).toEqual({});
    expect(old.ok && old.doc.pageOrder).toEqual(doc.pageOrder);
  });

  it("names a file as missing that an old version shows", async () => {
    const platform = device();
    const { doc, sha } = await withVersion(platform, true);
    // The project itself no longer has it, so that only the version can tell.
    await platform.projects.put({ ...doc, assets: {} });
    lose(platform, sha);
    expect((await makeBackup(platform)).missing).toEqual(["1 file"]);
  });

  it("names a file as missing that the project itself lists, shown or not", async () => {
    const platform = device();
    const { sha } = await withVersion(platform, false);
    lose(platform, sha);
    expect((await makeBackup(platform)).missing).toEqual(["1 file"]);
  });

  it("never changes what is there, and restoring twice adds nothing", async () => {
    const platform = device();
    const { doc, sha } = await filled(platform);
    const backup = await makeBackup(platform);
    const before = await everything(platform);
    expect(await restoreBackup(platform, backup.file)).toMatchObject({
      stayed: ["Shop"],
      added: [],
      copies: [],
      kits: { added: 0, stayed: 1 },
      records: { added: 0, stayed: 2 },
      files: { added: 0, stayed: 1 },
    });
    expect(await everything(platform)).toEqual(before);
    expect(await platform.versions.list(doc.id)).toHaveLength(2);

    await platform.projects.put(named(doc, "Shop, changed"));
    await platform.records.put("my-assets", sha, { name: "Renamed", sha256: sha });
    expect(await restoreBackup(platform, backup.file)).toMatchObject({
      copies: ["Shop (from backup)"],
      added: [],
      stayed: [],
    });
    const names = async () => (await platform.projects.list()).map((p) => p.name).sort();
    expect(await names()).toEqual(["Shop (from backup)", "Shop, changed"]);
    expect(await platform.projects.get(doc.id)).toMatchObject({ meta: { name: "Shop, changed" } });
    expect(await platform.records.get("my-assets", sha)).toMatchObject({ name: "Renamed" });
    const copy = (await platform.projects.list()).find((p) => p.id !== doc.id)!;
    expect(await platform.versions.list(copy.id)).toHaveLength(2);

    // That copy is known again: no second one, however often it is restored.
    expect(await restoreBackup(platform, backup.file)).toMatchObject({
      copies: [],
      stayed: ["Shop (from backup)"],
    });
    expect(await names()).toHaveLength(2);
  });

  it("adds a project beside one that another tab stored in the meantime", async () => {
    const from = device();
    const { doc } = await filled(from);
    const backup = await makeBackup(from);
    const to = device();
    const get = to.projects.get;
    to.projects.get = async (id) => {
      to.projects.get = get;
      const none = await get(id);
      await to.projects.put(named(doc, "Newer"));
      return none;
    };
    expect(await restoreBackup(to, backup.file)).toMatchObject({ copies: ["Shop (from backup)"] });
    expect(await to.projects.get(doc.id)).toMatchObject({ meta: { name: "Newer" } });
  });

  it("holds no sign-in, no server and no key", async () => {
    const from = device();
    const { doc } = await filled(from);
    const planted = "sk-planted-0123456789";
    const cloud = { note: planted } as unknown as CloudLink;
    await from.projects.put(doc, { cloud });
    for (const key of ["rune.ai-online", "rune.server", "rune.token", "rune.leftover.d_1", "other"])
      localStorage.setItem(key, planted);
    localStorage.setItem("rune.theme", "dark");
    const zip = await openZip((await makeBackup(from)).file, 100);
    let all = "";
    for (const entry of zip.entries) {
      const raw = await zip.raw(entry);
      const plain = entry.name.endsWith(".gz")
        ? new Response(raw.stream().pipeThrough(new DecompressionStream("gzip")))
        : raw;
      all += `${entry.name}\n${await plain.text()}\n`;
    }
    // The search finds what is in it.
    expect(all).toContain('"rune.theme":"dark"');
    expect(all).toContain("Shown to the client");
    expect(all).not.toContain(planted);
  });

  it("keeps a damaged project from stopping the others, and names it", async () => {
    const from = device();
    await filled(from);
    const broken = createDocument({ name: "Broken" });
    await from.projects.put({ ...broken, pages: 7 } as unknown as RuneDocument);
    const backup = await makeBackup(from);
    expect(backup.missing).toEqual(["Broken: kept as it is, but damaged"]);
    const result = await restoreBackup(device(), backup.file);
    expect(result).toMatchObject({ ok: true, added: ["Shop"], damaged: ["Broken"] });
  });

  it("never makes a backup that cannot be restored, however large a design is", async () => {
    const from = device();
    await filled(from);
    const sized = (name: string, megabytes: number) =>
      ({ ...createDocument({ name }), pages: "x".repeat(megabytes * 1024 ** 2) }) as never;
    await from.projects.put(sized("Large", 45));
    await from.projects.put(sized("Huge", 70));
    const backup = await makeBackup(from);
    expect(backup.projects).toBe(2);
    expect(backup.missing.toSorted()).toEqual([
      "Huge: too large for a backup",
      "Large: kept as it is, but damaged",
    ]);
    const result = await restoreBackup(device(), backup.file);
    expect(result).toMatchObject({ ok: true, added: ["Shop"], damaged: ["Large"] });
  });

  it("brings back a project that lies among the deleted ones", async () => {
    const from = device();
    const { doc } = await filled(from);
    const backup = await makeBackup(from);
    await from.projects.setDeleted(doc.id, "2026-01-01T00:00:00.000Z");
    expect(await restoreBackup(from, backup.file)).toMatchObject({ ok: true, stayed: ["Shop"] });
    expect(await from.projects.list()).toMatchObject([{ id: doc.id, name: "Shop" }]);
  });

  it("names what cannot be read, and packs the rest", async () => {
    const from = device();
    const { doc } = await filled(from);
    const lost = createDocument({ name: "Lost" });
    await from.projects.put(lost);
    const { projects, versions, blobs, records } = from;
    const [first] = await versions.list(doc.id);
    const fails = async () => {
      throw new Error("The disk could not be read");
    };
    const { get } = projects;
    projects.get = (id) => (id === lost.id ? fails() : get(id));
    const old = versions.get;
    versions.get = (id, version) => (version === first!.id ? fails() : old(id, version));
    const all = records.list;
    records.list = (name) => (name === "somebody-elses" ? fails() : all(name));
    blobs.getFile = fails;
    blobs.unreadable = async () => [
      "documents/d_gone",
      "history/d_gone",
      "kits/k_2",
      "records/a_b",
    ];
    const backup = await makeBackup(from);
    expect(backup.projects).toBe(1);
    expect(backup.missing.toSorted()).toEqual([
      "1 file",
      "Brand kit k_2",
      "Lost",
      "Project d_gone",
      "Project d_gone: earlier versions",
      "Saved: a, b",
      "Saved: somebody-elses",
      "Shop: version of 2026-02-01",
    ]);
    const result = await restoreBackup(device(), backup.file);
    expect(result).toMatchObject({ added: ["Shop"], missing: backup.missing });
  });

  it("leaves out a file that is not what it was", async () => {
    const from = device();
    await filled(from);
    from.blobs.getFile = async () => new Blob([new Uint8Array([1])], { type: "image/png" });
    const backup = await makeBackup(from);
    expect(backup.missing).toEqual(["1 file"]);
    expect(await restoreBackup(device(), backup.file)).toMatchObject({ added: ["Shop"] });
  });

  it("changes nothing when the file is damaged, wherever that is", async () => {
    const from = device();
    const { doc, sha } = await filled(from);
    localStorage.setItem("rune.theme", "dark");
    const bytes = new Uint8Array(await (await makeBackup(from)).file.arrayBuffer());
    settings = {};
    const to = device();
    await to.projects.put(createDocument({ name: "Here already" }));
    const before = await everything(to);
    // The file cut short, and one byte after another turned over.
    const damaged = [0.5, 0.9].map((share) => bytes.slice(0, bytes.length * share));
    for (let at = 40; at < bytes.length; at += 97) {
      const copy = bytes.slice();
      copy[at] = copy[at]! ^ 0xff;
      damaged.push(copy);
    }
    let refused = 0;
    for (const copy of damaged) {
      const result = await restoreBackup(to, new Blob([copy]));
      if (result.ok) {
        // That byte says nothing, like the date of an entry: then everything came back.
        expect(result).toMatchObject({
          added: ["Shop"],
          kits: { added: 1 },
          records: { added: 2 },
          settings: { added: 1 },
          damaged: [],
        });
        await to.projects.remove(doc.id);
        await to.kits.remove("k_1");
        await to.records.remove("my-assets", sha);
        await to.records.remove("somebody-elses", "x");
        settings = {};
        continue;
      }
      refused++;
      expect(await everything(to)).toEqual(before);
      if (refused === 1) expect(await to.blobs.has(sha)).toBe(false);
    }
    expect(refused).toBeGreaterThan(damaged.length / 2);
  });

  it("refuses what is no backup, a file under a false name, and a newer format", async () => {
    const to = device();
    expect(await restoreBackup(to, new Blob(["no zip"]))).toMatchObject({ ok: false });
    const packed = async (value: unknown) =>
      new Response(
        new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip")),
      ).blob();
    const contents = {
      format: "rune-backup",
      version: 1,
      at: "",
      projects: [],
      kits: [],
      settings: {},
      records: {},
      missing: [],
    };
    const sha = "0".repeat(64);
    const files = { [sha]: { mime: "image/png" } };
    const forged = await writeZip([
      { name: "contents.json.gz", data: await packed({ ...contents, files }) },
      { name: `files/${sha}`, data: picture },
    ]);
    expect(await restoreBackup(to, forged)).toMatchObject({ ok: false });
    expect(await to.blobs.has(sha)).toBe(false);
    const newer = await writeZip([
      { name: "contents.json.gz", data: await packed({ ...contents, version: 2, files: {} }) },
    ]);
    expect(await restoreBackup(to, newer)).toMatchObject({
      ok: false,
      message: expect.stringContaining("newer version"),
    });
  });

  it("can be stopped", async () => {
    const from = device();
    await filled(from);
    const stop = new AbortController();
    stop.abort();
    await expect(makeBackup(from, { signal: stop.signal })).rejects.toThrow();
  });
});

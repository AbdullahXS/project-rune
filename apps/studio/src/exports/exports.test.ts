// @vitest-environment node
import { type Asset, commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planCleanUp } from "../assets/clean-up.ts";
import type { TargetFile } from "../composition/export/file.ts";
import { makeBackup, restoreBackup } from "../features/backup/backup.ts";
import { CHUNK_BYTES, sha256Hex } from "../platform/hash.ts";
import { type PlatformAdapter, StorageFullError } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";
import { markerOf } from "./mark.ts";
import { Pieces, printsHere, short } from "./prints.ts";
import {
  EXPORTS,
  type Export,
  forgetExports,
  keepExport,
  LOOK_EVERY,
  listExports,
  MAX_EXPORTS,
  MAX_PARTS,
  plain,
} from "./record.ts";
import { exportsNoted, notedFile, saveExport } from "./save.ts";
import { whichFile } from "./which.ts";

let platform: PlatformAdapter;
let count = 0;
const saved: string[] = [];
const errors: unknown[] = [];
vi.mock("../platform/index.ts", () => ({ getPlatform: () => platform }));
vi.mock("../engine/errors.ts", () => ({ reportError: (error: unknown) => errors.push(error) }));

/** The platform on one database, as another window has it too. */
const open = (name: string): PlatformAdapter => {
  const made = createWebPlatform(name);
  made.files.save = async (_, file) => void saved.push(file);
  return made;
};
beforeEach(() => {
  platform = open(`exports-${++count}`);
  saved.length = errors.length = 0;
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, length: 0 });
});
afterEach(() => vi.unstubAllGlobals());

const run = (doc: RuneDocument, ...ops: unknown[]): RuneDocument => {
  const result = commit(doc, ops as Parameters<typeof commit>[1], { actor: "user" });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
};
const page = (doc: RuneDocument, at = 0) =>
  doc.pages[doc.pageOrder[at] ?? ""] as NonNullable<RuneDocument["pages"][string]>;
/** A project of two pages with a heading each. */
function project(name = "Poster"): RuneDocument {
  let doc = run(createDocument({ name }), {
    type: "page.add",
    params: { name: "Back", slug: "back" },
  });
  for (const at of [0, 1]) doc = words(doc, at, `Words ${at}`);
  return doc;
}
function words(doc: RuneDocument, at: number, text: string, id = createId("n")): RuneDocument {
  const section = createId("n");
  return run(
    doc,
    {
      type: "node.insert",
      params: { parentId: page(doc, at).rootId, node: { id: section, type: "section" } },
    },
    {
      type: "node.insert",
      params: { parentId: section, node: { id, type: "heading", props: { text, level: 2 } } },
    },
  );
}
const file = (text: string, name = "a.png") => new File([text], name);
const ask = async (f: Blob) => whichFile(await printsHere(f, false));
async function out(f: File, doc: RuneDocument, parts?: string[]) {
  await saveExport(f, f.name, { doc, ...(parts && { parts }) });
  await exportsNoted();
}
const entry = (n: number, more: Partial<Export> = {}): Export => ({
  v: 1,
  hash: n.toString().padStart(43, "x"),
  name: `${n}.png`,
  size: n,
  format: "PNG",
  at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
  project: { id: "d_project1", name: "P" },
  parts: [],
  mark: "m".repeat(43),
  whole: true,
  ...more,
});

describe("which file is this", () => {
  it("names the project, the page and the time, and nothing for a foreign file", async () => {
    const doc = project();
    await platform.projects.put(doc);
    await out(file("front"), doc, [page(doc).id]);
    expect(saved).toEqual(["a.png"]);
    const [answer, ...more] = await ask(file("front", "renamed.png"));
    expect(more).toEqual([]);
    expect(answer).toMatchObject({
      project: { id: doc.id, name: "Poster" },
      parts: [page(doc).name],
      file: { name: "a.png", format: "PNG", size: 5 },
      state: "same",
    });
    expect(Date.now() - Date.parse(answer?.file.at ?? "")).toBeLessThan(10_000);
    // The same name with one other letter in it is another file, and no guess is made.
    expect(await ask(file("fronT"))).toEqual([]);
  });

  it("says whether the page has changed, and only that page", async () => {
    const doc = project();
    await platform.projects.put(doc);
    await out(file("front"), doc, [page(doc).id]);
    const state = async (now: RuneDocument) => {
      await platform.projects.put(now);
      return (await ask(file("front")))[0]?.state;
    };
    expect(await state(words(doc, 1, "More on the back"))).toBe("same");
    expect(await state(run(doc, { type: "meta.update", params: { name: "Flyer" } }))).toBe("same");
    expect((await ask(file("front")))[0]?.project.name).toBe("Flyer");
    expect(await state(words(doc, 0, "More on the front"))).toBe("changed");
    // Taken back.
    expect(await state(doc)).toBe("same");
    await out(file("whole", "site.zip"), doc);
    await platform.projects.put(words(doc, 1, "More on the back"));
    expect((await ask(file("whole")))[0]).toMatchObject({ state: "changed", parts: [] });
  });

  it("still answers when the project or its page is gone", async () => {
    const doc = project();
    await platform.projects.put(doc);
    const back = page(doc, 1);
    await out(file("back"), doc, [back.id]);
    await platform.projects.put(run(doc, { type: "page.delete", params: { pageId: back.id } }));
    expect((await ask(file("back")))[0]).toMatchObject({ state: "removed", parts: ["Back"] });
    await platform.projects.remove(doc.id);
    expect((await ask(file("back")))[0]).toMatchObject({
      state: "gone",
      project: { name: "Poster" },
      parts: ["Back"],
    });
  });

  it("knows a file of very many pages", async () => {
    const doc = structuredClone(project());
    for (let n = doc.pageOrder.length; n <= MAX_PARTS; n++) {
      const id = createId("p");
      doc.pages[id] = { ...page(doc), id, name: `Page ${n}`, slug: `page-${n}` };
      doc.pageOrder.push(id);
    }
    await out(file("300"), doc, doc.pageOrder.slice(0, 300));
    await out(file("all"), doc, doc.pageOrder);
    expect(errors).toEqual([]);
    expect((await ask(file("300")))[0]?.parts).toHaveLength(300);
    expect((await ask(file("all")))[0]).toMatchObject({ project: { id: doc.id }, parts: [] });
  });

  it("knows each file of a ZIP, with its own page", async () => {
    const doc = project();
    await platform.projects.put(doc);
    const bytes = (text: string) => new TextEncoder().encode(text);
    const zip = zipSync({ "home.png": bytes("one"), "deep/back.png": bytes("two") });
    const parts = [page(doc).id, page(doc, 1).id];
    const partOf = new Map([
      ["home.png", parts[0] as string],
      ["deep/back.png", parts[1] as string],
    ]);
    await saveExport(new Blob([zip as BlobPart]), "all.zip", { doc, parts, partOf });
    await exportsNoted();
    await platform.projects.put(words(doc, 0, "More on the front"));
    expect((await ask(file("two")))[0]).toMatchObject({
      inside: "deep/back.png",
      parts: ["Back"],
      file: { name: "all.zip" },
      state: "same",
    });
    expect((await ask(file("one")))[0]?.state).toBe("changed");
    expect((await ask(new Blob([zip as BlobPart])))[0]?.inside).toBeUndefined();
  });

  it("names both projects that gave the same file", async () => {
    const [a, b] = [project("A"), project("B")];
    await out(file("same"), a);
    await out(file("same"), b);
    await out(file("same"), b);
    expect((await ask(file("same"))).map((x) => x.project.name).sort()).toEqual(["A", "B"]);
    expect(await listExports()).toHaveLength(2);
  });
});

describe("the mark of a design", () => {
  it("does not depend on the order of keys, nor on what is only stored", async () => {
    const doc = project();
    const turned = {
      ...doc,
      nodes: Object.fromEntries(
        Object.entries(doc.nodes)
          .reverse()
          .map(([id, node]) => [id, Object.fromEntries(Object.entries(node).reverse())]),
      ),
      meta: { ...doc.meta, updatedAt: "2030-01-01T00:00:00.000Z" },
    } as RuneDocument;
    for (const parts of [[], [page(doc).id]]) {
      expect(await markerOf(turned)(parts)).toBe(await markerOf(doc)(parts));
    }
  });

  it("follows what a page uses", async () => {
    const asset = {
      id: createId("a"),
      kind: "image",
      name: "Photo",
      origin: "upload",
      storage: {
        key: "local/1",
        mime: "image/png",
        bytes: 1,
        width: 4,
        height: 3,
        sha256: "1".repeat(64),
      },
    } as Asset & { kind: "image" };
    const section = createId("n");
    const base = project();
    const doc = run(
      base,
      { type: "asset.add", params: { asset } },
      {
        type: "node.insert",
        params: { parentId: page(base).rootId, node: { id: section, type: "section" } },
      },
      {
        type: "node.insert",
        params: { parentId: section, node: { type: "image", props: { assetId: asset.id } } },
      },
    );
    const other = structuredClone(doc);
    (other.assets[asset.id] as typeof asset).storage.sha256 = "2".repeat(64);
    const marks = (parts: string[]) => Promise.all([markerOf(doc)(parts), markerOf(other)(parts)]);
    const [was, now] = await marks([page(doc).id]);
    expect(now).not.toBe(was);
    const [there, here] = await marks([page(doc, 1).id]);
    expect(here).toBe(there);
  });
});

describe("the list", () => {
  it("lets the oldest go", async () => {
    for (let n = 0; n < MAX_EXPORTS + 60; n++) await keepExport(entry(n));
    const list = await listExports();
    expect(list.length).toBeGreaterThanOrEqual(MAX_EXPORTS);
    expect(list.length).toBeLessThan(MAX_EXPORTS + LOOK_EVERY);
    expect(list[0]?.name).toBe(`${MAX_EXPORTS + 59}.png`);
    expect(list.some((e) => e.name === "0.png")).toBe(false);
  });

  it("does not grow with what is in ZIPs either", async () => {
    const inside = Array.from({ length: 2000 }, (_, i) => ({ hash: "y".repeat(43), name: `${i}` }));
    for (let n = 0; n < LOOK_EVERY * 2; n++) await keepExport(entry(n, { inside }));
    expect((await listExports()).length).toBeLessThan(LOOK_EVERY + 5);
  });

  it("passes over what is damaged or newer, leaves it, and clears all of it", async () => {
    await keepExport(entry(1));
    const { records } = platform;
    const newer = { ...entry(2), v: 2, hash: { algorithm: "blake3" } };
    for (const [key, value] of Object.entries({
      a: "text",
      b: null,
      c: { ...entry(3), at: "yesterday" },
      d: { ...entry(4), project: { id: "../../x", name: "P" } },
      e: { ...entry(5), inside: [["x"]] },
      newer,
    })) {
      await records.put(EXPORTS, key, value);
    }
    expect((await listExports()).map((e) => e.name)).toEqual(["1.png"]);
    expect(await ask(file("anything"))).toEqual([]);
    expect(await records.get(EXPORTS, "newer")).toEqual(newer);
    await forgetExports();
    expect(await records.list(EXPORTS)).toEqual([]);
  });

  it("keeps what two windows write at the same moment", async () => {
    const name = `exports-${count}`;
    const [one, two] = [open(name), open(name)];
    await Promise.all(
      [one, two].flatMap((window, w) =>
        Array.from({ length: 10 }, (_, n) => {
          platform = window;
          return keepExport(entry(w * 100 + n));
        }),
      ),
    );
    expect(await listExports()).toHaveLength(20);
  });
});

describe("an export", () => {
  it("does not wait for its note, and does not fail with it", async () => {
    const doc = project();
    const { put } = platform.records;
    let release = () => {};
    const slow = vi.fn(
      () =>
        new Promise<void>((done) => {
          release = done;
        }),
    );
    platform.records.put = slow;
    // Resolves although the note is not written yet, nor will be for a while.
    await saveExport(file("slow"), "slow.png", { doc });
    expect(saved).toEqual(["slow.png"]);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    platform.records.put = async () => {
      throw new StorageFullError();
    };
    await saveExport(file("full"), "full.png", { doc });
    expect(saved).toEqual(["slow.png", "full.png"]);
    release();
    await exportsNoted();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(StorageFullError);
    // The next one is noted again.
    platform.records.put = put;
    await out(file("room"), doc);
    expect(await listExports()).toHaveLength(1);
  });

  it("is not noted when it could not be saved", async () => {
    platform.files.save = async () => {
      throw new StorageFullError();
    };
    await expect(saveExport(file("x"), "x.png", { doc: project() })).rejects.toThrow("free space");
    await exportsNoted();
    expect(await listExports()).toEqual([]);
  });
});

describe("stored files", () => {
  it("are not kept by the list, and a backup does not look for them", async () => {
    const bytes = new TextEncoder().encode("a picture that was placed and exported unchanged");
    const { sha256 } = await platform.blobs.put(bytes, "image/png");
    const doc = project();
    await platform.projects.put(doc);
    const placed = new File([bytes], `${sha256}.png`);
    const zip = zipSync({ [`images/${sha256}.png`]: bytes });
    await out(placed, { ...doc, meta: { ...doc.meta, name: `Of ${sha256}` } });
    await out(new File([zip as BlobPart], "site.zip"), doc);
    const kept = await platform.records.list(EXPORTS);
    expect(kept).toHaveLength(2);
    expect(JSON.stringify(kept)).not.toMatch(/[0-9a-f]{64}/);
    expect(await ask(placed)).toHaveLength(1);

    expect((await makeBackup(platform)).missing).toEqual([]);
    expect((await planCleanUp(platform, new Map())).damaged).toEqual([]);
    // The start page cleans up like this. No project uses the picture, so it goes.
    expect(await platform.blobs.collectGarbage()).toEqual({ removed: 1, unreadable: [] });
    // It is not stored any more, and the backup does not miss it.
    const backup = await makeBackup(platform);
    expect(backup.missing).toEqual([]);

    const answers = await ask(placed);
    platform = open(`exports-${count}-new`);
    const result = await restoreBackup(platform, backup.file);
    expect(result).toMatchObject({ ok: true, records: { added: 2, stayed: 0 } });
    expect(await ask(placed)).toEqual(answers);
  });

  it("may give a file their name, shortened", () => {
    expect(plain(`x-${"ab".repeat(32)}.png`)).toBe("x-abababababab….png");
    expect(plain("g".repeat(500))).toHaveLength(200);
  });
});

describe("a film", () => {
  const disk = () => {
    let held = new Uint8Array(0);
    const target: TargetFile = {
      async write(data, position) {
        const next = new Uint8Array(Math.max(held.length, position + data.length));
        next.set(held);
        next.set(data, position);
        held = next;
      },
      async restart() {
        held = new Uint8Array(0);
      },
      finish: async () => true,
      discard: async () => {},
    };
    return { target, file: () => new Blob([held as BlobPart]) };
  };
  const some = (length: number, by: number) =>
    Uint8Array.from({ length }, (_, i) => (i * by + (i >> 9)) & 255);

  it("is known by its pieces, though its beginning is written last", async () => {
    const doc = project();
    await platform.projects.put(doc);
    const { target, file } = disk();
    const film = notedFile(target, "film.mp4", { doc });
    await film.write(some(100, 3), 0);
    await film.restart();
    // Room at the start, uneven steps over the edges of pieces, then the head.
    const step = 1_500_001;
    for (let at = 64; at < CHUNK_BYTES * 2.5; at += step) await film.write(some(step, at), at);
    await film.write(some(48, 7), 0);
    expect(await film.finish("video/mp4")).toBe(true);
    await exportsNoted();
    expect(errors).toEqual([]);
    expect((await ask(file()))[0]).toMatchObject({
      project: { name: "Poster" },
      file: { name: "film.mp4", format: "MP4", size: file().size },
    });
    expect(await ask(file().slice(1))).toEqual([]);
  });

  it("has the same name written or read, at the edges too", async () => {
    for (const size of [0, 1, CHUNK_BYTES - 1, CHUNK_BYTES, CHUNK_BYTES + 1, CHUNK_BYTES * 2]) {
      const data = some(size, 5);
      const pieces = new Pieces();
      pieces.write(data, 0);
      expect(await pieces.done(), `${size}`).toBe(
        (await printsHere(new Blob([data]), false)).pieces,
      );
    }
    // Written down once: with other pieces, films that were noted before would not be found.
    const five = await printsHere(new Blob([new Uint8Array(5 * 1024 ** 2)]), false);
    expect(five.pieces).toMatchInlineSnapshot(`"-L07f8WdUjUfFRj87KtqaGWF_wpwfp2nnXF6HtEI6io"`);
    expect(short(five.sha256)).toHaveLength(43);
    expect(five.sha256).toBe(await sha256Hex(new Uint8Array(5 * 1024 ** 2)));
  });

  it("is not noted when something in the middle was written over, or it was cancelled", async () => {
    const { target } = disk();
    const film = notedFile(target, "film.mp4", { doc: project() });
    await film.write(new Uint8Array(CHUNK_BYTES * 3), 0);
    await film.write(new Uint8Array(1), CHUNK_BYTES + 5);
    expect(await film.finish("")).toBe(true);
    const none = notedFile({ ...target, finish: async () => false }, "b.mp4", { doc: project() });
    await none.write(new Uint8Array(1), 0);
    expect(await none.finish("")).toBe(false);
    await exportsNoted();
    expect(await listExports()).toEqual([]);
    expect(errors).toEqual([]);
  });
});

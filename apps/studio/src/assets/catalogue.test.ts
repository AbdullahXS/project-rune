import { type Asset, createDocument, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { type Entry, find, indexOf, merge, type Query } from "./catalogue.ts";
import { forProject, type Own, patched } from "./mine.ts";

const hash = (n: number) => String(n).repeat(64).slice(0, 64);
const picture = (id: string, n: number, more: Partial<Asset> = {}) =>
  ({
    id,
    kind: "image",
    name: id,
    origin: "upload",
    storage: { sha256: hash(n), bytes: n * 1000, mime: "image/png", key: "k", width: 2, height: 2 },
    ...more,
  }) as unknown as Asset;
const drawing = (id: string, name: string, d = "M0 0L1 1") =>
  ({
    id,
    kind: "vector",
    name,
    origin: "drawn",
    viewBox: [0, 0, 10, 10],
    nodes: { v_path01: { id: "v_path01", type: "path", d } },
    rootIds: ["v_path01"],
  }) as unknown as Asset;
const project = (name: string, ...assets: Asset[]): RuneDocument => ({
  ...createDocument({ name }),
  assets: Object.fromEntries(assets.map((a) => [a.id, a])),
});
const index = async (...docs: RuneDocument[]) =>
  new Map(await Promise.all(docs.map(async (d) => [d.id, (await indexOf(d, "1")).index] as const)));
const all: Query = {
  source: { at: "all" },
  text: "",
  size: null,
  colour: null,
  licence: null,
  order: "name",
};
const help = {
  recent: new Map<string, number>(),
  coloursOf: (key: string) => (key === hash(1) ? ["red"] : undefined),
  licenceOf: () => "unknown" as const,
};
const names = (list: Entry[]) => list.map((e) => e.name);

describe("My assets", () => {
  it("lists a file of two projects once, with both", async () => {
    const a = project("A", picture("a_logo", 1), drawing("a_x", "star"));
    const b = project(
      "B",
      picture("a_same", 1, { credit: { license: "MIT" } }),
      drawing("a_y", "*"),
    );
    const list = merge(await index(a, b), new Map());
    expect(list.length).toBe(2);
    expect(list[0]?.projects.map((p) => [p.name, p.assetId])).toEqual([
      ["A", "a_logo"],
      ["B", "a_same"],
    ]);
    expect(list[0]?.asset?.credit?.license).toBe("MIT");
  });

  it("keeps large drawings apart", async () => {
    const doc = project("A", drawing("a_big", "map", `M0 0${"L1 1".repeat(9000)}`));
    const { index: made, drawings } = await indexOf(doc, "1");
    expect(JSON.stringify(made).length).toBeLessThan(5000);
    expect(drawings.get(made.entries[0]?.key ?? "")).toBe(doc.assets.a_big);
  });

  it("adds files of no project, and what the person says about the others", async () => {
    const own = new Map<string, Own>([
      [
        hash(1),
        { v: 1, asset: picture("a_logo", 1), favourite: true, tags: ["brand"], addedAt: "2" },
      ],
      [
        hash(9),
        { v: 1, file: { name: "Brief.pdf", mime: "", bytes: 5, sha256: hash(9) }, addedAt: "1" },
      ],
    ]);
    const list = merge(await index(project("A", picture("a_logo", 1), picture("a_b", 2))), own);
    const ask = (q: Partial<Query>) => names(find(list, { ...all, ...q }, help));
    expect(ask({})).toEqual(["a_b", "a_logo", "Brief.pdf"]);
    expect(ask({ order: "new" })).toEqual(["a_logo", "Brief.pdf", "a_b"]);
    expect(ask({ source: { at: "loose" } })).toEqual(["Brief.pdf"]);
    expect(ask({ source: { at: "favourites" } })).toEqual(["a_logo"]);
    expect(ask({ source: { at: "tag", id: "brand" } })).toEqual(["a_logo"]);
    expect(ask({ colour: "red" })).toEqual(["a_logo"]);
    expect(ask({ text: "brief doc" })).toEqual(["Brief.pdf"]);
    expect(ask({ text: "BRAND picture" })).toEqual(["a_logo"]);
    expect(ask({ size: "medium" })).toEqual([]);
  });

  it("changes a record without losing the rest", () => {
    const own: Own = {
      v: 1,
      asset: picture("a", 1),
      collections: ["c1"],
      tags: ["x"],
      addedAt: "1",
    };
    const next = patched(own, { favourite: true, addTags: ["y"], removeTags: ["x"], addTo: "c2" });
    expect(next).toMatchObject({ favourite: true, tags: ["y"], collections: ["c1", "c2"] });
    expect(patched(next, { favourite: false }).favourite).toBeUndefined();
    expect(patched(next, { credit: { license: "MIT" } }).asset?.credit).toEqual({ license: "MIT" });
  });

  it("gives a project the file it already has instead of a second one", () => {
    const mine = { asset: picture("a_mine", 1), tags: ["t"] };
    const there = picture("a_there", 1);
    expect(forProject(mine, { a_there: there }, "a_new")).toEqual({ asset: there, isNew: false });
    expect(forProject(mine, {}, "a_new").asset).toMatchObject({ id: "a_new", tags: ["t"] });
  });
});

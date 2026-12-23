import { describe, expect, it } from "vitest";
import {
  documentIndex,
  findDuplicates,
  goesWith,
  libraryIndex,
  search,
  vectorFingerprint,
} from "../src/assets.ts";
import { graphic } from "./fixtures.ts";

describe("asset index", () => {
  const all = libraryIndex();

  it("covers every source with derived metadata and unique keys", () => {
    for (const kind of ["art", "icon", "shape", "section", "part", "template"]) {
      expect(all.filter((e) => e.kind === kind).length, kind).toBeGreaterThan(5);
    }
    expect(new Set(all.map((e) => e.key)).size).toBe(all.length);
    for (const e of all) expect(e.tags.length, e.key).toBeGreaterThan(0);
  });

  it("searches by words, style, shape and colour, and says why", () => {
    const coffee = search({ text: "coffee" });
    expect(coffee.length).toBeGreaterThan(0);
    expect(coffee[0]?.reason).toContain("coffee");
    const green = search({ kind: "template", palette: ["#0F6B52"], limit: 3 });
    expect(green[0]?.reason).toContain("close to your colours");
    for (const m of search({ orientation: "portrait", kind: "template" })) {
      expect(["portrait", "any"]).toContain(m.entry.orientation);
    }
    expect(search({ style: "brutalist", limit: 5 })[0]?.reason).toContain("brutalist");
    expect(search({ text: "zzzzz" })).toEqual([]);
    expect(search({ text: "chart", kind: "art" })).toEqual(search({ text: "chart", kind: "art" }));
  });

  it("suggests companions from other kinds", () => {
    const found = goesWith("template:gfx-menu-cafe");
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((m) => m.entry.kind !== "template" && m.reason)).toBe(true);
    expect(goesWith("art:nothing")).toEqual([]);
  });

  it("indexes a project's files and finds exact and rescaled duplicates", () => {
    const doc = structuredClone(graphic("gfx-event"));
    const vector = Object.values(doc.assets).find((a) => a.kind === "vector");
    if (vector?.kind !== "vector") throw new Error("no drawing");
    const before = findDuplicates(doc).length;
    const copy = { ...structuredClone(vector), id: "a_copy_of_it", name: "Copy" };
    doc.assets[copy.id] = copy;
    const storage = {
      key: "k",
      mime: "image/png",
      bytes: 10,
      width: 800,
      height: 400,
      sha256: "a".repeat(64),
    } as const;
    for (const id of ["a_photo_one", "a_photo_two"]) {
      doc.assets[id] = { id, kind: "image", name: "Photo", storage, origin: "upload" };
    }
    const found = findDuplicates(doc);
    expect(found.length).toBeGreaterThan(before);
    expect(found.find((d) => d.reason === "same file")?.ids).toEqual([
      "a_photo_one",
      "a_photo_two",
    ]);
    expect(found.find((d) => d.ids.includes(copy.id))?.ids).toContain(vector.id);
    expect(vectorFingerprint(copy)).toBe(vectorFingerprint(vector));
    expect(documentIndex(doc).find((e) => e.id === "a_photo_one")?.orientation).toBe("landscape");
  });
});

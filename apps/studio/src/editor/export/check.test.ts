import { createDocument, type RuneDocument, type RuneNode, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { exportLosses, licencesOf, missingFiles } from "./check.ts";
import { defaultSettings, type ExportSettings } from "./formats.ts";

/** A page with one element of each kind that a picture cannot keep, and one inside a hidden box. */
function project() {
  const doc = createDocument({ name: "Test", ids: sequentialIds("t") }) as RuneDocument;
  const pageId = doc.pageOrder[0] as string;
  const root = doc.nodes[doc.pages[pageId]!.rootId]!;
  const add = (parent: RuneNode, id: string, rest: object) => {
    const node = { id, name: id, parentId: parent.id, children: [], props: {}, ...rest };
    doc.nodes[id] = { style: { base: {} }, ...node } as unknown as RuneNode;
    parent.children.push(id);
    return doc.nodes[id] as RuneNode;
  };
  add(root, "moves", { type: "box", motion: { loop: { preset: "float" } } });
  add(root, "hovers", { type: "box", style: { base: {}, hover: { opacity: 0.5 } } });
  add(root, "links", { type: "link", props: { text: "Go", href: "/about" } });
  add(root, "unset", { type: "link", props: { text: "Go", href: "#" } });
  add(root, "blurs", { type: "box", style: { base: { backdropBlur: 8 } } });
  add(root, "shown", { type: "image", props: { assetId: "a_shown" } });
  const hidden = add(root, "hidden", { type: "box", hidden: true });
  add(hidden, "inside", { type: "box", motion: { loop: { preset: "spin" } } });
  for (const id of ["a_shown", "a_shared"]) {
    doc.assets[id] = { id, kind: "image", name: id, storage: { sha256: id } } as never;
  }
  doc.pages[pageId]!.seo = { ogImage: "a_shared" } as never;
  const settings = (patch: Partial<ExportSettings>): ExportSettings => ({
    ...defaultSettings(doc, pageId),
    ...patch,
  });
  return { doc, pageId, settings };
}

describe("what a format loses", () => {
  const { doc, pageId, settings } = project();
  const lost = (patch: Partial<ExportSettings>, selection: string[] = []) =>
    exportLosses(doc, settings(patch), selection).map((l) => [l.id, ...l.nodeIds]);

  it("names it for each format, without hidden elements and links that lead nowhere", () => {
    const still = [
      ["motion", "moves"],
      ["states", "hovers"],
    ];
    // That a picture is flat is no news.
    expect(lost({ format: "png" })).toEqual([...still, ["links", "links"]]);
    expect(lost({ format: "svg" })).toEqual([...still, ["links", "links"], ["blur", "blurs"]]);
    // Of a PDF only what it cannot say becomes a picture.
    expect(lost({ format: "pdf" })).toEqual([["flat", "blurs"], ...still]);
    expect(lost({ format: "print" })).toEqual([["flat", "blurs"]]);
    expect(lost({ format: "website" })).toEqual([]);
    expect(lost({ format: "rune" })).toEqual([]);
  });

  it("says that a PDF narrows the colours of developed photos", () => {
    const asset = doc.assets.a_shown as { raw?: unknown };
    asset.raw = {};
    expect(lost({ format: "pdf" }).at(-1)).toEqual(["colour", "shown"]);
    expect(lost({ format: "png" }).map(([id]) => id)).not.toContain("colour");
    delete asset.raw;
  });

  it("looks only at what is exported", () => {
    expect(lost({ format: "png", selectionOnly: true }, ["moves"])).toEqual([["motion", "moves"]]);
    expect(lost({ format: "png", pageIds: [] })).toEqual([]);
  });

  it("offers the sizes that can be drawn", () => {
    const big = structuredClone(doc);
    big.pages[pageId]!.artboard = { width: 7000, height: 7000 } as never;
    const size = (scales: number[]) =>
      exportLosses(big, settings({ format: "png", scales })).find((l) => l.id === "size");
    expect(size([1])).toBeUndefined();
    expect(size([1, 2, 3])?.fix?.settings).toEqual({ scales: [1] });
    expect(size([3])?.fix).toBeUndefined();
  });

  it("names licences of what is exported, and of what a corrected picture was made from", () => {
    const own = structuredClone(doc);
    const today = "2026-12-29";
    const find = (format: ExportSettings["format"]) =>
      licencesOf(own, settings({ format }), today).map((f) => [f.assetId, f.kind]);
    expect(find("png")).toEqual([["a_shown", "unknown"]]);
    expect(find("website").map(([id]) => id)).toEqual(["a_shown", "a_shared"]);
    expect(find("rune")).toEqual([]);
    Object.assign(own.assets.a_shown!, {
      credit: { license: "Stock", until: "2026-12-01" },
      edit: { source: "a_source", adjust: {} },
    });
    own.assets.a_source = {
      id: "a_source",
      kind: "image",
      name: "Source",
      credit: { license: "Stock", until: "2027-01-10" },
    } as never;
    expect(find("png")).toEqual([
      ["a_shown", "ended"],
      ["a_source", "ending"],
    ]);
  });

  it("finds files that are not on this device", async () => {
    const missing = async (patch: Partial<ExportSettings>, here: string[] = []) =>
      (await missingFiles(doc, settings(patch), async (sha) => here.includes(sha))).map(
        (f) => f.assetId,
      );
    expect(await missing({ format: "png" })).toEqual(["a_shown"]);
    expect(await missing({ format: "png" }, ["a_shown"])).toEqual([]);
    // A website also carries the picture shown when it is shared.
    expect(await missing({ format: "website" })).toEqual(["a_shown", "a_shared"]);
    expect(await missing({ format: "tokens" })).toEqual([]);
  });
});

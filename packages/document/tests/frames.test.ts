import { describe, expect, it } from "vitest";
import { commit, createDocument, type RuneDocument, validateDocument } from "../src/index.ts";

let next = 0;
const ids = (prefix: string) => `${prefix}_frame${String(next++).padStart(4, "0")}`;
const run = (doc: RuneDocument, ops: unknown[]) =>
  commit(doc, ops as never, { actor: "user", ids });
const must = (doc: RuneDocument, ops: unknown[]) => {
  const result = run(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
};
const svg = {
  id: "a_icon0001",
  kind: "vector",
  name: "Arrow",
  origin: "drawn",
  viewBox: [0, 0, 24, 24],
  rootIds: ["v_path0001"],
  nodes: { v_path0001: { id: "v_path0001", type: "path", d: "M0 0L10 10" } },
};

describe("frames on a shared canvas", () => {
  it("keeps speaker notes with a page and its copies, and clears them", () => {
    let doc = createDocument({ name: "Talk", kind: "graphic" });
    const pageId = doc.pageOrder[0] as string;
    const notes = (value: string | null) => [
      { type: "page.update", params: { pageId, notes: value } },
    ];
    doc = must(doc, notes("Say hello.\nPause."));
    expect(doc.pages[pageId]?.notes).toBe("Say hello.\nPause.");
    const copy = must(doc, [
      { type: "page.duplicate", params: { pageId, name: "Copy", slug: "copy" } },
    ]);
    expect(copy.pages[copy.pageOrder[1] as string]?.notes).toBe("Say hello.\nPause.");
    expect(must(doc, notes("")).pages[pageId]).not.toHaveProperty("notes");
    expect(must(doc, notes(null)).pages[pageId]).not.toHaveProperty("notes");
    expect(run(doc, notes("x".repeat(20_001))).ok).toBe(false);
  });

  it("places, moves and clears a page position; a copy never lands on its original", () => {
    let doc = createDocument({ name: "App", kind: "ui" });
    doc = must(doc, [
      {
        type: "page.add",
        params: {
          pageId: "p_login001",
          name: "Login",
          slug: "login",
          artboard: { width: 390, height: 844 },
          position: { x: 500, y: -20 },
        },
      },
      {
        type: "page.duplicate",
        params: { pageId: "p_login001", newPageId: "p_copy0001", name: "C", slug: "c" },
      },
      { type: "page.update", params: { pageId: "p_login001", position: { x: 40, y: 0 } } },
    ]);
    expect(doc.pages.p_login001?.position).toEqual({ x: 40, y: 0 });
    expect(doc.pages.p_copy0001?.position).toBeUndefined();
    expect(validateDocument(JSON.parse(JSON.stringify(doc))).ok).toBe(true);
    doc = must(doc, [{ type: "page.update", params: { pageId: "p_login001", position: null } }]);
    expect(doc.pages.p_login001).not.toHaveProperty("position");

    const grid = { columns: 6, gutter: 20, margin: 40 };
    doc = must(doc, [{ type: "page.update", params: { pageId: "p_login001", grid } }]);
    expect(doc.pages.p_login001?.grid).toEqual(grid);
    doc = must(doc, [{ type: "page.update", params: { pageId: "p_login001", grid: null } }]);
    expect(doc.pages.p_login001).not.toHaveProperty("grid");
  });

  it("button icons must exist and keep their asset in use", () => {
    let doc = createDocument({ name: "App", kind: "ui" });
    const root = doc.pages[doc.pageOrder[0] as string]?.rootId;
    const button = (assetId: string) => ({
      type: "node.insert",
      params: {
        parentId: root,
        node: {
          type: "section",
          children: [{ type: "button", props: { label: "Go", icon: { assetId, side: "end" } } }],
        },
      },
    });
    expect(run(doc, [button("a_missing01")]).ok).toBe(false);
    const added = run(doc, [{ type: "asset.add", params: { asset: svg } }, button("a_icon0001")]);
    if (!added.ok) throw new Error(added.error.message);
    doc = added.doc;
    const removed = run(doc, [{ type: "asset.remove", params: { assetId: "a_icon0001" } }]);
    expect(removed.ok ? null : removed.error.code).toBe("IN_USE");
  });
});

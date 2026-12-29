import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformAdapter } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";
import { createEditorStore } from "../store/editor-store.ts";

let platform: PlatformAdapter;
vi.mock("../platform/index.ts", async (load) => ({
  ...(await load<object>()),
  getPlatform: () => platform,
}));
const { draftOf, insertTemplate, renameTemplate, removeTemplate, saveTemplate, templates } =
  await import("./templates.ts");

const open = (doc: RuneDocument) => createEditorStore({ doc, save: async () => {} });
let count = 0;
beforeEach(() => {
  platform = createWebPlatform(`templates-${++count}`);
});

const sha256 = "c".repeat(64);
const picture = (name: string) => ({
  id: createId("a"),
  kind: "image" as const,
  name,
  origin: "upload" as const,
  storage: { key: `local/${sha256}`, mime: "image/png", bytes: 9, width: 4, height: 3, sha256 },
});

function design(): { doc: RuneDocument; card: string } {
  const doc = createDocument({ name: "Shop" });
  const rootId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  const [section, card] = [createId("n"), createId("n")];
  const [used, unused] = [picture("used"), picture("unused")];
  const result = commit(
    doc,
    [
      { type: "asset.add", params: { asset: used } },
      { type: "asset.add", params: { asset: unused } },
      {
        type: "node.insert",
        params: { parentId: rootId, node: { id: section, type: "section", name: "Hero" } },
      },
      {
        type: "node.insert",
        params: {
          parentId: section,
          node: {
            id: card,
            type: "frame",
            name: "Card",
            style: { base: { left: 40, top: 20 } },
            children: [{ type: "image", props: { assetId: used.id } }],
          },
        },
      },
    ],
    { actor: "user" },
  );
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.doc, card };
}
const inside = (doc: RuneDocument) => Object.values(doc.nodes).map((n) => n.name);

describe("own templates", () => {
  it("saves a project without the files nothing uses", async () => {
    const store = open(design().doc);
    await saveTemplate(draftOf(store, { scope: "project", name: "Shop start", category: "Web" }));
    const [saved] = await templates();
    expect(saved).toMatchObject({ name: "Shop start", category: "Web", scope: "project" });
    expect(Object.values(saved?.doc.assets ?? {}).map((a) => a.name)).toEqual(["used"]);
  });

  it("puts a page into another project as a page of its own", async () => {
    const store = open(design().doc);
    await saveTemplate(draftOf(store, { scope: "page", name: "Hero page", category: "" }));
    const [saved] = await templates();
    const other = open(createDocument({ name: "Other" }));
    expect(insertTemplate(other, saved!)).toEqual({ ok: true });
    const { doc, activePageId } = other.getState();
    expect(doc.pageOrder).toHaveLength(2);
    expect(doc.pages[activePageId]?.name).toBe("Hero page");
    expect(inside(doc)).toContain("Card");
    expect(Object.values(doc.assets).map((a) => a.name)).toEqual(["used"]);
  });

  it("puts a part where something is picked, and shows it from the corner of its preview", async () => {
    const { doc, card } = design();
    const store = open(doc);
    store.getState().select(card);
    const size = { width: 300, height: 200 };
    await saveTemplate(draftOf(store, { scope: "part", name: "Card", category: "Cards", size }));
    const [saved] = await templates();
    const shown = Object.values(saved?.doc.nodes ?? {}).find((n) => n.name === "Card");
    expect(shown?.style.base.left).toBeUndefined();
    const other = open(design().doc);
    expect(insertTemplate(other, saved!)).toEqual({ ok: true });
    expect(inside(other.getState().doc).filter((n) => n === "Card")).toHaveLength(2);
  });

  it("renames, deletes, and passes over what it cannot read", async () => {
    const store = open(design().doc);
    const id = await saveTemplate(draftOf(store, { scope: "page", name: "One", category: "" }));
    await platform.records.put("templates", "later", { v: 9 });
    await renameTemplate(id, "Two", "Web");
    expect((await templates()).map((t) => [t.name, t.category])).toEqual([["Two", "Web"]]);
    await removeTemplate(id);
    expect(await templates()).toEqual([]);
    expect(await platform.records.get("templates", "later")).toEqual({ v: 9 });
  });

  it("says so when there is nothing on the page", () => {
    const store = open(createDocument({ name: "Empty" }));
    expect(() => draftOf(store, { scope: "page", name: "x", category: "" })).toThrow("nothing");
  });
});

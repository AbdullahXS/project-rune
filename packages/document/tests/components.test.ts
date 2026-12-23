import { describe, expect, it } from "vitest";
import { applyOverride, type RuneDocument } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const CARD = "n_card0001";
const TITLE = "n_title001";
const INST = "n_inst0001";
const COMP = "c_card0001";

function withCard(): { doc: RuneDocument; rootId: string } {
  const { doc, rootId } = fixture();
  const next = mustCommit(doc, [
    insert(rootId, {
      type: "section",
      id: "n_sect0001",
      children: [
        {
          type: "frame",
          id: CARD,
          style: {
            base: { position: "absolute", left: 40, paddingTop: { token: "space.md" } },
            mobile: { marginTop: { token: "space.sm" } },
          },
          children: [
            { type: "heading", id: TITLE, props: { text: "Title", level: 3 } },
            { type: "button", id: "n_button01", props: { label: "Go" } },
          ],
        },
      ],
    }),
  ]);
  return { doc: next, rootId };
}
const create = {
  type: "component.create",
  params: { nodeId: CARD, name: "Card", componentId: COMP, instanceId: INST },
};

describe("components", () => {
  it("replaces the node with an instance and moves placement styles onto it", () => {
    const doc = mustCommit(withCard().doc, [create]);
    expect(doc.nodes.n_sect0001?.children).toEqual([INST]);
    expect(doc.nodes[INST]?.style).toEqual({
      base: { position: "absolute", left: 40 },
      mobile: { marginTop: { token: "space.sm" } },
    });
    expect(doc.nodes[CARD]?.parentId).toBeNull();
    expect(doc.nodes[CARD]?.style).toEqual({ base: { paddingTop: { token: "space.md" } } });
  });

  it("detach restores an equivalent independent tree with overrides applied", () => {
    const doc = mustCommit(withCard().doc, [
      create,
      {
        type: "node.updateProps",
        params: { nodeId: INST, props: { overrides: { [TITLE]: { text: "Mine" } } } },
      },
      { type: "component.detach", params: { instanceId: INST, newId: "n_copy0001" } },
    ]);
    const copy = doc.nodes.n_copy0001;
    expect(copy?.style.base).toEqual({
      paddingTop: { token: "space.md" },
      position: "absolute",
      left: 40,
    });
    expect(copy?.style.mobile).toEqual({ marginTop: { token: "space.sm" } });
    const title = doc.nodes[copy?.children[0] ?? ""];
    expect(title?.props).toEqual({ text: "Mine", level: 3 });
    expect(doc.nodes[TITLE]?.props).toEqual({ text: "Title", level: 3 });
  });

  it("refuses self-containment, directly and through another component", () => {
    const doc = mustCommit(withCard().doc, [create]);
    expect(failCode(doc, [insert(CARD, { type: "instance", props: { componentId: COMP } })])).toBe(
      "INVALID_TARGET",
    );
    const two = mustCommit(doc, [
      insert("n_sect0001", {
        type: "frame",
        id: "n_outer001",
        children: [{ type: "instance", props: { componentId: COMP } }],
      }),
      {
        type: "component.create",
        params: { nodeId: "n_outer001", name: "Outer", componentId: "c_outer001" },
      },
    ]);
    expect(
      failCode(two, [
        insert(CARD, { type: "instance", id: "n_nested01", props: { componentId: "c_outer001" } }),
      ]),
    ).toBe("INVALID_TARGET");
  });

  it("keeps section components on pages and others inside sections", () => {
    const { doc, rootId } = withCard();
    const cards = mustCommit(doc, [create]);
    const instance = (componentId: string) => ({ type: "instance", props: { componentId } });
    expect(failCode(cards, [insert(rootId, instance(COMP))])).toBe("INVALID_TARGET");
    const sections = mustCommit(doc, [
      {
        type: "component.create",
        params: { nodeId: "n_sect0001", name: "Hero", componentId: "c_hero0001" },
      },
      insert(rootId, instance("c_hero0001")),
    ]);
    expect(Object.keys(sections.components ?? {})).toEqual(["c_hero0001"]);
  });

  it("blocks deleting a used component, then removes its whole tree", () => {
    const doc = mustCommit(withCard().doc, [create]);
    const del = { type: "component.delete", params: { componentId: COMP } };
    expect(failCode(doc, [del])).toBe("IN_USE");
    const gone = mustCommit(doc, [{ type: "node.delete", params: { nodeId: INST } }, del]);
    expect(gone.components).toBeUndefined();
    expect(gone.nodes[TITLE]).toBeUndefined();
  });

  it("does not let AI turn locked content into a component", () => {
    const doc = mustCommit(withCard().doc, [
      { type: "node.setLocked", params: { nodeId: TITLE, locked: true } },
    ]);
    expect(failCode(doc, [create], "ai")).toBe("LOCKED");
  });

  it("applyOverride ignores overrides that do not fit the node type", () => {
    const doc = withCard().doc;
    const title = doc.nodes[TITLE];
    if (!title) throw new Error("missing");
    expect(applyOverride(title, { href: "/x", assetId: "a_abcdef" }).props).toEqual(title.props);
    expect(applyOverride(title, { hidden: true }).hidden).toBe(true);
  });
});

describe("pages, artboards and assets", () => {
  it("sets and clears artboard and guides", () => {
    const { doc } = fixture();
    const pageId = doc.pageOrder[0];
    const set = mustCommit(doc, [
      {
        type: "page.update",
        params: { pageId, artboard: { width: 1080, height: 1350 }, guides: { x: [540], y: [] } },
      },
    ]);
    expect(set.pages[pageId ?? ""]?.artboard).toEqual({ width: 1080, height: 1350 });
    const cleared = mustCommit(set, [
      { type: "page.update", params: { pageId, artboard: null, guides: null } },
    ]);
    expect(cleared).toEqual(doc);
  });

  it("duplicates a page with fresh ids", () => {
    const { doc } = withCard();
    const copy = mustCommit(doc, [
      {
        type: "page.duplicate",
        params: { pageId: doc.pageOrder[0], newPageId: "p_copy0001", name: "Copy", slug: "copy" },
      },
    ]);
    expect(copy.pageOrder[1]).toBe("p_copy0001");
    expect(Object.keys(copy.nodes)).toHaveLength(Object.keys(doc.nodes).length * 2);
  });

  it("replaces an asset in place but never changes its kind", () => {
    const { doc } = fixture();
    const vector = {
      id: "a_vector01",
      kind: "vector",
      name: "V",
      viewBox: [0, 0, 10, 10],
      nodes: { v_shape001: { id: "v_shape001", type: "rect", x: 0, y: 0, width: 5, height: 5 } },
      rootIds: ["v_shape001"],
      origin: "drawn",
    };
    const added = mustCommit(doc, [{ type: "asset.add", params: { asset: vector } }]);
    const next = mustCommit(added, [
      { type: "asset.replace", params: { asset: { ...vector, viewBox: [0, 0, 20, 20] } } },
    ]);
    expect(next.assets.a_vector01).toMatchObject({ viewBox: [0, 0, 20, 20] });
    const font = {
      id: "a_vector01",
      kind: "font",
      name: "F",
      storage: { key: "f", mime: "font/woff2", bytes: 9, sha256: "a".repeat(64) },
    };
    expect(failCode(added, [{ type: "asset.replace", params: { asset: font } }])).toBe(
      "INVALID_TARGET",
    );
  });
});

describe("anchors", () => {
  const anchor = (nodeId: string, value: string | null) => ({
    type: "node.setAnchor",
    params: { nodeId, anchor: value },
  });

  it("are unique per page and dropped from copies", () => {
    const doc = mustCommit(withCard().doc, [anchor(CARD, "pricing")]);
    expect(failCode(doc, [anchor(TITLE, "pricing")])).toBe("CONFLICT");
    expect(failCode(doc, [anchor(TITLE, "has space")])).toBe("INVALID_PARAMS");
    const copied = mustCommit(doc, [
      { type: "node.duplicate", params: { nodeId: CARD, newId: "n_copy0001" } },
    ]);
    expect(copied.nodes.n_copy0001?.anchor).toBeUndefined();
    expect(mustCommit(doc, [anchor(CARD, null)]).nodes[CARD]?.anchor).toBeUndefined();
  });

  it("survive a page copy, and a clashing one is dropped when moved to another page", () => {
    const start = withCard().doc;
    const doc = mustCommit(start, [
      anchor("n_sect0001", "top"),
      {
        type: "page.duplicate",
        params: { pageId: start.pageOrder[0], newPageId: "p_copy0001", name: "C", slug: "c" },
      },
    ]);
    const other = doc.pages.p_copy0001?.rootId ?? "";
    expect(doc.nodes[doc.nodes[other]?.children[0] ?? ""]?.anchor).toBe("top");
    const moved = mustCommit(doc, [
      { type: "node.move", params: { nodeId: "n_sect0001", parentId: other } },
    ]);
    expect(moved.nodes.n_sect0001?.anchor).toBeUndefined();
  });
});

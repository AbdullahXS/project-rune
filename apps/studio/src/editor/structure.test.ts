import { createDocument, type NodeSpec, sequentialIds } from "@rune/document";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { moveAmongSiblings, moveNode } from "./commands.ts";
import {
  computeMove,
  firstChild,
  placeInSlot,
  selectableParent,
  siblingMove,
} from "./structure.ts";

function setup(sections: NodeSpec[]) {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const store = createEditorStore({ doc, save: async () => {}, now: () => 1 });
  const rootId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  for (const node of sections) {
    const r = store
      .getState()
      .dispatch([{ type: "node.insert", params: { parentId: rootId, node } }], {
        label: "i",
      });
    if (!r.ok) throw new Error("setup failed");
  }
  return { store, rootId };
}
const kids = (store: EditorStore, id: string) => store.getState().doc.nodes[id]?.children ?? [];
const txt = (text: string): NodeSpec => ({ type: "text", props: { text } });

describe("slots of an instance", () => {
  /** A card with a slot, a copy of it that fills the slot with two texts, and a text outside. */
  function cards() {
    const slot: NodeSpec = { type: "frame", id: "n_slot00001", children: [txt("usual")] };
    const card: NodeSpec = { type: "frame", id: "n_card00001", children: [slot] };
    const { store } = setup([
      {
        type: "section",
        id: "n_section01",
        children: [card, { ...txt("out"), id: "n_out000001" }],
      },
    ]);
    const own = (id: string) => ({ ...txt(id), id, fills: "n_slot00001" });
    const r = store.getState().dispatch(
      [
        {
          type: "component.create",
          params: {
            nodeId: "n_card00001",
            name: "Card",
            componentId: "c_card00001",
            instanceId: "n_copy00001",
          },
        },
        {
          type: "componentSet.create",
          params: { setId: "t_card00001", componentIds: ["c_card00001"] },
        },
        {
          type: "componentSet.addProperty",
          params: { setId: "t_card00001", name: "Content", kind: "slot", parts: ["n_slot00001"] },
        },
        { type: "node.insert", params: { parentId: "n_copy00001", node: own("n_own000001") } },
        { type: "node.insert", params: { parentId: "n_copy00001", node: own("n_own000002") } },
      ],
      { label: "card" },
    );
    if (!r.ok) throw new Error(r.error.message);
    return store;
  }

  it("take what is dropped on the instance or beside an element in it", () => {
    const store = cards();
    const { doc } = store.getState();
    const fills = "n_slot00001";
    const into = { nodeId: "n_out000001", parentId: "n_copy00001", fills };
    expect(computeMove(doc, "n_out000001", "n_own000002", "before")).toMatchObject({
      params: { ...into, index: 1 },
    });
    const on = computeMove(doc, "n_out000001", "n_copy00001", "on");
    expect(on).toMatchObject({ params: { ...into, index: 2 } });
    if (!on.ok) return;
    expect(moveNode(store, on.params)).toBe(true);
    expect(store.getState().doc.nodes.n_out000001).toMatchObject({ fills });
    // And out again.
    const out = computeMove(store.getState().doc, "n_out000001", "n_copy00001", "after");
    expect(out.ok && moveNode(store, out.params)).toBe(true);
    expect(store.getState().doc.nodes.n_out000001?.fills).toBeUndefined();
  });

  it("take new things next to the selected element", () => {
    const store = cards();
    store.getState().select("n_own000001");
    expect(placeInSlot(store.getState())).toEqual({
      parentId: "n_copy00001",
      index: 1,
      fills: "n_slot00001",
    });
    store.getState().select("n_out000001");
    expect(placeInSlot(store.getState())).toBeNull();
  });
});

describe("computeMove", () => {
  // root > [A, B, C]; each section holds some text; B also holds a frame F with one text.
  const build = () =>
    setup([
      { type: "section", children: [txt("a1"), txt("a2"), txt("a3")] },
      { type: "section", children: [{ type: "frame", children: [txt("f1")] }, txt("b2")] },
      { type: "section" },
    ]);

  it("same-parent move down accounts for the removed node", () => {
    const { store, rootId } = build();
    const [a, b, c] = kids(store, rootId) as [string, string, string];
    const [a1, a2, a3] = kids(store, a) as [string, string, string];
    const doc = store.getState().doc;
    // a1 dropped after a2: post-removal list is [a2, a3], so index 1 (not 2).
    const r = computeMove(doc, a1, a2, "after");
    expect(r).toEqual({ ok: true, params: { nodeId: a1, parentId: a, index: 1 }, noop: false });
    // a1 dropped after a3 (last): index 2.
    expect(computeMove(doc, a1, a3, "after")).toMatchObject({ params: { index: 2 } });
    // a3 dropped before a1: index 0.
    expect(computeMove(doc, a3, a1, "before")).toMatchObject({ params: { index: 0 } });
    // sections too
    expect(computeMove(doc, a, c, "after")).toMatchObject({
      params: { parentId: rootId, index: 2 },
    });
    expect(b).toBeTruthy();
  });

  it("dropping where the node already is is a no-op", () => {
    const { store } = build();
    const doc = store.getState().doc;
    const a = doc.nodes[doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? ""]?.children[0] ?? "";
    const [a1, a2] = doc.nodes[a]?.children ?? [];
    expect(computeMove(doc, a1 ?? "", a2 ?? "", "before")).toMatchObject({ ok: true, noop: true });
    expect(computeMove(doc, a2 ?? "", a1 ?? "", "after")).toMatchObject({ ok: true, noop: true });
  });

  it("dropping on a container appends and re-parents", () => {
    const { store, rootId } = build();
    const [a, b] = kids(store, rootId) as [string, string];
    const a1 = kids(store, a)[0] ?? "";
    const frame = kids(store, b)[0] ?? "";
    expect(computeMove(store.getState().doc, a1, frame, "on")).toEqual({
      ok: true,
      params: { nodeId: a1, parentId: frame, index: 1 },
      noop: false,
    });
  });

  it("refuses moves that canContain or the tree forbids", () => {
    const { store, rootId } = build();
    const [a, b] = kids(store, rootId) as [string, string];
    const doc = store.getState().doc;
    const a1 = kids(store, a)[0] ?? "";
    const frame = kids(store, b)[0] ?? "";
    // A text cannot hold anything.
    expect(computeMove(doc, kids(store, b)[1] ?? "", a1, "on")).toMatchObject({ ok: false });
    // A section cannot go into a frame or a section.
    expect(computeMove(doc, a, frame, "on")).toMatchObject({ ok: false });
    expect(computeMove(doc, a, b, "on")).toMatchObject({ ok: false });
    // A text cannot sit beside a section (that would put it at the page root).
    expect(computeMove(doc, a1, b, "before")).toMatchObject({ ok: false });
    // No dropping a node into itself or its descendants.
    expect(computeMove(doc, b, b, "on")).toMatchObject({ ok: false });
    expect(computeMove(doc, frame, kids(store, frame)[0] ?? "", "before").ok).toBe(false);
    // The page root cannot be moved.
    expect(computeMove(doc, rootId, a, "on")).toMatchObject({ ok: false });
  });

  it("siblingMove stops at both ends", () => {
    const { store, rootId } = build();
    const [a, b, c] = kids(store, rootId) as [string, string, string];
    const doc = store.getState().doc;
    expect(siblingMove(doc, a, -1)).toBeNull();
    expect(siblingMove(doc, c, 1)).toBeNull();
    expect(siblingMove(doc, a, 1)).toEqual({ nodeId: a, parentId: rootId, index: 1 });
    expect(siblingMove(doc, b, -1)).toEqual({ nodeId: b, parentId: rootId, index: 0 });
    expect(siblingMove(doc, rootId, 1)).toBeNull();
  });

  it("selection helpers", () => {
    const { store, rootId } = build();
    const doc = store.getState().doc;
    const [a, b] = kids(store, rootId) as [string, string];
    const frame = kids(store, b)[0] ?? "";
    expect(selectableParent(doc, a)).toBeNull();
    expect(selectableParent(doc, frame)).toBe(b);
    expect(firstChild(doc, a)).toBe(kids(store, a)[0]);
    expect(firstChild(doc, kids(store, a)[0] ?? "")).toBeNull();
  });
});

describe("move through the store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("moves with the computed params and undo restores the original order", () => {
    const { store, rootId } = setup([
      { type: "section", children: [txt("1"), txt("2"), txt("3")] },
      { type: "section" },
    ]);
    const [a, b] = kids(store, rootId) as [string, string];
    const [t1, t2, t3] = kids(store, a) as [string, string, string];
    const before = [...kids(store, a)];

    // Same-parent move down: t1 after t2.
    const r = computeMove(store.getState().doc, t1, t2, "after");
    if (!r.ok) throw new Error(r.reason);
    expect(moveNode(store, r.params)).toBe(true);
    expect(kids(store, a)).toEqual([t2, t1, t3]);

    // Re-parent into the other section.
    const r2 = computeMove(store.getState().doc, t3, b, "on");
    if (!r2.ok) throw new Error(r2.reason);
    moveNode(store, r2.params);
    expect(kids(store, b)).toEqual([t3]);

    store.getState().undo();
    store.getState().undo();
    expect(kids(store, a)).toEqual(before);
    expect(kids(store, b)).toEqual([]);
    expect(store.getState().doc.nodes[t3]?.parentId).toBe(a);
  });

  it("moveAmongSiblings is a single undoable step and is a no-op at the edge", () => {
    const { store, rootId } = setup([{ type: "section" }, { type: "section" }]);
    const [a, b] = kids(store, rootId) as [string, string];
    moveAmongSiblings(store, a, -1);
    expect(store.getState().history.past).toHaveLength(2);
    moveAmongSiblings(store, a, 1);
    expect(kids(store, rootId)).toEqual([b, a]);
    store.getState().undo();
    expect(kids(store, rootId)).toEqual([a, b]);
  });
});

import { commit, createDocument, type Operation, type RuneDocument } from "@rune/document";
import { expect, it } from "vitest";
import { createEditorStore } from "../store/editor-store.ts";
import { paste, serialize } from "./clipboard.ts";

const op = (type: string, params: Record<string, unknown>): Operation => ({ type, params });
const run = (doc: RuneDocument, ops: Operation[]) => {
  const r = commit(doc, ops, { actor: "user" });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};
const rootOf = (doc: RuneDocument) => doc.pages[doc.pageOrder[0] as string]?.rootId as string;
const CARD = "n_cardinst1";
const words = (id: string, text: string) => ({ id, type: "text", props: { text } });

/** A card whose slot holds an element of its own. */
function designed() {
  const doc = createDocument({ name: "A" });
  const slot = { id: "n_slot00001", type: "frame", children: [words("n_usual0001", "Usual")] };
  const card = { id: "n_card00001", type: "frame", children: [slot] };
  const section = { id: "n_section01", type: "section", stays: true, children: [card] };
  return run(doc, [
    op("node.insert", { parentId: rootOf(doc), node: section }),
    op("component.create", {
      nodeId: card.id,
      name: "Card",
      componentId: "c_card00001",
      instanceId: CARD,
    }),
    op("componentSet.create", { setId: "t_card00001", componentIds: ["c_card00001"] }),
    op("componentSet.addProperty", {
      setId: "t_card00001",
      name: "Content",
      kind: "slot",
      parts: [slot.id],
    }),
    op("node.insert", {
      parentId: CARD,
      node: { ...words("n_own000001", "Own"), fills: slot.id },
    }),
  ]);
}
const pasted = (from: RuneDocument, ids: string[], into: RuneDocument) => {
  const store = createEditorStore({ doc: into, save: async () => {} });
  expect(paste(store, serialize(from, ids))).toBe(true);
  const { doc, selected } = store.getState();
  return { doc, node: doc.nodes[selected[0] as string] };
};

it("copies an instance with what fills its slots", () => {
  const { doc, node } = pasted(designed(), [CARD], designed());
  const [child] = node?.children ?? [];
  // Another project has another card, even when the ids are the same.
  expect(node?.type).toBe("frame");
  const slot = doc.nodes[child as string];
  expect(slot?.children.map((id) => doc.nodes[id]?.props)).toEqual([{ text: "Own" }]);
  expect(doc.nodes[slot?.children[0] as string]).not.toHaveProperty("fills");

  const same = designed();
  const again = pasted(same, [CARD], same);
  expect(again.node?.type).toBe("instance");
  expect(again.doc.nodes[again.node?.children[0] as string]).toMatchObject({
    fills: "n_slot00001",
    props: { text: "Own" },
  });
});

it("copies an element out of a slot, and keeps what stays in place", () => {
  const doc = designed();
  expect(pasted(doc, ["n_own000001"], doc).node).toMatchObject({ props: { text: "Own" } });
  expect(pasted(doc, ["n_section01"], doc).node).toMatchObject({ type: "section", stays: true });
});

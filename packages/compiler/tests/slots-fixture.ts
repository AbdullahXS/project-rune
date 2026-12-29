import { createDocument, type NodeSpec, type Operation, sequentialIds } from "@rune/document";
import { apply } from "./fixture.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
const words = (id: string, text: string, more = {}): NodeSpec => ({
  type: "text",
  id,
  props: { text },
  ...more,
});
const instance = (id: string, componentId: string, children: NodeSpec[] = [], overrides = {}) =>
  ({
    type: "instance",
    id,
    props: { componentId, ...(Object.keys(overrides).length > 0 && { overrides }) },
    children,
  }) as NodeSpec;
const inSlot = { fills: "n_slot00001" };

/**
 * A card with a slot: as it is, filled with elements, filled with another component, and inside a
 * panel that fills it and lets its copies change the words there.
 */
export function slotDocument() {
  const base = createDocument({ name: "Slots", ids: sequentialIds() });
  const root = base.pages[base.pageOrder[0] as string]?.rootId as string;
  const card: NodeSpec = {
    type: "frame",
    id: "n_card00001",
    name: "Card",
    children: [
      words("n_title0001", "Title"),
      {
        type: "frame",
        id: "n_slot00001",
        name: "Body",
        style: { base: { direction: "rtl" } },
        children: [
          words("n_usual0001", "Usual"),
          { type: "button", id: "n_usualgo01", props: { label: "Usual button" } },
        ],
      },
    ],
  };
  return apply(base, [
    op("node.insert", {
      parentId: root,
      node: { type: "section", id: "n_section01", children: [card, words("n_tag000001", "New")] },
    }),
    op("component.create", {
      nodeId: "n_card00001",
      componentId: "c_card00001",
      name: "Card",
      instanceId: "n_plain0001",
    }),
    op("component.create", {
      nodeId: "n_tag000001",
      componentId: "c_tag000001",
      name: "Tag",
      instanceId: "n_tagplain1",
    }),
    op("componentSet.create", { setId: "t_card00001", componentIds: ["c_card00001"] }),
    op("componentSet.addProperty", {
      setId: "t_card00001",
      name: "Content",
      kind: "slot",
      parts: ["n_slot00001"],
    }),
    op("node.insert", {
      parentId: "n_section01",
      node: instance("n_filled001", "c_card00001", [
        words("n_mine00001", "Mine", { ...inSlot, style: { base: { opacity: 0.8 } } }),
        { type: "button", id: "n_minego001", props: { label: "Mine too" }, ...inSlot },
      ]),
    }),
    op("node.insert", {
      parentId: "n_section01",
      node: instance("n_tagged001", "c_card00001", [
        { ...instance("n_taginside", "c_tag000001"), ...inSlot },
      ]),
    }),
    op("node.insert", {
      parentId: "n_section01",
      node: {
        type: "frame",
        id: "n_panel0001",
        children: [
          instance("n_incard001", "c_card00001", [
            words("n_inwords01", "Panel words", { ...inSlot, style: { base: { opacity: 0.7 } } }),
            { type: "button", id: "n_ingo00001", props: { label: "Panel button" }, ...inSlot },
          ]),
        ],
      },
    }),
    op("component.create", {
      nodeId: "n_panel0001",
      componentId: "c_panel0001",
      name: "Panel",
      instanceId: "n_panelone1",
    }),
    op("node.insert", {
      parentId: "n_section01",
      node: instance("n_paneltwo1", "c_panel0001", [], {
        n_inwords01: { text: "Other words" },
        n_ingo00001: { href: "/" },
      }),
    }),
  ]);
}

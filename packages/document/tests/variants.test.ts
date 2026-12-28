import { describe, expect, it } from "vitest";
import { type RuneDocument, type RuneNode, sequentialIds, setOf } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const SET = "t_button01";
const SIZE = "q_size0001";
const LABEL = "q_label001";
const ICON = "q_icon0001";
const INST = "n_inst0001";
const TITLE = "n_title001";
const NOTE = "n_note0001";
const op = (type: string, params: Record<string, unknown>) => ({ type, params });

/** A card with a title, a note and a nested badge, as a set of two sizes. */
function withSet(): RuneDocument {
  const { doc, rootId } = fixture();
  return mustCommit(doc, [
    insert(rootId, {
      type: "section",
      id: "n_sect0001",
      children: [
        { type: "frame", id: "n_badge001", children: [{ type: "text", id: "n_bdgtxt01" }] },
        { type: "frame", id: "n_star0001", children: [] },
        {
          type: "frame",
          id: "n_card0001",
          children: [
            { type: "heading", id: TITLE, props: { text: "Title", level: 3 } },
            { type: "text", id: NOTE, props: { text: "Note" } },
          ],
        },
      ],
    }),
    op("component.create", { nodeId: "n_badge001", name: "Badge", componentId: "c_badge001" }),
    op("component.create", { nodeId: "n_star0001", name: "Star", componentId: "c_star0001" }),
    insert("n_card0001", {
      type: "instance",
      id: "n_slot0001",
      props: { componentId: "c_badge001" },
    }),
    op("component.create", {
      nodeId: "n_card0001",
      name: "Card",
      componentId: "c_card0001",
      instanceId: INST,
    }),
    op("componentSet.create", { setId: SET, componentIds: ["c_card0001"] }),
    op("componentSet.addProperty", {
      setId: SET,
      propertyId: SIZE,
      name: "Size",
      kind: "choice",
      options: ["Small", "Large"],
    }),
    op("componentSet.addProperty", {
      setId: SET,
      propertyId: LABEL,
      name: "Label",
      kind: "text",
      parts: [TITLE],
    }),
    op("componentSet.addProperty", {
      setId: SET,
      propertyId: ICON,
      name: "Icon",
      kind: "swap",
      parts: ["n_slot0001"],
    }),
    op("componentSet.addVariant", {
      fromId: "c_card0001",
      componentId: "c_card0002",
      values: { [SIZE]: "Large" },
    }),
  ]);
}
const inst = (doc: RuneDocument) => doc.nodes[INST] as Extract<RuneNode, { type: "instance" }>;
const partIn = (doc: RuneDocument, componentId: string, type: string) => {
  const root = doc.nodes[doc.components?.[componentId]?.rootId ?? ""];
  return root?.children.find((id) => doc.nodes[id]?.type === type) as string;
};

describe("component variants", () => {
  it("copies a variant, names it by its options and binds its parts", () => {
    const doc = withSet();
    const set = doc.componentSets?.[SET];
    expect(doc.components?.c_card0002?.name).toBe("Card / Large");
    expect(set?.variants.map((v) => v.values[SIZE])).toEqual(["Small", "Large"]);
    const label = set?.properties.find((p) => p.id === LABEL);
    expect(label?.kind === "text" && label.parts).toEqual([
      TITLE,
      partIn(doc, "c_card0002", "heading"),
    ]);
  });

  it("keeps changes across variants where the part exists, and gives them back otherwise", () => {
    const start = withSet();
    const largeNote = partIn(start, "c_card0002", "text");
    const largeTitle = partIn(start, "c_card0002", "heading");
    const changed = mustCommit(start, [
      op("node.delete", { nodeId: largeNote }),
      op("node.updateProps", {
        nodeId: INST,
        props: { overrides: { [TITLE]: { text: "Mine" }, [NOTE]: { text: "My note" } } },
      }),
    ]);
    const large = mustCommit(changed, [
      op("instance.choose", { nodeId: INST, values: { [SIZE]: "Large" } }),
    ]);
    expect(inst(large).props).toEqual({
      componentId: "c_card0002",
      overrides: { [largeTitle]: { text: "Mine" }, [NOTE]: { text: "My note" } },
    });
    const back = mustCommit(large, [
      op("instance.choose", { nodeId: INST, values: { [SIZE]: "Small" } }),
    ]);
    expect(inst(back).props).toEqual(inst(changed).props);
  });

  it("matches separately drawn components by kind and name", () => {
    const { doc, rootId } = fixture();
    const card = (n: number, extra: Record<string, unknown>[] = []) => ({
      type: "frame",
      id: `n_box${n}00001`,
      children: [
        ...extra,
        { type: "text", id: `n_lab${n}00001`, name: "Label", props: { text: "x" } },
      ],
    });
    const made = mustCommit(doc, [
      insert(rootId, {
        type: "section",
        children: [card(1), card(2, [{ type: "text", props: { text: "other" } }])],
      }),
      op("component.create", {
        nodeId: "n_box100001",
        name: "A",
        componentId: "c_a00001",
        instanceId: INST,
      }),
      op("component.create", { nodeId: "n_box200001", name: "B", componentId: "c_b00001" }),
      op("componentSet.create", {
        setId: SET,
        componentIds: ["c_a00001", "c_b00001"],
        propertyId: SIZE,
      }),
      op("node.updateProps", {
        nodeId: INST,
        props: { overrides: { n_lab100001: { text: "Hi" } } },
      }),
      op("instance.choose", { nodeId: INST, values: { [SIZE]: "B" } }),
    ]);
    expect(inst(made).props.overrides).toEqual({ n_lab200001: { text: "Hi" } });
  });

  it("sets text and swapped parts through properties, and resets them", () => {
    const doc = mustCommit(withSet(), [
      op("instance.setProperty", { nodeId: INST, propertyId: LABEL, value: "Buy" }),
      op("instance.setProperty", { nodeId: INST, propertyId: ICON, value: "c_star0001" }),
    ]);
    expect(inst(doc).props.overrides).toEqual({
      [TITLE]: { text: "Buy" },
      n_slot0001: { componentId: "c_star0001" },
    });
    const large = mustCommit(doc, [
      op("instance.choose", { nodeId: INST, values: { [SIZE]: "Large" } }),
    ]);
    expect(inst(large).props.overrides).toEqual({
      [partIn(doc, "c_card0002", "heading")]: { text: "Buy" },
      [partIn(doc, "c_card0002", "instance")]: { componentId: "c_star0001" },
    });
    const reset = mustCommit(doc, [
      op("instance.setProperty", { nodeId: INST, propertyId: LABEL, value: null }),
      op("instance.setProperty", { nodeId: INST, propertyId: ICON, value: "c_badge001" }),
    ]);
    expect(inst(reset).props.overrides).toBeUndefined();
  });

  it("refuses a swap that would put a component inside itself, and deleting a swapped one", () => {
    const doc = withSet();
    expect(
      failCode(doc, [
        op("node.updateProps", {
          nodeId: "n_slot0001",
          props: { overrides: { n_bdgtxt01: { componentId: "c_card0001" } } },
        }),
      ]),
    ).toBe("INVALID_TARGET");
    const swapped = mustCommit(doc, [
      op("instance.setProperty", { nodeId: INST, propertyId: ICON, value: "c_star0001" }),
      op("node.delete", { nodeId: doc.nodes.n_sect0001?.children[1] }),
    ]);
    expect(failCode(swapped, [op("component.delete", { componentId: "c_star0001" })])).toBe(
      "IN_USE",
    );
  });

  it("detaches with the swapped part, and leaves the set when a component goes", () => {
    const doc = mustCommit(
      withSet(),
      [
        op("instance.setProperty", { nodeId: INST, propertyId: ICON, value: "c_star0001" }),
        op("component.detach", { instanceId: INST, newId: "n_copy0001" }),
        op("component.delete", { componentId: "c_card0002" }),
      ],
      "user",
      sequentialIds("yy"),
    );
    const slot = doc.nodes[doc.nodes.n_copy0001?.children[2] ?? ""];
    expect(slot?.type === "instance" && slot.props.componentId).toBe("c_star0001");
    expect(setOf(doc, "c_card0002")).toBeNull();
    expect(doc.componentSets?.[SET]?.variants).toHaveLength(1);
  });

  it("renames options everywhere and refuses to drop one in use", () => {
    const doc = mustCommit(withSet(), [
      op("componentSet.updateProperty", {
        setId: SET,
        propertyId: SIZE,
        renameOption: { from: "Large", to: "Big" },
      }),
    ]);
    expect(doc.componentSets?.[SET]?.variants[1]?.values[SIZE]).toBe("Big");
    expect(
      failCode(doc, [
        op("componentSet.updateProperty", { setId: SET, propertyId: SIZE, removeOption: "Big" }),
      ]),
    ).toBe("IN_USE");
  });

  it("binds a part in every variant, and takes in a component that was drawn on its own", () => {
    const doc = withSet();
    const noteTwin = partIn(doc, "c_card0002", "text");
    const bound = mustCommit(
      doc,
      [
        op("componentSet.addProperty", {
          setId: SET,
          propertyId: "q_note0001",
          name: "Note",
          kind: "switch",
          parts: [NOTE],
        }),
        op("node.insert", {
          parentId: "n_sect0001",
          node: {
            type: "frame",
            id: "n_other001",
            children: [{ type: "heading", id: "n_othhead1", props: { text: "Title", level: 2 } }],
          },
        }),
        op("component.create", { nodeId: "n_other001", name: "Wide", componentId: "c_wide0001" }),
        op("componentSet.include", { setId: SET, componentId: "c_wide0001" }),
      ],
      "user",
      sequentialIds("yy"),
    );
    const set = bound.componentSets?.[SET];
    const parts = (id: string) => {
      const p = set?.properties.find((q) => q.id === id);
      return p && "parts" in p ? p.parts : [];
    };
    expect(parts("q_note0001")).toEqual([NOTE, noteTwin]);
    expect(set?.variants.at(-1)?.values[SIZE]).toBe("Wide");
    // Its heading is the title, so a text that was typed goes along.
    expect(parts(LABEL)).toContain("n_othhead1");
    const used = mustCommit(bound, [
      op("instance.setProperty", { nodeId: INST, propertyId: LABEL, value: "Mine" }),
      op("instance.choose", { nodeId: INST, values: { [SIZE]: "Wide" } }),
    ]);
    expect(inst(used).props.overrides?.n_othhead1).toEqual({ text: "Mine" });
  });
});

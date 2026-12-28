import { createDocument, type Operation, type RuneDocument, sequentialIds } from "@rune/document";
import { apply } from "./fixture.ts";

export const op = (type: string, params: Record<string, unknown>): Operation => ({ type, params });
export const THEME = "g_theme001";
export const LIGHT = "i_light001";
export const DARK = "i_dark0001";
export const COUNT = "y_count001";
export const MEMBER = "y_member01";
export const MENU = "p_menu0001";
export const NOTICE = "p_notice01";
const BIG = "q_size0001";
const SLOT = "q_slot0001";

const click = (nodeId: string, ...rules: Record<string, unknown>[]) =>
  op("node.setInteractions", { nodeId, interactions: { click: rules } });
const button = (id: string, label: string) => ({ type: "button", id, props: { label } });
const when = (variable: string, is: string, value: unknown) => ({
  match: "all",
  tests: [{ variable, is, value }],
});

/** A shop with a menu overlay, a notice, a counter, a dark theme and a card in two variants. */
export function interactiveDocument(): RuneDocument {
  const base = createDocument({
    name: "Shop",
    ids: sequentialIds(),
    now: "2026-01-01T00:00:00.000Z",
  });
  const root = base.pages[base.pageOrder[0] as string]?.rootId as string;
  return apply(base, [
    op("variable.add", { id: COUNT, name: "Count", value: 0 }),
    op("variable.add", { id: MEMBER, name: "Member", value: false }),
    op("modeGroup.add", {
      groupId: THEME,
      name: "Theme",
      modes: [
        { id: LIGHT, name: "Light" },
        { id: DARK, name: "Dark" },
      ],
    }),
    ...[
      ["bg", "#101010"],
      ["text", "#fafafa"],
    ].map(([key, value]) =>
      op("mode.setValue", { groupId: THEME, modeId: DARK, group: "color", key, value }),
    ),
    op("page.add", { name: "About", slug: "about", rootId: "n_aboutrt01" }),
    op("page.add", { pageId: MENU, name: "Menu", slug: "menu", rootId: "n_menurt001" }),
    op("page.add", { pageId: NOTICE, name: "Notice", slug: "notice", rootId: "n_noticert1" }),
    op("page.setOverlay", {
      pageId: MENU,
      overlay: {
        position: "trigger",
        offset: 8,
        width: 240,
        backdrop: { color: "#000000", opacity: 0.4 },
      },
    }),
    op("page.setOverlay", {
      pageId: NOTICE,
      overlay: { position: "centre", closeOutside: false, closeEscape: false },
    }),
    op("node.insert", {
      parentId: "n_aboutrt01",
      node: {
        type: "section",
        children: [{ type: "text", id: "n_total0001", props: { text: "-" } }],
      },
    }),
    op("node.insert", {
      parentId: "n_menurt001",
      node: {
        type: "section",
        children: [
          { type: "link", id: "n_about0001", props: { text: "About", href: "/about" } },
          button("n_swap00001", "Show notice"),
        ],
      },
    }),
    op("node.insert", {
      parentId: "n_noticert1",
      node: { type: "section", children: [button("n_close0001", "Done")] },
    }),
    op("node.insert", {
      parentId: root,
      node: {
        type: "section",
        id: "n_main00001",
        style: { base: { paddingTop: 40, paddingLeft: 40, minHeight: 600 } },
        children: [
          button("n_open00001", "Menu"),
          button("n_add000001", "Add"),
          button("n_dark00001", "Dark"),
          { type: "text", id: "n_count0001", props: { text: "none" } },
          { type: "text", id: "n_full00001", props: { text: "Basket full" } },
          { type: "link", id: "n_pay000001", props: { text: "Pay", href: "/about" } },
          {
            type: "frame",
            id: "n_panel0001",
            style: { base: { backgroundColor: { token: "color.bg" } } },
            modes: { [THEME]: DARK },
            children: [{ type: "text", id: "n_inside001", props: { text: "Night" } }],
          },
          { type: "frame", id: "n_dot000001", style: { base: { width: 10, height: 10 } } },
          { type: "frame", id: "n_star000001", style: { base: { width: 30, height: 30 } } },
          {
            type: "frame",
            id: "n_card000001",
            children: [{ type: "text", id: "n_cardtxt01", props: { text: "Card" } }],
          },
        ],
      },
    }),
    op("component.create", { nodeId: "n_dot000001", name: "Dot", componentId: "c_dot00001" }),
    op("component.create", { nodeId: "n_star000001", name: "Star", componentId: "c_star0001" }),
    op("node.insert", {
      parentId: "n_card000001",
      node: { type: "instance", id: "n_slot00001", props: { componentId: "c_dot00001" } },
    }),
    op("component.create", {
      nodeId: "n_card000001",
      name: "Card",
      componentId: "c_card0001",
      instanceId: "n_inst00001",
    }),
    op("componentSet.create", { setId: "t_card0001", componentIds: ["c_card0001"] }),
    op("componentSet.addProperty", {
      setId: "t_card0001",
      propertyId: BIG,
      name: "Size",
      kind: "choice",
      options: ["Small", "Big"],
    }),
    op("componentSet.addProperty", {
      setId: "t_card0001",
      propertyId: SLOT,
      name: "Mark",
      kind: "swap",
      parts: ["n_slot00001"],
    }),
    op("componentSet.addVariant", {
      fromId: "c_card0001",
      componentId: "c_card0002",
      values: { [BIG]: "Big" },
    }),
    op("instance.setProperty", { nodeId: "n_inst00001", propertyId: SLOT, value: "c_star0001" }),
    op("instance.choose", { nodeId: "n_inst00001", values: { [BIG]: "Big" } }),
    click("n_inst00001", { actions: [{ do: "toggle", variable: MEMBER }] }),
    click("n_open00001", { actions: [{ do: "open", pageId: MENU }] }),
    click("n_swap00001", { actions: [{ do: "swap", pageId: NOTICE }] }),
    click("n_close0001", { actions: [{ do: "close" }] }),
    click(
      "n_add000001",
      { when: when(COUNT, "above", 1), actions: [{ do: "set", variable: COUNT, value: 0 }] },
      { actions: [{ do: "add", variable: COUNT, by: 1 }] },
    ),
    click("n_dark00001", { actions: [{ do: "mode", groupId: THEME, modeId: DARK }] }),
    // A link that asks first: without two things in the basket it says so instead.
    click("n_pay000001", {
      when: when(COUNT, "below", 2),
      actions: [{ do: "open", pageId: NOTICE }],
    }),
    op("node.setBindings", { nodeId: "n_count0001", bind: { text: COUNT } }),
    op("node.setBindings", { nodeId: "n_total0001", bind: { text: COUNT } }),
    op("node.setBindings", { nodeId: "n_full00001", bind: { shown: when(COUNT, "is", 2) } }),
  ]);
}

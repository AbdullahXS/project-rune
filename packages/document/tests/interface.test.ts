import { describe, expect, it } from "vitest";
import { dnaAt, loadDocument, publishedPages, type RuneDocument } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params });
const THEME = "g_theme001";
const LIGHT = "i_light001";
const DARK = "i_dark0001";
const BTN = "n_button01";
const MENU = "p_menu0001";
const COUNT = "y_count001";
const OPEN = "y_open0001";

function base(): RuneDocument {
  const { doc, rootId } = fixture();
  return mustCommit(doc, [
    insert(rootId, {
      type: "section",
      id: "n_sect0001",
      children: [
        { type: "button", id: BTN, props: { label: "Go" } },
        { type: "text", id: "n_text0001", props: { text: "0" } },
      ],
    }),
    op("page.add", { pageId: MENU, rootId: "n_menurt01", name: "Menu", slug: "menu" }),
    op("page.setOverlay", { pageId: MENU, overlay: { position: "centre" } }),
    op("variable.add", { id: COUNT, name: "Count", value: 0 }),
    op("variable.add", { id: OPEN, name: "Member", value: false }),
    op("modeGroup.add", {
      groupId: THEME,
      name: "Theme",
      modes: [
        { id: LIGHT, name: "Light" },
        { id: DARK, name: "Dark" },
      ],
    }),
    op("mode.setValue", {
      groupId: THEME,
      modeId: DARK,
      group: "color",
      key: "bg",
      value: "#000000",
    }),
  ]);
}
const click = (...actions: Record<string, unknown>[]) =>
  op("node.setInteractions", { nodeId: BTN, interactions: { click: [{ actions }] } });

describe("token modes", () => {
  it("applies to an element and what is in it; the nearest choice wins", () => {
    const doc = mustCommit(base(), [
      op("node.setMode", { nodeId: "n_sect0001", groupId: THEME, modeId: DARK }),
    ]);
    expect(dnaAt(doc, BTN).color.bg).toEqual({ value: "#000000", role: "bg" });
    const inner = mustCommit(doc, [
      op("node.setMode", { nodeId: BTN, groupId: THEME, modeId: LIGHT }),
    ]);
    expect(dnaAt(inner, BTN).color.bg?.value).toBe("#FFFFFF");
  });
  it("keeps a token in one group, and the first mode as the design system", () => {
    const doc = mustCommit(base(), [
      op("modeGroup.add", {
        groupId: "g_brand001",
        name: "Brand",
        modes: [{ name: "A" }, { id: "i_brandb01", name: "B" }],
      }),
    ]);
    const value = { group: "color", key: "bg", value: "#123456" };
    expect(
      failCode(doc, [
        op("mode.setValue", { groupId: "g_brand001", modeId: "i_brandb01", ...value }),
      ]),
    ).toBe("CONFLICT");
    expect(failCode(doc, [op("mode.setValue", { groupId: THEME, modeId: LIGHT, ...value })])).toBe(
      "INVALID_TARGET",
    );
    expect(
      failCode(doc, [
        op("mode.setValue", { groupId: THEME, modeId: DARK, ...value, value: "red" }),
      ]),
    ).toBe("INVALID_PARAMS");
  });
  it("follows a renamed token and lets go of a deleted one", () => {
    const doc = mustCommit(base(), [
      op("token.upsert", { group: "color", key: "extra", value: { value: "#111111" } }),
      op("mode.setValue", {
        groupId: THEME,
        modeId: DARK,
        group: "color",
        key: "extra",
        value: "#eeeeee",
      }),
      op("token.upsert", { group: "color", key: "renamed", value: { value: "#111111" } }),
      op("token.delete", { path: "color.extra", reassignTo: "color.renamed" }),
    ]);
    expect(doc.modeGroups?.[THEME]?.modes[1]?.values.color).toEqual({
      bg: "#000000",
      renamed: "#eeeeee",
    });
    const gone = mustCommit(doc, [op("token.delete", { path: "color.renamed" })]);
    expect(gone.modeGroups?.[THEME]?.modes[1]?.values.color).toEqual({ bg: "#000000" });
  });
  it("does not let a font go that a mode uses", () => {
    const doc = mustCommit(base(), [
      op("token.upsert", {
        group: "font",
        key: "other",
        value: { family: "Lora", source: "google", weights: [400], fallback: "serif" },
      }),
      op("mode.setValue", {
        groupId: THEME,
        modeId: DARK,
        group: "font",
        key: "body",
        value: "other",
      }),
    ]);
    expect(failCode(doc, [op("token.delete", { path: "font.other" })])).toBe("IN_USE");
  });
  it("removing a mode or group takes the choices and actions with it", () => {
    const doc = mustCommit(base(), [
      op("node.setMode", { nodeId: "n_sect0001", groupId: THEME, modeId: DARK }),
      click({ do: "mode", groupId: THEME, modeId: DARK }),
      op("mode.remove", { groupId: THEME, modeId: DARK }),
    ]);
    expect(doc.nodes.n_sect0001?.modes).toBeUndefined();
    expect(doc.nodes[BTN]?.interactions).toBeUndefined();
    expect(
      mustCommit(doc, [op("modeGroup.remove", { groupId: THEME })]).modeGroups,
    ).toBeUndefined();
  });
});

describe("interactions, conditions and overlays", () => {
  it("stores rules, and survives saving and loading", () => {
    const doc = mustCommit(base(), [
      op("node.setInteractions", {
        nodeId: BTN,
        interactions: {
          click: [
            {
              when: { match: "all", tests: [{ variable: COUNT, is: "above", value: 2 }] },
              actions: [{ do: "open", pageId: MENU }],
            },
            { actions: [{ do: "add", variable: COUNT, by: 1 }] },
          ],
        },
      }),
      op("node.setBindings", { nodeId: "n_text0001", bind: { text: COUNT } }),
    ]);
    const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
    expect(loaded.ok && loaded.doc).toEqual(doc);
  });
  it.each([
    ["a comparison of the wrong kind", { tests: [{ variable: COUNT, is: "contains", value: 1 }] }],
    ["a value of the wrong kind", { tests: [{ variable: COUNT, is: "is", value: "1" }] }],
    ["an unknown variable", { tests: [{ variable: "y_nothing1", is: "is", value: 1 }] }],
  ])("refuses %s", (_, when) => {
    expect(
      failCode(base(), [
        op("node.setBindings", { nodeId: BTN, bind: { shown: { match: "all", ...when } } }),
      ]),
    ).toBe("INVALID_RESULT");
  });
  it("refuses script addresses, code and pages that are not overlays", () => {
    const doc = base();
    expect(failCode(doc, [click({ do: "go", href: "javascript:alert(1)" })])).toBe(
      "INVALID_PARAMS",
    );
    expect(failCode(doc, [click({ do: "run", code: "alert(1)" })])).toBe("INVALID_PARAMS");
    expect(failCode(doc, [click({ do: "open", pageId: doc.pageOrder[0] })])).toBe("INVALID_RESULT");
    expect(failCode(doc, [click({ do: "toggle", variable: COUNT })])).toBe("INVALID_RESULT");
  });
  it("an overlay that goes takes what opened it with it", () => {
    const doc = mustCommit(base(), [
      click({ do: "open", pageId: MENU }, { do: "toggle", variable: OPEN }),
    ]);
    expect(publishedPages(doc)).toEqual([doc.pageOrder[0]]);
    const deleted = mustCommit(doc, [op("page.delete", { pageId: MENU })]);
    expect(deleted.nodes[BTN]?.interactions?.click?.[0]?.actions).toEqual([
      { do: "toggle", variable: OPEN },
    ]);
    expect(failCode(doc, [op("variable.delete", { id: OPEN })])).toBe("IN_USE");
  });
  it("the home page stays a page", () => {
    const doc = base();
    expect(
      failCode(doc, [
        op("page.setOverlay", { pageId: doc.pageOrder[0], overlay: { position: "top" } }),
      ]),
    ).toBe("INVALID_TARGET");
  });
  it("an older version brings its variables and modes back", () => {
    const doc = mustCommit(base(), [
      op("node.setMode", { nodeId: "n_sect0001", groupId: THEME, modeId: DARK }),
      click({ do: "open", pageId: MENU }, { do: "toggle", variable: OPEN }),
    ]);
    const cleared = mustCommit(doc, [
      op("node.setInteractions", { nodeId: BTN, interactions: null }),
      op("variable.delete", { id: OPEN }),
      op("modeGroup.remove", { groupId: THEME }),
      op("page.delete", { pageId: MENU }),
    ]);
    const old = JSON.parse(JSON.stringify(doc));
    const one = mustCommit(cleared, [
      op("version.restore", { document: old, nodeId: "n_sect0001" }),
    ]);
    expect(one.nodes.n_sect0001?.modes).toEqual({ [THEME]: DARK });
    expect(one.nodes[BTN]?.interactions?.click?.[0]?.actions).toEqual([
      { do: "toggle", variable: OPEN },
    ]);
    const all = mustCommit(cleared, [op("version.restore", { document: old })]);
    expect({ ...all, meta: null }).toEqual({ ...doc, meta: null });
  });
});

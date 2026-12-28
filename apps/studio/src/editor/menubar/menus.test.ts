import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import {
  type Command,
  isSubmenu,
  MENUS,
  type MenuHost,
  type MenuId,
  menuSections,
} from "./menus.ts";

const host = (over: Partial<MenuHost> = {}): MenuHost => ({
  panels: [
    { id: "create", title: "Create" },
    { id: "history", title: "History" },
  ],
  dark: true,
  signedIn: false,
  toggleTheme: vi.fn(),
  back: vi.fn(),
  exportProject: vi.fn(),
  exportRune: vi.fn(),
  publish: vi.fn(),
  about: vi.fn(),
  settings: vi.fn(),
  errorLog: vi.fn(),
  account: vi.fn(),
  ...over,
});

function setup() {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const store = createEditorStore({ doc, save: async () => {}, now: () => 1 });
  const rootId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  store.getState().dispatch(
    [
      {
        type: "node.insert",
        params: {
          parentId: rootId,
          node: { type: "section", children: [{ type: "text", props: { text: "a" } }] },
        },
      },
    ],
    { label: "i" },
  );
  const section = store.getState().doc.nodes[rootId]?.children[0] ?? "";
  const text = store.getState().doc.nodes[section]?.children[0] ?? "";
  const h = host();
  const all = (id: MenuId): Command[] =>
    menuSections(id, store, h)
      .flat()
      .flatMap((e) => (isSubmenu(e) ? e.items : [e]));
  const get = (id: MenuId, key: string) => {
    const found = all(id).find((c) => c.id === key);
    if (!found) throw new Error(`No ${key} in ${id}`);
    return found;
  };
  return { store, text, h, all, get };
}

describe("menu bar", () => {
  it("names every entry, once per menu", () => {
    const { store, text, all } = setup();
    store.getState().select(text);
    for (const { id } of MENUS) {
      const entries = all(id);
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.every((e) => e.label.trim())).toBe(true);
      expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    }
  });

  it("greys out what needs a selection", () => {
    const { store, text, get } = setup();
    expect(get("edit", "copy").disabled).toBe(true);
    expect(get("arrange", "front").disabled).toBe(true);
    store.getState().select(text);
    expect(get("edit", "copy").disabled).toBe(false);
    expect(get("arrange", "front").disabled).toBe(false);
  });

  it("runs the real thing", () => {
    const { store, text, h, get } = setup();
    store.getState().select(text);
    get("edit", "delete").run();
    expect(store.getState().doc.nodes[text]).toBeUndefined();
    get("edit", "undo").run();
    expect(store.getState().doc.nodes[text]).toBeDefined();
    expect(get("edit", "redo").disabled).toBe(false);
    get("edit", "select-all").run();
    expect(store.getState().selection).not.toBeNull();
    get("insert", "tool-text").run();
    expect(store.getState().tool).toBe("text");
    get("file", "export").run();
    expect(h.exportProject).toHaveBeenCalledOnce();
  });

  it("checks what is on", () => {
    const { store, get } = setup();
    get("view", "mobile").run();
    expect(get("view", "mobile").checked).toBe(true);
    expect(get("view", "desktop").checked).toBe(false);
    get("view", "grid").run();
    expect(get("view", "grid").checked).toBe(true);
    get("window", "panel-history").run();
    expect(get("window", "panel-history").checked).toBe(true);
    get("window", "panel-history").run();
    expect(store.getState().panel).toBeNull();
  });

  it("leaves the page alone while a film is open", () => {
    const { store, text, get } = setup();
    store.getState().select(text);
    store.setState({ compositionId: "c" });
    expect(get("edit", "delete").disabled).toBe(true);
    expect(get("insert", "tool-text").disabled).toBe(true);
    expect(get("file", "export").disabled).toBe(true);
    expect(get("file", "export-rune").disabled).toBeUndefined();
  });
});

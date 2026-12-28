import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../store/editor-store.ts";
import { handleEditorKey, isTypingTarget, resolveShortcut } from "./shortcuts.ts";

const key = (init: KeyboardEventInit & { key: string }, target?: Element) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  if (target) {
    target.dispatchEvent(e); // sets target
  }
  return e;
};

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
          node: {
            type: "section",
            children: [
              { type: "text", props: { text: "a" } },
              { type: "text", props: { text: "b" } },
            ],
          },
        },
      },
    ],
    { label: "i" },
  );
  const section = store.getState().doc.nodes[rootId]?.children[0] ?? "";
  const [t1, t2] = store.getState().doc.nodes[section]?.children ?? [];
  return { store, rootId, section, t1: t1 ?? "", t2: t2 ?? "" };
}

/** Dispatches on a real element so e.target is set, and runs the handler. */
function press(
  store: ReturnType<typeof setup>["store"],
  target: Element,
  init: KeyboardEventInit & { key: string },
) {
  let handled = false;
  const listener = (e: Event) => {
    handled = handleEditorKey(store, e as KeyboardEvent);
  };
  document.addEventListener("keydown", listener);
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  document.removeEventListener("keydown", listener);
  return handled;
}

describe("resolveShortcut", () => {
  it("maps the documented keys", () => {
    expect(resolveShortcut(key({ key: "d", ctrlKey: true }))).toBe("duplicate");
    expect(resolveShortcut(key({ key: "d", metaKey: true }))).toBe("duplicate");
    expect(resolveShortcut(key({ key: "H", ctrlKey: true, shiftKey: true }))).toBe("toggleHidden");
    expect(resolveShortcut(key({ key: "L", ctrlKey: true, shiftKey: true }))).toBe("toggleLocked");
    expect(resolveShortcut(key({ key: "Delete" }))).toBe("delete");
    expect(resolveShortcut(key({ key: "Backspace" }))).toBe("delete");
    expect(resolveShortcut(key({ key: "Escape" }))).toBe("selectParent");
    expect(resolveShortcut(key({ key: "Enter" }))).toBe("selectFirstChild");
    expect(resolveShortcut(key({ key: "ArrowUp", altKey: true }))).toBe("moveUp");
    expect(resolveShortcut(key({ key: "ArrowDown", altKey: true }))).toBe("moveDown");
    expect(resolveShortcut(key({ key: "z", ctrlKey: true }))).toBe("undo");
    expect(resolveShortcut(key({ key: "z", ctrlKey: true, shiftKey: true }))).toBe("redo");
  });
  it("maps tool letters, arrows, grouping and order", () => {
    expect(resolveShortcut(key({ key: "d" }))).toBe("tool-divider");
    expect(resolveShortcut(key({ key: "r" }))).toBe("tool-rectangle");
    expect(resolveShortcut(key({ key: "ArrowUp" }))).toBe("nudge:0:-1");
    expect(resolveShortcut(key({ key: "ArrowRight", shiftKey: true }))).toBe("nudge:10:0");
    expect(resolveShortcut(key({ key: "g", ctrlKey: true }))).toBe("group");
    expect(resolveShortcut(key({ key: "G", ctrlKey: true, shiftKey: true }))).toBe("ungroup");
    expect(resolveShortcut(key({ key: "]" }))).toBe("z-front");
    expect(resolveShortcut(key({ key: "[", ctrlKey: true }))).toBe("z-backward");
  });
  it("does not claim unrelated chords", () => {
    expect(resolveShortcut(key({ key: "q" }))).toBeNull();
    expect(resolveShortcut(key({ key: "s", ctrlKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "d", ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "Delete", ctrlKey: true }))).toBeNull();
    expect(resolveShortcut(key({ key: "h", ctrlKey: true }))).toBeNull();
  });
});

describe("handleEditorKey", () => {
  it("is ignored inside inputs, textareas and contenteditable", () => {
    const { store, t1 } = setup();
    store.getState().select(t1);
    const input = document.body.appendChild(document.createElement("input"));
    const area = document.body.appendChild(document.createElement("textarea"));
    const editable = document.body.appendChild(document.createElement("p"));
    editable.setAttribute("contenteditable", "plaintext-only");
    const inner = editable.appendChild(document.createElement("span"));
    for (const el of [input, area, editable, inner]) {
      expect(isTypingTarget(el)).toBe(true);
      expect(press(store, el, { key: "Delete" })).toBe(false);
      expect(press(store, el, { key: "d", ctrlKey: true })).toBe(false);
    }
    expect(store.getState().doc.nodes[t1]).toBeDefined();
    expect(store.getState().history.past).toHaveLength(1);
    for (const el of [input, area, editable]) el.remove();
  });

  it("takes tool letters and undo after a tick box was clicked, and leaves it its own keys", () => {
    const { store, t1 } = setup();
    store.getState().select(t1);
    for (const type of ["checkbox", "radio"]) {
      const input = document.body.appendChild(document.createElement("input"));
      input.type = type;
      store.getState().setTool("select");
      expect(press(store, input, { key: "t" })).toBe(true);
      expect(store.getState().tool).toBe("text");
      for (const key of ["Delete", "ArrowRight", "Enter"])
        expect(press(store, input, { key })).toBe(false);
      expect(store.getState().doc.nodes[t1]).toBeDefined();
      expect(press(store, input, { key: "z", ctrlKey: true })).toBe(true);
      expect(press(store, input, { key: "z", ctrlKey: true, shiftKey: true })).toBe(true);
      const dialog = document.body.appendChild(document.createElement("div"));
      dialog.setAttribute("role", "dialog");
      dialog.append(input);
      store.getState().setTool("select");
      expect(press(store, input, { key: "t" })).toBe(false);
      dialog.remove();
    }
  });

  it("takes tool letters from a toolbar, but not its arrow keys", () => {
    const { store, t1 } = setup();
    store.getState().select(t1);
    for (const [role, letters] of [
      ["toolbar", true],
      ["radiogroup", true],
      ["listbox", false],
      ["dialog", false],
    ] as const) {
      const box = document.body.appendChild(document.createElement("div"));
      box.setAttribute("role", role);
      const button = box.appendChild(document.createElement("button"));
      store.getState().setTool("select");
      expect(press(store, button, { key: "L", shiftKey: true })).toBe(letters);
      expect(store.getState().tool).toBe(letters ? "arrow" : "select");
      expect(press(store, button, { key: "ArrowRight" })).toBe(false);
      box.remove();
    }
  });

  it("runs commands on the selection elsewhere", () => {
    const { store, section, t1, t2 } = setup();
    const div = document.body.appendChild(document.createElement("div"));
    store.getState().select(t1);

    expect(press(store, div, { key: "ArrowDown", altKey: true })).toBe(true);
    expect(store.getState().doc.nodes[section]?.children).toEqual([t2, t1]);

    expect(press(store, div, { key: "H", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(store.getState().doc.nodes[t1]?.hidden).toBe(true);
    expect(press(store, div, { key: "L", ctrlKey: true, shiftKey: true })).toBe(true);
    expect(store.getState().doc.nodes[t1]?.locked).toBe(true);

    expect(press(store, div, { key: "d", ctrlKey: true })).toBe(true);
    expect(store.getState().doc.nodes[section]?.children).toHaveLength(3);
    const copy = store.getState().selection;
    expect(copy).not.toBe(t1);

    expect(press(store, div, { key: "Escape" })).toBe(true);
    expect(store.getState().selection).toBe(section);
    expect(press(store, div, { key: "Escape" })).toBe(true);
    expect(store.getState().selection).toBeNull(); // top level: no selectable parent
    store.getState().select(t1);
    expect(press(store, div, { key: "Delete" })).toBe(true);
    expect(store.getState().doc.nodes[t1]).toBeUndefined();

    store.getState().select(section);
    expect(press(store, div, { key: "Enter" })).toBe(true);
    expect(store.getState().selection).toBe(store.getState().doc.nodes[section]?.children[0]);
    expect(press(store, div, { key: "Escape" })).toBe(true);
    expect(store.getState().selection).toBe(section);
    div.remove();
  });

  it("leaves Enter to buttons in the app chrome", () => {
    const { store, section } = setup();
    store.getState().select(section);
    const button = document.body.appendChild(document.createElement("button"));
    expect(press(store, button, { key: "Enter" })).toBe(false);
    expect(store.getState().selection).toBe(section);
    button.remove();
  });
});

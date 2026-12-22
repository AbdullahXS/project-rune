import { createDocument, sequentialIds } from "@rune/document";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "./editor-store.ts";

const make = () => {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const save = vi.fn(async () => {});
  const clock = { t: 1000 };
  const store = createEditorStore({ doc, save, now: () => clock.t });
  return { store, save, clock, doc };
};
const rootId = (s: EditorStore) => {
  const st = s.getState();
  return st.doc.pages[st.activePageId]?.rootId ?? "";
};
const insertSection = (s: EditorStore) =>
  s
    .getState()
    .dispatch(
      [{ type: "node.insert", params: { parentId: rootId(s), node: { type: "section" } } }],
      { label: "Insert" },
    );

describe("editor store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("dispatch success updates doc and history", () => {
    const { store } = make();
    const r = insertSection(store);
    expect(r.ok).toBe(true);
    expect(store.getState().doc.nodes[rootId(store)]?.children).toHaveLength(1);
    expect(store.getState().history.past).toHaveLength(1);
  });

  it("dispatch failure leaves state untouched", () => {
    const { store, save } = make();
    const before = store.getState();
    const r = store
      .getState()
      .dispatch(
        [{ type: "node.insert", params: { parentId: rootId(store), node: { type: "text" } } }],
        { label: "bad" },
      );
    expect(r.ok).toBe(false);
    expect(store.getState().doc).toBe(before.doc);
    expect(store.getState().history).toBe(before.history);
    vi.advanceTimersByTime(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it("undo and redo", () => {
    const { store } = make();
    insertSection(store);
    store.getState().undo();
    expect(store.getState().doc.nodes[rootId(store)]?.children).toHaveLength(0);
    store.getState().redo();
    expect(store.getState().doc.nodes[rootId(store)]?.children).toHaveLength(1);
  });

  it("coalesces typing with the same key into one undo step", () => {
    const { store, clock } = make();
    insertSection(store);
    const sec = store.getState().doc.nodes[rootId(store)]?.children[0] ?? "";
    store
      .getState()
      .dispatch([{ type: "node.insert", params: { parentId: sec, node: { type: "text" } } }], {
        label: "t",
      });
    const textId = store.getState().doc.nodes[sec]?.children[0] ?? "";
    for (const v of ["a", "ab", "abc"]) {
      clock.t += 100;
      store
        .getState()
        .dispatch([{ type: "node.updateProps", params: { nodeId: textId, props: { text: v } } }], {
          label: "Edit text",
          coalesceKey: `text:${textId}`,
        });
    }
    expect(store.getState().history.past).toHaveLength(3);
    store.getState().undo();
    const node = store.getState().doc.nodes[textId];
    expect(node && "text" in node.props ? node.props.text : null).toBe("");
  });

  it("clears selection when the node disappears", () => {
    const { store } = make();
    insertSection(store);
    const sec = store.getState().doc.nodes[rootId(store)]?.children[0] ?? "";
    store.getState().select(sec);
    expect(store.getState().selection).toBe(sec);
    store.getState().undo();
    expect(store.getState().selection).toBeNull();
  });

  it("debounces autosave and reports state", async () => {
    const { store, save } = make();
    insertSection(store);
    insertSection(store);
    expect(store.getState().saveState).toBe("saving");
    vi.advanceTimersByTime(399);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    await store.getState().flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.getState().saveState).toBe("saved");
  });

  it("flush writes immediately and surfaces save errors", async () => {
    const doc = createDocument({ name: "T", ids: sequentialIds() });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createEditorStore({ doc, save: async () => Promise.reject(new Error("x")) });
    insertSection(store);
    await store.getState().flush();
    expect(store.getState().saveState).toBe("error");
    err.mockRestore();
  });
});

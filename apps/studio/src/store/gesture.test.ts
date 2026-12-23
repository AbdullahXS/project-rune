import { createDocument, type StyleProps } from "@rune/document";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore } from "./editor-store.ts";

const fire = (type: string, target: EventTarget) =>
  target.dispatchEvent(new Event(type, { bubbles: true }));

describe("a drag in a panel", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div class="panel-right"><i></i></div>';
  });

  const setUp = () => {
    const store = createEditorStore({
      doc: createDocument({ name: "T" }),
      save: () => Promise.resolve(),
    });
    const { doc } = store.getState();
    const nodeId = Object.values(doc.pages)[0]?.rootId ?? "";
    const set = (style: StyleProps, key: string) =>
      store
        .getState()
        .dispatch([{ type: "node.updateStyle", params: { nodeId, target: "base", set: style } }], {
          label: "Style",
          coalesceKey: key,
        });
    const opacity = () => store.getState().doc.nodes[nodeId]?.style.base.opacity;
    return { store, set, opacity, knob: document.querySelector("i") as Element };
  };

  it("is one undo step, and the next drag is another", () => {
    const { store, set, opacity, knob } = setUp();
    fire("pointerdown", knob);
    set({ opacity: 0.1 }, "o");
    set({ opacity: 0.2 }, "o");
    fire("pointerup", knob);
    fire("pointerdown", knob);
    set({ opacity: 0.5 }, "o");
    set({ opacity: 0.6 }, "o");
    fire("pointerup", knob);
    store.getState().undo();
    expect(opacity()).toBe(0.2);
    store.getState().undo();
    expect(opacity()).toBeUndefined();
  });

  it("is taken back by Escape, and what is left of it does nothing", () => {
    const { set, opacity, knob } = setUp();
    set({ opacity: 0.9 }, "before");
    fire("pointerdown", knob);
    set({ opacity: 0.1 }, "o");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(opacity()).toBe(0.9);
    set({ opacity: 0.3 }, "o");
    expect(opacity()).toBe(0.9);
    fire("pointerup", knob);
    set({ opacity: 0.4 }, "o");
    expect(opacity()).toBe(0.4);
  });
});

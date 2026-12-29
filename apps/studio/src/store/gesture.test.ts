import { createDocument, type StyleProps } from "@rune/document";
import { beforeEach, describe, expect, it } from "vitest";
import { createEditorStore } from "./editor-store.ts";
import { pointerDown, typing, watchPointer } from "./gesture.ts";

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

describe("somebody is drawing or typing", () => {
  const frame = () => {
    document.body.innerHTML = "<iframe></iframe><input>";
    return document.querySelector("iframe")?.contentDocument as Document;
  };

  it("a press inside a frame of the canvas counts, until it is let go, here or there", () => {
    const doc = frame();
    const stop = watchPointer(doc);
    expect(pointerDown()).toBe(false);
    fire("pointerdown", doc.body);
    expect(pointerDown()).toBe(true);
    // A field that loses the keyboard ends no drag.
    document.querySelector("input")?.dispatchEvent(new Event("blur"));
    expect(pointerDown()).toBe(true);
    fire("pointerup", doc.body);
    expect(pointerDown()).toBe(false);
    fire("pointerdown", doc.body);
    fire("pointerup", document.body);
    expect(pointerDown()).toBe(false);
    fire("pointerdown", doc.body);
    stop();
    expect(pointerDown()).toBe(false);
  });

  it("words that the design does not have yet count, on the canvas and in a table", () => {
    const doc = frame();
    expect(typing()).toBe(false);
    doc.body.innerHTML = "<p data-rune-editing>one</p>";
    expect(typing()).toBe(true);
    doc.body.innerHTML = "";
    expect(typing()).toBe(false);
    document.body.innerHTML = '<textarea class="table-field" data-editing></textarea>';
    expect(typing()).toBe(true);
  });
});

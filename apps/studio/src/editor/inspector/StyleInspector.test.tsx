// @vitest-environment jsdom
import { createDocument, sequentialIds } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore, type EditorStore } from "../../store/editor-store.ts";
import { Inspector } from "../Inspector.tsx";
import { EditorStoreContext } from "../store-context.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let store: EditorStore;
let nodeId: string;

const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const byLabel = <T extends Element = HTMLElement>(label: string) => q<T>(`[aria-label="${label}"]`);

function type(el: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (el: Element | null) => act(() => (el as HTMLElement).click());
const style = () => store.getState().doc.nodes[nodeId]?.style;

beforeEach(() => {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  store = createEditorStore({ doc, save: async () => {}, mode: "advanced" });
  const st = store.getState();
  const rootId = st.doc.pages[st.activePageId]?.rootId ?? "";
  st.dispatch([{ type: "node.insert", params: { parentId: rootId, node: { type: "section" } } }], {
    label: "Insert",
  });
  nodeId = store.getState().doc.nodes[rootId]?.children[0] ?? "";
  store.getState().select(nodeId);
  store.getState().setViewport("mobile");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <Inspector />
      </EditorStoreContext.Provider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  store.dispose();
  vi.restoreAllMocks();
});

describe("style inspector", () => {
  it("shows the target and writes mobile padding, undo restores, reset unsets", () => {
    expect(q("[data-testid=style-target]")?.textContent).toBe("Mobile");
    const input = byLabel<HTMLInputElement>("Padding");
    expect(input).not.toBeNull();

    type(input as HTMLInputElement, "24");
    expect(style()?.mobile?.paddingTop).toBe(24);
    expect(style()?.mobile?.paddingLeft).toBe(24);
    expect(style()?.base.paddingTop).toBeUndefined();

    act(() => store.getState().undo());
    expect(style()?.mobile?.paddingTop).toBeUndefined();

    type(byLabel<HTMLInputElement>("Padding") as HTMLInputElement, "2rem");
    expect(style()?.mobile?.paddingTop).toBe("2rem");
    click(byLabel("Reset padding"));
    expect(style()?.mobile?.paddingTop).toBeUndefined();
    expect(style()?.mobile).toBeUndefined();
  });

  it("coalesces typing into one undo step", () => {
    const before = store.getState().history.past.length;
    const input = byLabel<HTMLInputElement>("Padding") as HTMLInputElement;
    type(input, "2");
    type(input, "24");
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it("rejects hostile input inline without dispatching", () => {
    const before = store.getState().doc;
    type(byLabel<HTMLInputElement>("Padding") as HTMLInputElement, "expression(alert(1))");
    expect(store.getState().doc).toBe(before);
    expect(q("[role=alert]")?.textContent).toMatch(/number/i);
  });

  it("writes hover when the toggle is on and shows inheritance", () => {
    click(
      Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Hover") ?? null,
    );
    expect(q("[data-testid=style-target]")?.textContent).toBe("Hover");
    type(byLabel<HTMLInputElement>("Padding") as HTMLInputElement, "8");
    expect(style()?.hover?.paddingTop).toBe(8);
  });

  it("applies a token from the picker", () => {
    const sel = byLabel<HTMLSelectElement>("Padding token") as HTMLSelectElement;
    act(() => {
      sel.value = "space.md";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(style()?.mobile?.paddingTop).toEqual({ token: "space.md" });
  });
});

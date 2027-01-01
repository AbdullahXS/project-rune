// @vitest-environment jsdom
import { createDocument, type Operation, sequentialIds } from "@rune/document";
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
  it("offers text around a picture where a text lies free, off on phones alone", () => {
    const run = (type: string, params: Record<string, unknown>) =>
      act(() => {
        store.getState().dispatch([{ type, params } as Operation], { label: "x" });
      });
    const free = { position: "absolute", left: 0, top: 0, width: 200, height: 100 };
    const add = (id: string, type: string, props: object, style: object) =>
      run("node.insert", { parentId: nodeId, node: { id, type, props, style: { base: style } } });
    const own = () => store.getState().doc.nodes.n_picture001?.style;
    const turn = () => byLabel<HTMLInputElement>("Wrap text");
    add("n_picture001", "image", {}, free);
    add("n_text000001", "text", { text: "In the layout" }, {});
    act(() => store.getState().select("n_picture001"));
    act(() => store.getState().setViewport("desktop"));
    expect(turn()).toBeNull();
    add("n_text000002", "text", { text: "Free" }, free);
    expect(turn()?.checked).toBe(false);

    click(turn());
    expect(own()?.base.flowAround).toEqual({ distance: 16 });
    type(byLabel<HTMLInputElement>("Distance to text") as HTMLInputElement, "24");
    expect(own()?.base.flowAround).toEqual({ distance: 24 });
    type(byLabel<HTMLInputElement>("Distance to text") as HTMLInputElement, "900");
    expect(own()?.base.flowAround).toEqual({ distance: 24 });
    expect(q("[role=alert]")).not.toBeNull();
    type(byLabel<HTMLInputElement>("Distance to text") as HTMLInputElement, "24");

    act(() => store.getState().setViewport("mobile"));
    expect(turn()?.closest(".si-row")?.getAttribute("data-state")).toBe("inherited");
    click(turn());
    expect(own()?.mobile?.flowAround).toBe("none");
    expect(turn()?.checked).toBe(false);
    act(() => store.getState().undo());
    expect(turn()?.checked).toBe(true);
    act(() => store.getState().redo());
    click(byLabel("Reset wrap text"));
    expect(own()?.mobile?.flowAround).toBeUndefined();

    act(() => store.getState().setViewport("desktop"));
    click(turn());
    expect(own()?.base).not.toHaveProperty("flowAround");
    act(() => store.getState().select("n_text000002"));
    expect(turn()).toBeNull();
  });

  it("shows the target and writes mobile padding, undo restores, reset unsets", () => {
    expect(q("[data-testid=style-target]")?.textContent).toBe("Mobile");
    const input = byLabel<HTMLInputElement>("Padding top");
    expect(input).not.toBeNull();

    type(input as HTMLInputElement, "24");
    expect(style()?.mobile?.paddingTop).toBe(24);
    expect(style()?.mobile?.paddingLeft).toBe(24);
    expect(style()?.base.paddingTop).toBeUndefined();

    act(() => store.getState().undo());
    expect(style()?.mobile?.paddingTop).toBeUndefined();

    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "2rem");
    expect(style()?.mobile?.paddingTop).toBe("2rem");
    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "");
    // An empty field goes back once it is left, not while typing.
    act(() => {
      byLabel("Padding top")?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(style()?.mobile?.paddingTop).toBeUndefined();
    expect(style()?.mobile).toBeUndefined();
  });

  it("coalesces typing into one undo step", () => {
    const before = store.getState().history.past.length;
    const input = byLabel<HTMLInputElement>("Padding top") as HTMLInputElement;
    type(input, "2");
    type(input, "24");
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it("rejects hostile input inline without dispatching", () => {
    const before = store.getState().doc;
    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "expression(alert(1))");
    expect(store.getState().doc).toBe(before);
    expect(q(".ct-error")?.textContent).toMatch(/number/i);
  });

  it("writes to the state chosen in the strip, and goes back to normal", () => {
    const strip = byLabel("State");
    click(
      Array.from(strip?.querySelectorAll("button") ?? []).find((b) => b.textContent === "Hover") ??
        null,
    );
    expect(q("[data-testid=style-target]")?.textContent).toBe("Hover");
    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "8");
    expect(style()?.hover?.paddingTop).toBe(8);
    expect(byLabel("Changed in Hover")?.textContent).toContain("Padding top");
    click(byLabel("Reset padding top"));
    expect(style()?.hover?.paddingTop).toBeUndefined();
    click(byLabel("Back to normal"));
    expect(q("[data-testid=style-target]")?.textContent).toBe("Mobile");
  });

  it("takes a design system value by name", () => {
    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "md");
    expect(style()?.mobile?.paddingTop).toEqual({ token: "space.md" });
    expect(byLabel<HTMLInputElement>("Padding top")?.value).toBe("md");
  });

  it("keeps everything when the level changes", async () => {
    type(byLabel<HTMLInputElement>("Padding top") as HTMLInputElement, "24");
    const before = store.getState().doc;
    act(() => store.getState().setMode("guided"));
    expect(byLabel("Padding top")).toBeNull();
    // Guided is loaded when it is first asked for.
    await vi.waitFor(
      async () => {
        await act(async () => {});
        expect(q("[role=tablist][aria-label=Steps]")).not.toBeNull();
      },
      { timeout: 15_000 },
    );
    act(() => store.getState().setMode("advanced"));
    expect(byLabel<HTMLInputElement>("Padding top")?.value).toBe("24");
    expect(store.getState().doc).toBe(before);
  }, 20_000);
});

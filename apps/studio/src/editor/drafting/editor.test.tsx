// @vitest-environment jsdom
/** The whole editor by keyboard, and the finished drawing in what is published. */
import { renderPage } from "@rune/compiler";
import {
  createDocument,
  type Drafting,
  sequentialIds,
  type VectorAsset,
  validateDocument,
} from "@rune/document";
import type { Of } from "@rune/drafting";
import { vectorToSvg } from "@rune/graphics";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { EditorStoreContext } from "../store-context.tsx";
import DraftingEditor from "./DraftingEditor.tsx";
import { placeDrafting } from "./make.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // jsdom has no layout; the stage needs a size to know where its middle is.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 600),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open() {
  const doc = createDocument({
    name: "T",
    ids: sequentialIds("t"),
    now: "2026-01-01T00:00:00.000Z",
  });
  const store = createEditorStore({ doc, save: async () => {}, mode: "advanced" });
  placeDrafting(store, "Plan");
  const id = store.getState().vectorAssetId as string;
  const done = vi.fn();
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={store}>
        <DraftingEditor assetId={id} onDone={done} />
      </EditorStoreContext.Provider>,
    ),
  );
  const asset = () => store.getState().doc.assets[id] as VectorAsset & { drafting: Drafting };
  const stage = () => host.querySelector('[role="application"]') as HTMLElement;
  const key = (k: string, target: Element = stage(), more: KeyboardEventInit = {}) =>
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }),
      );
    });
  const field = (name: string) => {
    const found = [...host.querySelectorAll("label.dr-value")].find(
      (l) => l.querySelector("span")?.textContent === name,
    );
    return found?.querySelector("input") as HTMLInputElement;
  };
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  return {
    store,
    asset,
    stage,
    key,
    field,
    type,
    done,
    list: () => Object.values(asset().drafting.entities),
  };
}

describe("the drawing editor", () => {
  it("draws, changes and undoes by keyboard alone", () => {
    const { store, key, field, type, list, done } = open();
    key("l");
    type(field("X"), "0");
    type(field("Y"), "0");
    key("Enter", field("Y"));
    type(field("Length"), "2ft 3in");
    type(field("Angle"), "90");
    key("Enter", field("Angle"));
    const line = list()[0] as Of<"line">;
    expect(line.b[1]).toBeCloseTo(685.8, 9);
    expect(line.b[0]).toBeCloseTo(0, 9);
    // The next line starts at the end of this one.
    type(field("Length"), "1m");
    type(field("Angle"), "0");
    key("Enter", field("Length"));
    expect(list()).toHaveLength(2);
    key("Escape");
    key("Escape");
    key("a", undefined, { ctrlKey: true });
    expect(host.textContent).toContain("2 selected");
    key("Delete");
    expect(list()).toHaveLength(0);
    act(() => store.getState().undo());
    expect(list()).toHaveLength(2);
    key("Escape");
    expect(done).toHaveBeenCalled();
  });

  it("says what is wrong with a typed value and keeps it out of the drawing", () => {
    const { key, field, type, list } = open();
    key("c");
    type(field("X"), "0");
    key("Enter", field("X"));
    type(field("Radius"), "abc");
    key("Enter", field("Radius"));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("cannot be read");
    expect(list()).toHaveLength(0);
    type(field("Diameter"), "50");
    key("Enter", field("Diameter"));
    expect(list()[0]).toMatchObject({ type: "circle", r: 25 });
  });

  it("shows no empty number, whatever is selected", () => {
    const { key, field, type } = open();
    key("r");
    type(field("X"), "0");
    type(field("Y"), "0");
    key("Enter", field("Y"));
    type(field("Width"), "200");
    type(field("Height"), "100");
    key("Enter", field("Width"));
    key("v");
    key("]");
    const inputs = [...host.querySelectorAll<HTMLInputElement>(".dr-side input:not([type])")];
    expect(inputs.length).toBeGreaterThan(5);
    for (const i of inputs) expect(i.value || i.placeholder, i.ariaLabel ?? "").not.toBe("");
    expect(host.querySelector(".dr-side")?.textContent).toContain("200 cm²");
    // Everything that can be used has a name.
    for (const el of host.querySelectorAll("button, input, select, [role=radio]")) {
      const name =
        el.getAttribute("aria-label") || el.textContent || el.closest("label")?.textContent;
      expect(name, el.outerHTML.slice(0, 200)).toBeTruthy();
    }
  });

  it("is in the page, in the SVG and in a saved and reopened project", () => {
    const { store, key, field, type, asset } = open();
    key("c");
    type(field("X"), "0");
    type(field("Y"), "0");
    key("Enter", field("Y"));
    type(field("Radius"), "25.4");
    key("Enter", field("Radius"));
    const { doc } = store.getState();
    const again = validateDocument(JSON.parse(JSON.stringify(doc)));
    if (!again.ok) throw new Error("not valid");
    expect(again.doc.assets[asset().id]).toEqual(asset());
    const svg = vectorToSvg(asset());
    // One inch is 96 pixels, on paper and on screen.
    expect(svg).toContain("A96 96");
    const page = JSON.stringify(
      renderPage(doc, doc.pageOrder[0] as string, { mode: "export", assetUrl: () => undefined }),
    );
    expect(page).toContain("A96 96");
  });
});

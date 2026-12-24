// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorStoreContext } from "../editor/store-context.tsx";
import { createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { CompInspector } from "./CompInspector.tsx";
import { SessionContext } from "./context.tsx";
import { createSession, type Session } from "./session.ts";
import { Timeline } from "./Timeline.tsx";
import { sample } from "./testing.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let editor: EditorStore;
let session: Session;
let ids: string[];

const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const byLabel = <T extends Element = HTMLElement>(label: string) => q<T>(`[aria-label="${label}"]`);
const click = (el: Element | null) => act(() => (el as HTMLElement).click());
const layer = (i: number) => session.comp().layers[ids[i] as string];

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const made = sample();
  ids = made.ids;
  editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
  editor.getState().openComposition(made.compId);
  session = createSession(editor, made.compId);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <EditorStoreContext.Provider value={editor}>
        <SessionContext.Provider value={session}>
          <CompInspector />
          <Timeline />
        </SessionContext.Provider>
      </EditorStoreContext.Provider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("inspector", () => {
  it("shows the composition until a layer is picked", () => {
    expect(q('aside[aria-label="Inspector"]')?.textContent).toContain("Frame rate");
    act(() => session.view.getState().selectLayers([ids[1] as string]));
    expect(q(".nt")?.textContent).toBe("Top");
    expect(byLabel("Layer name")).toBeNull();
    expect(byLabel("Animate Position")).not.toBeNull();
  });

  it("starts animating from the stopwatch and undoes it in one step", () => {
    act(() => session.view.getState().selectLayers([ids[1] as string]));
    click(byLabel("Animate Position"));
    const keys = () =>
      (layer(1) as { transform: { position: { keys?: unknown[] } } }).transform.position.keys;
    expect(keys()?.length).toBe(1);
    act(() => editor.getState().undo());
    expect(keys()).toBeUndefined();
  });
});

describe("timeline", () => {
  const names = () => all(".tl-name").map((e) => e.textContent);

  it("lists layers top first", () => {
    expect(names()).toEqual(["Top", "Bottom"]);
  });

  it("hides and locks a layer from its row", () => {
    click(byLabel("Show Top"));
    expect(layer(1)?.hidden).toBe(true);
    click(byLabel("Lock Top"));
    expect(layer(1)?.locked).toBe(true);
  });

  it("opens a layer's properties and draws a key for each key", () => {
    act(() => session.view.getState().selectLayers([ids[1] as string]));
    click(byLabel("Animate Position"));
    click(byLabel("Top properties"));
    expect(all(".tl-key").length).toBe(1);
    expect(all(".tl-key")[0]?.getAttribute("aria-label")).toBe("Top Position keyframe at 00:00:00");
  });
});

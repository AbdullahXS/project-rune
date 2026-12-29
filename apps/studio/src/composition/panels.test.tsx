// @vitest-environment jsdom
import {
  cameraPathId,
  createLayer,
  type Layer,
  type LayerOf,
  packCameraPath,
} from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorStoreContext } from "../editor/store-context.tsx";
import { createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { CompInspector } from "./CompInspector.tsx";
import { SessionContext } from "./context.tsx";
import { createSession, type Session } from "./session.ts";
import { Timeline } from "./Timeline.tsx";
import { sample } from "./testing.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// What the tracks load beside the editor arrives before the test's page is taken away.
afterAll(() => vi.dynamicImportSettled());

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

describe("another file for a clip", () => {
  const storage = { mime: "video/mp4", bytes: 9, width: 640, height: 360, duration: 4, fps: 30 };
  const take = (n: number) => {
    const sha256 = String(n).repeat(64);
    const file = { ...storage, key: `local/${sha256}`, sha256, hasAudio: false };
    return {
      id: `a_take00000${n}`,
      kind: "video",
      name: `Take ${n}`,
      origin: "upload",
      storage: file,
    };
  };

  it("leaves the shake that was measured on the old one behind", () => {
    const [moved, still] = [
      [0, 9, -9, 0],
      [0, 0, 0, 0],
    ];
    const camera = packCameraPath({
      ...{ from: 0, step: 1 / 30, x: moved, y: moved },
      ...{ angle: still, scale: still },
    });
    const path = cameraPathId(camera);
    const clip = createLayer(session.comp(), "video", {
      props: {
        assetId: "a_take000001",
        stabilise: { strength: 1, smoothness: 1, zoom: 1.2, path },
      } as never,
    }) as Layer;
    act(() => {
      session.run(
        [
          { type: "asset.add", params: { asset: { ...take(1), cameraPaths: { [path]: camera } } } },
          { type: "asset.add", params: { asset: take(2) } },
          { type: "layer.add", params: { compositionId: session.comp().id, layers: [clip] } },
        ],
        "Add",
      );
      session.view.getState().selectLayers([clip.id]);
    });
    const props = () => (session.comp().layers[clip.id] as LayerOf<"video">).props;
    const kept = () => {
      const asset = editor.getState().doc.assets.a_take000001;
      return asset?.kind === "video" ? asset.cameraPaths : null;
    };
    expect(props().stabilise).toBeDefined();
    expect(byLabel("Zoom used")).not.toBeNull();
    const select = byLabel<HTMLSelectElement>("Footage") as HTMLSelectElement;
    act(() => {
      select.value = "a_take000002";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(props().assetId).toBe("a_take000002");
    expect(props().stabilise).toBeUndefined();
    expect(byLabel("Zoom used")).toBeNull();
    expect(kept()).toBeUndefined();
    act(() => editor.getState().undo());
    expect(props()).toMatchObject({ assetId: "a_take000001", stabilise: { path } });
    expect(kept()).toEqual({ [path]: camera });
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

// @vitest-environment jsdom
import {
  commit,
  createComposition,
  createDocument,
  createLayer,
  sequentialIds,
} from "@rune/document";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { EditorStoreContext } from "../editor/store-context.tsx";
import { createEditorStore } from "../store/editor-store.ts";
import * as actions from "./actions.ts";
import { renderAssets } from "./assets.ts";
import { SessionContext } from "./context.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { setOp } from "./edits.ts";
import { type Measured, pageLayers } from "./page-layers.ts";
import { createSession } from "./session.ts";
import { sample } from "./testing.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const engine = vi.hoisted(() => ({
  videoFormats: vi.fn(async () => ["mp4-h264"]),
  exportVideo: vi.fn(() => new Promise<Blob>(() => {})),
}));
vi.mock("./engine.ts", () => ({ loadEngine: async () => engine }));
vi.mock("../platform/index.ts", () => ({
  getPlatform: () => ({
    blobs: { get: async () => ({ bytes: new Uint8Array([1, 2, 3]) }) },
  }),
}));
vi.mock("../editor/export/font-cache.ts", () => ({
  loadWebFonts: async () => ({
    css: "@font-face { font-weight: 400; src: url(https://fonts.gstatic.com/a.woff2); }",
    files: new Map([["https://fonts.gstatic.com/a.woff2", new Uint8Array([1])]]),
  }),
}));

function open() {
  const made = sample();
  const editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
  editor.getState().openComposition(made.compId);
  const session = createSession(editor, made.compId);
  return { ...made, editor, session, notice: () => session.view.getState().notice };
}

describe("fonts", () => {
  it("adds a face once however much is typed", async () => {
    const added: unknown[] = [];
    vi.stubGlobal(
      "FontFace",
      class {
        async load() {}
      },
    );
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { add: (face: unknown) => added.push(face) },
    });
    const { doc } = sample();
    const own = structuredClone(doc);
    const [key] = Object.keys(own.dna.font) as [string];
    own.dna.font[key] = {
      family: "Mine",
      source: "asset",
      assetId: "a_font",
      weights: [400],
      fallback: "serif",
    };
    own.assets.a_font = { id: "a_font", kind: "font", storage: { sha256: "abc" } } as never;
    const assets = renderAssets(() => own);
    for (const text of ["a", "ab", "abc"]) {
      await assets.font(key, { weight: 400, italic: false, text });
    }
    expect(added.length).toBe(1);
    // Another set of weights is a face of its own.
    own.dna.font[key] = { ...own.dna.font[key], weights: [400, 700] };
    await assets.font(key, { weight: 700, italic: false, text: "abc" });
    expect(added.length).toBe(2);

    own.dna.font[key] = { ...own.dna.font[key], family: "Web", source: "google", weights: [400] };
    for (const text of ["x", "xy", "xyz"]) {
      await assets.font(key, { weight: 400, italic: false, text });
    }
    expect(added.length).toBe(3);
    vi.unstubAllGlobals();
  });
});

describe("refused edits", () => {
  it("says why a composition cannot hold itself, until the next edit", () => {
    const s = open();
    const outer = createComposition({ name: "Outer", ids: sequentialIds("o") });
    s.editor
      .getState()
      .dispatch([{ type: "composition.add", params: { composition: outer } }], { label: "a" });
    const nested = createLayer(outer, "comp", { props: { compId: outer.id } as never });
    const inner = s.session.comp();
    const holder = createLayer(inner, "comp", { props: { compId: outer.id } as never });
    s.session.run(
      [{ type: "layer.add", params: { compositionId: inner.id, layers: [holder] } }],
      "h",
    );
    s.session.view.getState().selectLayers([holder.id]);
    actions.copy(s.session);
    const there = createSession(s.editor, outer.id);
    actions.paste(there);
    expect(there.view.getState().notice).toBeTruthy();
    expect(nested.type).toBe("comp");
    there.run([{ type: "layer.add", params: { compositionId: outer.id, layers: [] } }], "none");
    there.run(
      [
        {
          type: "composition.update",
          params: { compositionId: outer.id, set: { name: "Renamed" } },
        },
      ],
      "r",
    );
    expect(there.view.getState().notice).toBeNull();
  });

  it("says why a picture from another project cannot be pasted", () => {
    const from = open();
    const doc = from.editor.getState().doc;
    const picture = {
      id: "a_picture1",
      kind: "image",
      name: "Pic",
      origin: "upload",
      storage: {
        key: "picture",
        sha256: "a".repeat(64),
        mime: "image/png",
        bytes: 3,
        width: 4,
        height: 4,
      },
    };
    const layer = createLayer(from.session.comp(), "image", {
      props: { assetId: picture.id } as never,
    });
    const added = commit(
      doc,
      [
        { type: "asset.add", params: { asset: picture } },
        { type: "layer.add", params: { compositionId: from.compId, layers: [layer] } },
      ],
      { actor: "user" },
    );
    if (!added.ok) throw new Error(added.error.message);
    const has = createEditorStore({ doc: added.doc, save: async () => {}, mode: "advanced" });
    const source = createSession(has, from.compId);
    source.view.getState().selectLayers([layer.id]);
    actions.copy(source);

    const other = open();
    const before = other.session.comp().layerOrder.length;
    actions.paste(other.session);
    expect(other.notice()).toBeTruthy();
    expect(other.session.comp().layerOrder.length).toBe(before);
  });
});

describe("undo during a drag", () => {
  it("gives the drag up and leaves one clean step", () => {
    const s = open();
    const id = s.ids[0] as string;
    const x = () =>
      (s.session.comp().layers[id] as { transform: { position: { v: number[] } } }).transform
        .position.v[0];
    const start = x();
    const move = (v: number) => [setOp(s.session.comp(), id, "transform.position", { v: [v, 0] })];
    s.session.run(move(5), "a");
    const drag = s.session.begin("Move");
    drag.update(move(50));
    s.editor.getState().undo();
    expect(s.session.view.getState().draft).toBeNull();
    drag.update(move(60));
    drag.commit();
    expect(x()).toBe(start);
    s.editor.getState().redo();
    expect(x()).toBe(5);
  });
});

describe("export", () => {
  it("stays busy when another kind is clicked while it runs", async () => {
    vi.stubGlobal("CSS", { escape: (v: string) => v });
    const s = open();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <EditorStoreContext.Provider value={s.editor}>
          <SessionContext.Provider value={s.session}>
            <ExportDialog onClose={() => {}} />
          </SessionContext.Provider>
        </EditorStoreContext.Provider>,
      ),
    );
    const button = (name: string) =>
      [...document.querySelectorAll<HTMLElement>("button, [role=radio]")].find(
        (b) => b.textContent === name,
      );
    await act(async () => button("Export")?.click());
    expect(document.querySelector("progress")).not.toBeNull();
    // The choice of what to export is locked, so no second export can start.
    expect(document.querySelector<HTMLSelectElement>('[aria-label="Export as"]')?.disabled).toBe(
      true,
    );
    expect(engine.exportVideo).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    host.remove();
  });
});

describe("page as layers", () => {
  const element = (more: Partial<Measured>): Measured => ({
    name: "Box",
    box: { x: 0, y: 0, width: 100, height: 100 },
    opacity: 1,
    ...more,
  });
  const run = (e: Measured) => {
    const doc = createDocument({ name: "T", ids: sequentialIds() });
    const comp = createComposition({ width: 200, height: 200, ids: sequentialIds("c") });
    return pageLayers(doc, comp, { width: 100, height: 100 }, [e]);
  };

  it("carries a box shadow as a drop shadow, in composition pixels", () => {
    const { layers, dropped } = run(
      element({
        background: "rgb(255, 255, 255)",
        shadow: "rgba(0, 0, 0, 0.5) 0px 10px 20px 0px",
      }),
    );
    const effect = layers[0]?.effects[0] as never as {
      type: string;
      params: Record<"distance" | "radius" | "angle", { v: number }>;
    };
    expect(effect.type).toBe("dropShadow");
    expect(effect.params.distance.v).toBe(20);
    expect(effect.params.radius.v).toBe(40);
    expect(effect.params.angle.v).toBe(90);
    expect(dropped).toEqual([]);
  });

  it("names what layers cannot carry", () => {
    const side = (width: number) => ({ width, color: "rgb(0, 0, 0)", style: "solid" });
    const stops = Array.from({ length: 9 }, (_, i) => `rgb(0, 0, 0) ${i * 10}%`).join(", ");
    const { dropped } = run(
      element({
        borders: [side(0), side(0), side(2), side(0)],
        radii: [8, 0, 8, 0],
        backgroundImage: `linear-gradient(90deg, ${stops})`,
      }),
    );
    expect(dropped).toEqual([
      "borders that differ by side",
      "corners that differ",
      "gradient stops beyond eight",
    ]);
  });
});

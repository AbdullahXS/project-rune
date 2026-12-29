// @vitest-environment jsdom
import { MATERIAL_LOOKS, type ModelAsset, type SceneObject } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorStoreContext } from "../../editor/store-context.tsx";
import { createEditorStore, type EditorStore } from "../../store/editor-store.ts";
import { CompInspector } from "../CompInspector.tsx";
import { SessionContext } from "../context.tsx";
import { InsertMenu } from "../InsertMenu.tsx";
import { createSession, type Session } from "../session.ts";
import { sample } from "../testing.ts";
import { type Content, LIGHTS, SHAPES } from "./build.ts";
import { insert3d } from "./SceneInsert.tsx";

const allowed = vi.hoisted(() => vi.fn(() => true));
vi.mock("../../platform/compiled.ts", () => ({ canCompile: allowed }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let editor: EditorStore;
let session: Session;

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const byLabel = <T extends Element = HTMLElement>(label: string) =>
  q<T>(`:is(button, input, select, textarea, a)[aria-label="${label}"]`) ??
  q<T>(`[aria-label="${label}"]`);
const items = () => [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const names = () => items().map((e) => e.getAttribute("aria-label"));
const click = (el: Element | null, init: MouseEventInit = {}) =>
  act(() => {
    el?.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }));
  });
const key = (el: Element | null | undefined, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el?.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
  });
const select = (label: string, value: string) =>
  act(() => {
    const el = byLabel<HTMLSelectElement>(label);
    if (!el) throw new Error(`No ${label}`);
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
/** Sections that are not in use start shut. */
const unfold = (label: string) => {
  const title = q(`section[aria-label="${label}"] .ci-title button`);
  if (title?.getAttribute("aria-expanded") === "false") click(title);
};
const type = (label: string, value: string) =>
  act(() => {
    const el = byLabel<HTMLTextAreaElement>(label);
    if (!el) throw new Error(`No ${label}`);
    el.focus();
    el.value = value;
    el.blur();
  });
const view = () => session.view.getState();
const layer = () => {
  const l = session.comp().layers[view().layers.at(-1) ?? ""];
  if (l?.type !== "scene") throw new Error("no scene layer");
  return l;
};
const scene = () => {
  const s = editor.getState().doc.scenes?.[layer().props.sceneId];
  if (!s) throw new Error("no scene");
  return s;
};
const primary = () => scene().objects[view().objects.at(-1) ?? ""] as SceneObject;
const insert = (content: Content) => act(() => void insert3d(session, content));

beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const made = sample(["Card"]);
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
          <InsertMenu />
          <CompInspector />
        </SessionContext.Provider>
      </EditorStoreContext.Provider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const model: ModelAsset = {
  id: "a_model000001",
  name: "Chair",
  kind: "model",
  origin: "upload",
  storage: { key: "local/x", sha256: "a".repeat(64), bytes: 10, mime: "model/gltf-binary" },
  stats: { triangles: 12, parts: ["Seat.wood"], size: [1, 2, 1] },
};

describe("adding 3D", () => {
  it("makes a layer in one step, then adds into its scene", () => {
    insert({ type: "text" });
    expect(Object.keys(session.comp().layers)).toHaveLength(2);
    expect(primary().type).toBe("text");
    insert({ type: "shape", shape: "sphere" });
    expect(Object.keys(session.comp().layers)).toHaveLength(2);
    expect(primary()).toMatchObject({ type: "shape", shape: "sphere" });
    act(() => editor.getState().undo());
    act(() => editor.getState().undo());
    expect(Object.keys(session.comp().layers)).toHaveLength(1);
    expect(editor.getState().doc.scenes).toBeUndefined();
  });

  it("offers the 3D entries in the Add menu", async () => {
    await act(async () => {
      byLabel("Add layer")?.click();
    });
    const entries = [...document.querySelectorAll('[role="menuitem"]')];
    const text = entries.map((e) => e.textContent);
    expect(text).toEqual(expect.arrayContaining(["3D text", "3D shape", "3D logo…", "3D model…"]));
    await act(async () => {
      (entries.find((e) => e.textContent === "3D text") as HTMLElement).click();
    });
    expect(primary().type).toBe("text");
  });
});

describe("panel", () => {
  it("shows every kind of object", () => {
    insert({ type: "text" });
    const contents: Content[] = [
      ...SHAPES.map((shape) => ({ type: "shape", shape }) as const),
      ...LIGHTS.map((light) => ({ type: "light", light }) as const),
      { type: "plane" },
      { type: "model", asset: model },
      { type: "camera" },
      { type: "group" },
    ];
    for (const content of contents) {
      insert(content);
      expect(byLabel(`Animate ${primary().name} Position`)).not.toBeNull();
    }
    expect(items()).toHaveLength(3 + contents.length);
    expect(view().notice).toBeNull();
  }, 60_000);

  it("writes the text, its bevel, animators and copies", () => {
    insert({ type: "text" });
    type("Text text", "Hello");
    expect(primary()).toMatchObject({ text: "Hello" });
    click(switchNamed("Bevel"));
    expect(primary()).not.toHaveProperty("bevel");
    click(switchNamed("Bevel"));
    expect(primary()).toHaveProperty("bevel.segments", 6);
    unfold("Copies");
    select("Copies", "ring");
    expect(primary()).toMatchObject({ copies: { kind: "ring", count: 8 } });
    expect(byLabel("Text Copy count")).not.toBeNull();
  });

  it("changes light type, material look and material values", async () => {
    insert({ type: "text" });
    insert({ type: "light", light: "area" });
    select("Light type", "spot");
    expect(primary()).toMatchObject({ light: "spot" });
    expect(byLabel(`Animate ${primary().name} Cone`)).not.toBeNull();

    click(items()[0] ?? null);
    select("Front material", "+");
    const front = () => {
      const o = scene().objects[scene().objectOrder[0] as string];
      if (o?.type !== "text") throw new Error("no text");
      return o.materials.front;
    };
    click(byLabel("Edit Front material"));
    expect(view().material).toBe(front());
    await act(async () => {
      byLabel("Material look")?.click();
    });
    const gold = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (e) => e.textContent === "Gold",
    );
    await act(async () => gold?.click());
    expect(scene().materials[front()]?.color).toEqual(MATERIAL_LOOKS.gold.look.color);
  });

  it("changes the environment, background and floor", () => {
    insert({ type: "text" });
    select("Environment light", "rim");
    expect(scene().environment.source).toEqual({ kind: "studio", preset: "rim" });
    click(switchNamed("Floor"));
    expect(scene().ground).toBeUndefined();
    click(switchNamed("Background"));
    expect(scene().background).toBe("#000000");
    select("Scene camera", "");
    expect(layer().props.cameraId).toBeUndefined();
  });

  it("moves through the tree, selects several, renames and deletes by keyboard", () => {
    insert({ type: "text" });
    expect(names()).toEqual(["Text", "Camera", "Key light"]);
    click(items()[0] ?? null);
    key(items()[0], "ArrowDown");
    expect(primary().name).toBe("Camera");
    expect(document.activeElement).toBe(items()[1]);
    key(items()[1], "ArrowDown", { shiftKey: true });
    expect(view().objects.map((id) => scene().objects[id]?.name)).toEqual(["Camera", "Key light"]);
    key(items()[2], "Home");
    expect(primary().name).toBe("Text");
    key(items()[0], "End");
    expect(primary().name).toBe("Key light");
    click(items()[0] ?? null, { ctrlKey: true });
    expect(view().objects).toHaveLength(2);

    click(items()[0] ?? null);
    key(items()[0], "Enter");
    type("Name of Text", "Title");
    expect(names()[0]).toBe("Title");

    key(items()[0], "Delete");
    expect(names()).toEqual(["Camera", "Key light"]);
    // The layer itself stays.
    expect(layer()).toBeDefined();
  });

  it("groups and folds", () => {
    insert({ type: "text" });
    click(byLabel("Group objects"));
    expect(names()).toEqual(["Group", "Text", "Camera", "Key light"]);
    key(items()[0], "ArrowLeft");
    expect(names()).toEqual(["Group", "Camera", "Key light"]);
    key(items()[0], "ArrowRight");
    expect(items()[1]?.getAttribute("aria-level")).toBe("2");
  });

  it("hides and locks, and a locked object cannot be edited", () => {
    insert({ type: "text" });
    click(byLabel("Show Text"));
    expect(primary().hidden).toBe(true);
    click(byLabel("Lock Text"));
    expect(primary().locked).toBe(true);
    expect(byLabel<HTMLTextAreaElement>("Text text")?.readOnly).toBe(true);
    expect(byLabel<HTMLSelectElement>("Font")?.disabled).toBe(true);
    expect(byLabel<HTMLInputElement>("Text Position X")?.readOnly).toBe(true);
  });

  it("survives objects and materials that are gone", () => {
    insert({ type: "text" });
    insert({ type: "shape", shape: "box" });
    const made = view().objects.at(-1) as string;
    act(() => view().set({ objects: ["o_gone000000"], material: "r_gone000000" }));
    expect(items()).toHaveLength(4);
    act(() => view().set({ objects: [made], material: null }));
    act(() => editor.getState().undo());
    expect(items()).toHaveLength(3);
    expect(byLabel(`Animate Box Position`)).toBeNull();
  });
});

/** A switch by its spoken name, which is text inside its label. */
function switchNamed(name: string): HTMLElement | null {
  const found = [...host.querySelectorAll<HTMLElement>("label.comp-switch")].find(
    (l) => l.textContent === name,
  );
  return found?.querySelector("input") ?? found ?? null;
}

describe("bodies", () => {
  it("adds, orders and removes modifiers, one step each", async () => {
    insert({ type: "shape", shape: "box" });
    const list = () => {
      const o = primary();
      return ("modifiers" in o && o.modifiers) || [];
    };
    const add = async (name: string) => {
      await act(async () => byLabel("Add modifier")?.click());
      const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent === name,
      );
      await act(async () => entry?.click());
    };
    await add("Bevel");
    await add("Twist");
    expect(list().map((m) => m.kind)).toEqual(["bevel", "twist"]);
    click(byLabel("Move Twist up"));
    expect(list().map((m) => m.kind)).toEqual(["twist", "bevel"]);
    click(byLabel("Twist on"));
    expect(list()[0]?.off).toBe(true);
    click(byLabel("Delete Bevel"));
    expect(list()).toHaveLength(1);
    act(() => editor.getState().undo());
    expect(list()).toHaveLength(2);
  });

  it.each([true, false])(
    "offers what needs WebAssembly only where it may run (%s)",
    async (may) => {
      allowed.mockReturnValue(may);
      insert({ type: "shape", shape: "box" });
      unfold("Physics");
      select("Body", "falls");
      const buttons = [...document.querySelectorAll("button")].map((b) => b.textContent);
      expect(buttons.includes("Simulate from playhead")).toBe(may);
      unfold("Modifiers");
      await act(async () => byLabel("Add modifier")?.click());
      const kinds = [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent);
      expect(kinds).toContain("Bevel");
      expect(kinds.includes("Boolean")).toBe(may);
      allowed.mockReturnValue(true);
    },
  );

  it("sets how several fall at once, and says where they differ", () => {
    insert({ type: "shape", shape: "box" });
    const box = primary().id;
    insert({ type: "shape", shape: "sphere" });
    const ball = primary().id;
    const physics = (id: string) => {
      const o = scene().objects[id];
      return o && "physics" in o ? o.physics : undefined;
    };
    unfold("Physics");
    select("Body", "falls");
    expect(physics(ball)?.kind).toBe("falls");
    expect(physics(box)).toBeUndefined();
    act(() => view().set({ objects: [box, ball] }));
    expect(byLabel<HTMLSelectElement>("Body")?.selectedOptions[0]?.textContent).toBe("Mixed");
    select("Body", "stands");
    expect([physics(box)?.kind, physics(ball)?.kind]).toEqual(["stands", "stands"]);
    act(() => editor.getState().undo());
    expect(physics(box)).toBeUndefined();
  });
});

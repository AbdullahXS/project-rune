import { commit, createId, type ImageAsset, loadDocument, type Operation } from "@rune/document";
import { describe, expect, it, vi } from "vitest";
import { createGraphic } from "../../features/projects/artboards.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { shapeAsset } from "../canvas/live-shape.ts";
import { editShapes } from "../canvas/shape-ops.ts";
import { serialize } from "../clipboard.ts";
import { defaultSettings } from "../export/settings.ts";
import { wrappedLines } from "../inspector/line-count.ts";
import { showOps } from "../picture/develop.ts";
import { addSizes, exceptionRows, resetSize } from "./size-commands.ts";

function start() {
  let doc = createGraphic("Campaign", { width: 1000, height: 1000 });
  const master = doc.pageOrder[0]!;
  const board = doc.nodes[doc.pages[master]!.rootId]!.children[0]!;
  const heading = createId("n");
  const made = commit(
    doc,
    [
      {
        type: "node.insert",
        params: {
          parentId: board,
          node: {
            id: heading,
            type: "heading",
            props: { text: "Sale", level: 1 },
            style: { base: { position: "absolute", left: 100, top: 100, fontSize: 80 } },
          },
        },
      },
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  doc = made.doc;
  const store = createEditorStore({ doc, save: vi.fn(async () => {}) });
  const change = (op: Operation) => store.getState().dispatch([op], { label: "Edit" });
  return { store, master, heading, change };
}

const SIZES = [
  { label: "Story", width: 1080, height: 1920 },
  { label: "Banner", width: 500, height: 500 },
];

describe("a set of sizes in the editor", () => {
  it("is made as one undo step, follows the master and is exported whole", () => {
    const { store, master, heading, change } = start();
    const made = addSizes(store, new Map(), master, SIZES);
    expect(made).toHaveLength(2);
    expect(store.getState().doc.pageOrder).toEqual([master, ...made]);

    change({ type: "node.updateProps", params: { nodeId: heading, props: { text: "Now" } } });
    const doc = store.getState().doc;
    for (const id of made) {
      const copy = doc.nodes[doc.pages[id]!.size!.links[heading]!]!;
      expect(copy.props).toMatchObject({ text: "Now" });
    }
    expect(defaultSettings(doc, master).pageIds).toEqual([master, ...made]);
    expect(loadDocument(JSON.parse(JSON.stringify(doc))).ok).toBe(true);

    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc.pageOrder).toEqual([master]);
  });

  it("lists exceptions in plain words and resets one", () => {
    const { store, master, heading, change } = start();
    const [banner] = addSizes(store, new Map(), master, [SIZES[1]!]);
    const copy = store.getState().doc.pages[banner!]!.size!.links[heading]!;
    change({ type: "node.updateProps", params: { nodeId: copy, props: { text: "Own" } } });
    const rows = exceptionRows(store.getState().doc, banner!);
    expect(rows.map((r) => [r.element, r.what])).toEqual([["Own", "Text"]]);
    resetSize(store, banner!, rows[0]!.reset);
    expect(store.getState().doc.nodes[copy]!.props).toMatchObject({ text: "Sale" });
    expect(exceptionRows(store.getState().doc, banner!)).toEqual([]);
  });

  it("says why a rule refused a change, and keeps the rule on copies", () => {
    const { store, heading, change } = start();
    change({
      type: "node.setRules",
      params: { nodeId: heading, rules: { size: { min: 60, max: 90 } } },
    });
    const before = store.getState().doc;
    change({
      type: "node.updateStyle",
      params: { nodeId: heading, target: "base", set: { fontSize: 200 } },
    });
    expect(store.getState().doc).toBe(before);
    expect(store.getState().refusal).toContain("60–90 px");
    expect(serialize(before, [heading]).items[0]!.spec.rules).toEqual({
      size: { min: 60, max: 90 },
    });
  });
});

describe("changing artwork that a size shows too", () => {
  /** The master with one more element, and one size of it. */
  function withArt(type: "vector" | "image", assets: object[], assetId: string) {
    const { store, master, heading } = start();
    const id = createId("n");
    const parentId = store.getState().doc.nodes[heading]!.parentId!;
    const run = (ops: unknown[]) => {
      const r = store.getState().dispatch(ops as Operation[], { label: "x" });
      if (!r.ok) throw new Error(r.error.message);
    };
    run([
      ...assets.map((asset) => ({ type: "asset.add", params: { asset } })),
      { type: "node.insert", params: { parentId, node: { id, type, props: { assetId } } } },
    ]);
    const [size] = addSizes(store, new Map(), master, [SIZES[1]!]);
    const copy = store.getState().doc.pages[size!]!.size!.links[id]!;
    const shown = (nodeId: string) =>
      (store.getState().doc.nodes[nodeId]!.props as { assetId: string }).assetId;
    return { store, id, copy, run, shown };
  }

  it("leaves no unused drawings behind", () => {
    const shape = shapeAsset({ kind: "rectangle", radius: 1 }, 100, 50, {
      fill: "#ff0000",
      stroke: "none",
      strokeWidth: 0,
    });
    const { store, id, copy, shown } = withArt("vector", [shape], shape.id);
    const round = (nodeId: string, radius: number) =>
      editShapes(store, [nodeId], () => ({ kind: "rectangle", radius }), "Corners");
    round(id, 5);
    round(id, 9);
    expect(Object.keys(store.getState().doc.assets)).toEqual([shape.id]);
    // Changed in the size itself it is a drawing of its own.
    round(copy, 20);
    expect(shown(copy)).not.toBe(shape.id);
    round(id, 3);
    expect(Object.keys(store.getState().doc.assets)).toHaveLength(2);
    expect(shown(id)).toBe(shape.id);
  });

  it("leaves no unused pictures behind", () => {
    const storage = {
      key: "local/x",
      mime: "image/png",
      bytes: 9,
      width: 4,
      height: 4,
      sha256: "a".repeat(64),
    } as const;
    const source: ImageAsset = {
      id: "a_source01",
      kind: "image",
      name: "Photo",
      origin: "upload",
      storage,
    };
    const { store, id, copy, run, shown } = withArt("image", [source], source.id);
    const develop = (made: typeof storage | null) => {
      const { doc } = store.getState();
      run(showOps(doc, doc.nodes[id] as never, source, {}, made));
    };
    develop(storage);
    develop({ ...storage, key: "local/y" } as never);
    expect(Object.keys(store.getState().doc.assets)).toHaveLength(2);
    expect(shown(copy)).toBe(shown(id));
    develop(null);
    expect(Object.keys(store.getState().doc.assets)).toEqual([source.id]);
    expect(shown(copy)).toBe(source.id);
  });
});

describe("lines a text takes", () => {
  it("wraps whole words and keeps the text's own breaks", () => {
    const widthOf = (s: string) => s.length * 10;
    expect(wrappedLines("one two three", 70, widthOf)).toBe(2);
    expect(wrappedLines("one\ntwo", 700, widthOf)).toBe(2);
    expect(wrappedLines("unbreakableword", 40, widthOf)).toBe(1);
  });
});

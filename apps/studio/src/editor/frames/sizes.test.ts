import { commit, createId, loadDocument, type Operation } from "@rune/document";
import { describe, expect, it, vi } from "vitest";
import { createGraphic } from "../../features/projects/artboards.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { serialize } from "../clipboard.ts";
import { defaultSettings } from "../export/settings.ts";
import { wrappedLines } from "../inspector/line-count.ts";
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

describe("lines a text takes", () => {
  it("wraps whole words and keeps the text's own breaks", () => {
    const widthOf = (s: string) => s.length * 10;
    expect(wrappedLines("one two three", 70, widthOf)).toBe(2);
    expect(wrappedLines("one\ntwo", 700, widthOf)).toBe(2);
    expect(wrappedLines("unbreakableword", 40, widthOf)).toBe(1);
  });
});

/** What cannot go into a form, a table or a list of contents goes directly after it. */
import {
  createDocument,
  createId,
  createTable,
  DEFAULT_FORM,
  loadDocument,
  type NodeSpec,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { BLOCKS } from "@rune/patterns/blocks";
import { describe, expect, it } from "vitest";
import { createEditorStore, type EditorStore } from "../store/editor-store.ts";
import { paste, serialize } from "./clipboard.ts";
import { canUngroup, duplicateNodes, group, moveNode, run, ungroup } from "./commands.ts";
import { insertInstance } from "./components/insert-instance.ts";
import { insertNode } from "./insert.ts";
import { insertBlock } from "./insert-pattern.ts";
import { computeMove } from "./structure.ts";

const [SECTION, BEFORE, FULL, AFTER, LINK, BADGE] = [
  "n_section001",
  "n_before0001",
  "n_full000001",
  "n_after00001",
  "n_link000001",
  "n_badge00001",
] as const;
const CARD = "c_card000001";

const CONTENT = {
  form: () => ({ form: DEFAULT_FORM }),
  table: (doc: RuneDocument) => ({ table: createTable([["A", "B"]], doc.dna) }),
  "list of contents": () => ({ contents: { levels: [{ style: { token: "text.h1" } }] } }),
};
type Content = keyof typeof CONTENT;
const ALL = Object.keys(CONTENT) as Content[];

/** A section with a text, the frame with content of its own, a text and an instance. */
function setup(content: Content, artboard = false): EditorStore {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const pageId = doc.pageOrder[0]!;
  const store = createEditorStore({ doc, save: async () => {}, autosaveMs: 1_000_000 });
  const text = (id: string): NodeSpec => ({ id, type: "text", props: { text: id } });
  const ok = run(
    store,
    [
      ...(artboard
        ? [{ type: "page.update", params: { pageId, artboard: { width: 800, height: 600 } } }]
        : []),
      {
        type: "node.insert",
        params: {
          parentId: doc.pages[pageId]!.rootId,
          node: {
            id: SECTION,
            type: "section",
            children: [
              text(BEFORE),
              { id: FULL, type: "frame", props: CONTENT[content](doc) },
              text(AFTER),
              { id: BADGE, type: "frame", children: [text(LINK)] },
            ],
          },
        },
      },
      {
        type: "component.create",
        params: { nodeId: BADGE, name: "Card", componentId: CARD, instanceId: "n_instance01" },
      },
    ],
    "Set up",
  );
  if (!ok) throw new Error("setup failed");
  return store;
}

const children = (store: EditorStore, id: string = SECTION) =>
  store.getState().doc.nodes[id]!.children;

/** The project opens again, and what is selected stands directly after the frame. */
function expectBeside(store: EditorStore) {
  const { doc, selected } = store.getState();
  const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
  expect(loaded.ok || loaded.issues).toBe(true);
  const list = children(store);
  const at = list.indexOf(FULL) + 1;
  expect(selected.length).toBeGreaterThan(0);
  expect(list.slice(at, at + selected.length)).toEqual(selected);
  expect(children(store, FULL)).toEqual([]);
}

describe.each(ALL)("with a %s selected", (content) => {
  it("pastes after it, everything in its order", () => {
    const store = setup(content);
    const clip = serialize(store.getState().doc, [BEFORE, AFTER]);
    store.getState().select(FULL);
    expect(paste(store, clip)).toBe(true);
    expect(store.getState().selected).toHaveLength(2);
    expectBeside(store);
  });

  it("inserts elements, parts and components after it", () => {
    const store = setup(content);
    store.getState().select(FULL);
    expect(insertNode(store, "text", { containerId: null, at: { x: 0, y: 0 } })).toBeTruthy();
    expectBeside(store);
    store.getState().select(FULL);
    expect(insertBlock(store, BLOCKS[0]!).ok).toBe(true);
    expectBeside(store);
    store.getState().select(FULL);
    expect(insertInstance(store, CARD)).toBe(true);
    expectBeside(store);
  });

  it("puts a layer dropped on it after it", () => {
    const store = setup(content);
    for (const id of [BEFORE, "n_instance01"]) {
      const move = computeMove(store.getState().doc, id, FULL, "on");
      expect(move).toMatchObject({ ok: true, noop: false });
      if (move.ok) expect(moveNode(store, move.params)).toBe(true);
      store.getState().select(id);
      expectBeside(store);
    }
    // It is there already.
    const { doc } = store.getState();
    expect(computeMove(doc, "n_instance01", FULL, "on")).toMatchObject({ ok: true, noop: true });
  });

  it("can still be duplicated and grouped, and is not ungrouped away", () => {
    const store = setup(content);
    store.getState().select(FULL);
    expect(canUngroup(store.getState().doc.nodes[FULL])).toBe(false);
    ungroup(store);
    expect(store.getState().doc.nodes[FULL]).toBeDefined();
    duplicateNodes(store, [FULL]);
    expectBeside(store);
    store.getState().select(FULL);
    group(store);
    const { doc, selection } = store.getState();
    expect(doc.nodes[selection!]!.children).toEqual([FULL]);
    expect(loadDocument(JSON.parse(JSON.stringify(doc))).ok).toBe(true);
  });
});

describe("other places", () => {
  it("still go into a frame that has room", () => {
    const store = setup("form");
    const id = createId("n");
    const node = { id, type: "frame" };
    run(store, [{ type: "node.insert", params: { parentId: SECTION, node } }], "Insert");
    const clip = serialize(store.getState().doc, [BEFORE]);
    store.getState().select(id);
    paste(store, clip);
    store.getState().select(id);
    insertNode(store, "text", { containerId: null, at: { x: 0, y: 0 } });
    store.getState().select(id);
    insertInstance(store, CARD);
    expect(children(store, id)).toHaveLength(3);
  });

  it("are on top of everything on an artboard", () => {
    const store = setup("form", true);
    store.getState().select(FULL);
    const id = insertNode(store, "text", { containerId: null, at: { x: 0, y: 0 } });
    expect(children(store).at(-1)).toBe(id);
    store.getState().select(FULL);
    expect(insertInstance(store, CARD)).toBe(true);
    expect(children(store).at(-1)).toBe(store.getState().selection);
  });

  it("are the last section without a selection, for a part", () => {
    const store = setup("form");
    const { doc, activePageId } = store.getState();
    const rootId = doc.pages[activePageId]!.rootId;
    const node = { type: "section" };
    run(store, [{ type: "node.insert", params: { parentId: rootId, node } }], "Insert");
    for (const selection of [null, rootId]) {
      store.getState().select(selection);
      expect(insertBlock(store, BLOCKS[0]!).ok).toBe(true);
    }
    expect(children(store, children(store, rootId).at(-1))).toHaveLength(2);
  });
});

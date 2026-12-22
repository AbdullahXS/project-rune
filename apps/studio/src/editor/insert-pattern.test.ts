import { createDocument, sequentialIds } from "@rune/document";
import { PATTERNS } from "@rune/patterns";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../store/editor-store.ts";
import { insertPattern, sectionInsertIndex } from "./insert-pattern.ts";

const setup = () => {
  const doc = createDocument({ name: "t", ids: sequentialIds(), now: "2026-01-01T00:00:00.000Z" });
  const store = createEditorStore({ doc, save: async () => {}, autosaveMs: 1_000_000 });
  const rootId = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
  return { store, rootId };
};

describe("insertPattern", () => {
  it("inserts every library pattern as one undo step and selects it", () => {
    const { store, rootId } = setup();
    for (const p of PATTERNS) {
      const r = insertPattern(store, p.id);
      expect(r.ok, p.id).toBe(true);
      const children = store.getState().doc.nodes[rootId]?.children ?? [];
      expect(store.getState().selection).toBe(children.at(-1));
    }
    expect(store.getState().doc.nodes[rootId]?.children).toHaveLength(PATTERNS.length);
    store.getState().undo();
    expect(store.getState().doc.nodes[rootId]?.children).toHaveLength(PATTERNS.length - 1);
  });

  it("inserts after the section containing the selection", () => {
    const { store, rootId } = setup();
    insertPattern(store, "hero-centered");
    insertPattern(store, "footer-columns");
    const [hero] = store.getState().doc.nodes[rootId]?.children ?? [];
    const heroChild = store.getState().doc.nodes[hero as string]?.children[0] as string;
    store.getState().select(heroChild);
    expect(sectionInsertIndex(store.getState().doc, rootId, heroChild)).toBe(1);
    insertPattern(store, "features-grid");
    const ids = store.getState().doc.nodes[rootId]?.children ?? [];
    expect(ids).toHaveLength(3);
    expect(store.getState().selection).toBe(ids[1]);
  });

  it("rejects unknown patterns without changing the document", () => {
    const { store } = setup();
    const before = store.getState().doc;
    expect(insertPattern(store, "nope").ok).toBe(false);
    expect(store.getState().doc).toBe(before);
  });
});

import { describe, expect, it } from "vitest";
import {
  commit,
  createDocument,
  createHistory,
  record,
  redo,
  sequentialIds,
  undo,
  validateDocument,
} from "../src/index.ts";

const NOW = "2026-01-01T00:00:00.000Z";

describe("smoke", () => {
  it("creates, edits, undoes and redoes a valid document", () => {
    const ids = sequentialIds();
    const doc = createDocument({ name: "Smoke", ids, now: NOW });
    expect(validateDocument(doc).ok).toBe(true);
    const page = doc.pages[doc.pageOrder[0] as string];
    if (!page) throw new Error("no page");

    const result = commit(
      doc,
      [
        {
          type: "node.insert",
          params: {
            parentId: page.rootId,
            node: {
              id: "n_hero000001",
              type: "section",
              style: { base: { paddingTop: { token: "space.huge" } } },
              children: [
                { type: "heading", props: { text: "Hello", level: 1 } },
                { type: "button", props: { label: "Start", href: "https://example.com" } },
              ],
            },
          },
        },
        {
          type: "node.updateStyle",
          params: { nodeId: "n_hero000001", target: "mobile", set: { paddingTop: 24 } },
        },
        {
          type: "token.upsert",
          params: { group: "color", key: "accent", value: { value: "#FF3366" } },
        },
      ],
      { actor: "user", ids },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateDocument(result.doc)).toEqual({ ok: true, doc: result.doc });

    let history = record(createHistory(), {
      label: "Add hero",
      actor: "user",
      patches: result.patches,
      inversePatches: result.inversePatches,
      at: 0,
    });
    const undone = undo(history, result.doc);
    expect(undone?.doc).toEqual(doc);
    history = undone?.history ?? history;
    expect(redo(history, undone?.doc ?? doc)?.doc).toEqual(result.doc);
  });

  it("rejects the whole transaction when one op fails", () => {
    const doc = createDocument({ name: "Smoke", ids: sequentialIds(), now: NOW });
    const rootId = (doc.pages[doc.pageOrder[0] as string] as { rootId: string }).rootId;
    const result = commit(
      doc,
      [
        { type: "node.insert", params: { parentId: rootId, node: { type: "section" } } },
        {
          type: "node.insert",
          params: {
            parentId: rootId,
            node: { type: "link", props: { href: "javascript:alert(1)" } },
          },
        },
      ],
      { actor: "ai", ids: sequentialIds("x") },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.opIndex).toBe(1);
  });
});

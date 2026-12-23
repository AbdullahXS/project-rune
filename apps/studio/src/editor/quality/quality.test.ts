import { commit, createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { applyDelta, documentDelta } from "./delta.ts";
import { componentOf, pageOf } from "./model.ts";
import { sameNodes, sectionsOf } from "./sections.ts";
import { slicer } from "./slices.ts";

function twoSections() {
  const ids = sequentialIds("q");
  const base = createDocument({ name: "Demo", ids });
  const pageId = base.pageOrder[0]!;
  const rootId = base.pages[pageId]!.rootId;
  const section = (id: string, text: string) => ({
    type: "node.insert" as const,
    params: {
      parentId: rootId,
      node: { id, type: "section", children: [{ id: `${id}t`, type: "text", props: { text } }] },
    },
  });
  const result = commit(
    base,
    [section("n_first00001", "one"), section("n_second0001", "two")] as never,
    {
      actor: "user",
      ids,
    },
  );
  if (!result.ok) throw new Error(result.error.message);
  return { doc: result.doc, pageId, rootId };
}

const retype = (doc: ReturnType<typeof twoSections>["doc"], nodeId: string, text: string) => {
  const result = commit(doc, [{ type: "node.updateProps", params: { nodeId, props: { text } } }], {
    actor: "user",
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
};

describe("finding things", () => {
  it("knows the page and component of a node", () => {
    const { doc, pageId, rootId } = twoSections();
    expect(pageOf(doc, rootId)).toBe(pageId);
    expect(componentOf(doc, rootId)).toBeNull();
  });
});

describe("incremental checking", () => {
  it("marks only the edited section as changed", () => {
    const { doc, pageId } = twoSections();
    const before = sectionsOf(doc, pageId);
    const after = sectionsOf(retype(doc, "n_first00001t", "changed"), pageId);
    expect(after.map((s, i) => sameNodes(s.nodes, before[i]!.nodes))).toEqual([false, true]);
  });

  it("sends the worker only what changed, and the copy stays equal", () => {
    const { doc } = twoSections();
    const next = retype(doc, "n_first00001t", "changed");
    const delta = documentDelta(doc, next);
    expect(Object.keys(delta.nodes)).toEqual(["n_first00001t"]);
    const copy = applyDelta(doc, structuredClone(delta));
    expect(copy).toEqual(next);
    expect(copy.nodes.n_second0001).toBe(doc.nodes.n_second0001);
  });

  it("stops a pass that is no longer wanted", async () => {
    const abort = new AbortController();
    const step = slicer(abort.signal, 0);
    await step();
    abort.abort();
    await expect(step()).rejects.toThrow();
  });
});

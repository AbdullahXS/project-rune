import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import type { LayoutFinding } from "../layout-check/measure.ts";
import {
  longer,
  longWords,
  matchColumns,
  newProblems,
  rowTexts,
  textSlots,
  withTexts,
} from "./variants.ts";

function project() {
  const ids = sequentialIds();
  const doc = createDocument({ name: "P", ids });
  const page = doc.pages[doc.pageOrder[0]!]!;
  const insert = (parentId: string, node: object) => ({
    type: "node.insert",
    params: { parentId, node: { style: { base: {} }, ...node } },
  });
  const made = commit(
    doc,
    [
      insert(page.rootId, { id: "n_s00000", type: "section" }),
      insert("n_s00000", {
        id: "n_t00000",
        type: "heading",
        name: "Name",
        props: { text: "Ada", level: 1 },
      }),
      insert("n_s00000", { id: "n_u00000", type: "text", props: { text: "{Role}" } }),
      insert("n_s00000", { id: "n_b00000", type: "button", props: { label: "Join" } }),
      insert("n_s00000", { id: "n_h00000", type: "text", props: { text: "secret" }, hidden: true }),
    ] as unknown as Operation[],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, pageId: page.id };
}

describe("other words for the same design", () => {
  it("makes text about 30% longer out of its own words", () => {
    const out = longer("Summer sale now on");
    expect(out.length).toBeGreaterThanOrEqual(Math.ceil(18 * 1.3));
    expect(out.startsWith("Summer sale now on ")).toBe(true);
    for (const word of out.split(" ")) expect("Summer sale now on".split(" ")).toContain(word);
    expect(longer("  ")).toBe("  ");
  });

  it("joins words into longer ones", () => {
    expect(longWords("Summer Opening sale")).toBe("Summeropening sale");
    expect(longWords("Sale\nNow")).toBe("Salesale\nNownow");
  });

  it("lists what is shown, and fills rows by name or {column} without touching the project", () => {
    const { doc, pageId } = project();
    const slots = textSlots(doc, pageId);
    expect(slots.map((s) => s.nodeId)).toEqual(["n_t00000", "n_u00000", "n_b00000"]);
    const columns = matchColumns(doc, slots, ["role", "Name"]);
    expect(columns).toEqual({ n_t00000: 1, n_u00000: 0 });
    const texts = rowTexts(slots, columns, ["Engineer", ""]);
    expect(texts).toEqual({ n_u00000: "Engineer" });
    const copy = withTexts(doc, slots, texts);
    expect(copy.nodes.n_u00000!.props).toMatchObject({ text: "Engineer" });
    expect(doc.nodes.n_u00000!.props).toMatchObject({ text: "{Role}" });
  });

  it("keeps within what an element can hold", () => {
    const { doc, pageId } = project();
    const copy = withTexts(doc, textSlots(doc, pageId), { n_b00000: "x".repeat(400) });
    expect((copy.nodes.n_b00000!.props as { label: string }).label).toHaveLength(200);
  });

  it("reports only problems that the new words bring", () => {
    const { doc, pageId } = project();
    const old: LayoutFinding = { kind: "unsafe", nodeIds: ["n_t00000"], pageId };
    const fresh: LayoutFinding = { kind: "overlap", nodeIds: ["n_t00000", "n_u00000"], pageId };
    expect(newProblems([old], [old, fresh], doc, doc, pageId)).toEqual([fresh]);
  });
});

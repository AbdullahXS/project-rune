import {
  commit,
  createComposition,
  createDocument,
  createLayer,
  createTable,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { expect, it } from "vitest";
import { op } from "../interface/ops.ts";
import { findText, replaceOps, type Search } from "./find-text.ts";

const ids = sequentialIds();
const apply = (doc: RuneDocument, ops: Operation[]): RuneDocument => {
  const r = commit(doc, ops, { actor: "user", ids: sequentialIds("op") });
  if (!r.ok) throw new Error(`${r.error.opType}: ${r.error.message}`);
  return r.doc;
};

/** An old telephone number wherever a project can hold one. */
function project(): RuneDocument {
  const base = createDocument({ name: "Shop", ids });
  const root = base.pages[base.pageOrder[0] as string]?.rootId as string;
  const comp = createComposition({ name: "Spot", duration: 5, fps: 25, ids });
  const title = createLayer(comp, "text", { name: "Title", ids, start: 0, end: 5 });
  const table = createTable([["What"], ["Call 555-01"]], base.dna);
  return apply(base, [
    op("page.add", { name: "Two", slug: "two", rootId: "n_tworoot01" }),
    op("node.insert", {
      parentId: root,
      node: {
        type: "section",
        children: [
          {
            type: "text",
            id: "n_words00001",
            props: {
              text: "Call 555-01 or 555-01.",
              runs: [{ start: 5, end: 11, weight: 700 }],
            },
          },
          {
            type: "frame",
            id: "n_card000001",
            children: [{ type: "text", id: "n_inside0001", props: { text: "In a card: 555-01" } }],
          },
          { type: "frame", id: "n_table00001", props: { table } },
        ],
      },
    }),
    op("node.insert", {
      parentId: "n_tworoot01",
      node: {
        type: "section",
        children: [{ type: "button", id: "n_button0001", props: { label: "555-01" } }],
      },
    }),
    op("component.create", {
      nodeId: "n_card000001",
      name: "Card",
      componentId: "c_card0001",
      instanceId: "n_inst000001",
    }),
    op("node.updateProps", {
      nodeId: "n_inst000001",
      props: { overrides: { n_inside0001: { text: "Here: 555-01" } } },
    }),
    op("composition.add", { composition: comp }),
    op("layer.add", { compositionId: comp.id, layers: [title] }),
    op("layer.set", {
      compositionId: comp.id,
      layerId: title.id,
      path: "props.text",
      value: "555-01",
    }),
    op("language.set", { lang: "de" }),
    op("language.translate", {
      lang: "de",
      texts: { n_words00001: { words: { text: "Ruf 555-01 an" } } },
    }),
  ]);
}
const replaced = (doc: RuneDocument, search: Search, words: string) =>
  apply(doc, replaceOps(doc, findText(doc, search), words));

it("finds a text in pages, components, instances, tables, films and translations", () => {
  const doc = project();
  const hits = findText(doc, { words: "555-01" });
  expect(hits.map((h) => h.at.length)).toEqual([2, 1, 1, 1, 1, 1, 1]);
  const next = replaced(doc, { words: "555-01" }, "555-0199");
  expect(findText(next, { words: "555-01", wholeWords: true })).toEqual([]);
  expect(findText(next, { words: "555-0199" })).toHaveLength(7);
});

it("keeps the look of the words around, and gives it to the new ones", () => {
  const next = replaced(project(), { words: "555-01" }, "12");
  expect(next.nodes.n_words00001?.props).toEqual({
    text: "Call 12 or 12.",
    runs: [{ start: 5, end: 7, weight: 700 }],
  });
});

it("takes the words as they are, by case and as whole words on request", () => {
  const doc = project();
  const count = (search: Search) => findText(doc, search).length;
  expect(count({ words: "" })).toBe(0);
  expect(count({ words: "." })).toBe(1);
  expect(count({ words: "call" })).toBe(2);
  expect(count({ words: "call", matchCase: true })).toBe(0);
  expect(count({ words: "car" })).toBe(1);
  expect(count({ words: "car", wholeWords: true })).toBe(0);
  for (const sign of ["(", "\\", "-", "&&", "[", "$1"])
    expect(count({ words: sign })).toBeDefined();
  // "$1" is no reference to anything.
  expect(replaced(doc, { words: "Call" }, "$1").nodes.n_words00001?.props).toMatchObject({
    text: "$1 555-01 or 555-01.",
  });
});

it("changes only the chosen places", () => {
  const doc = project();
  const hits = findText(doc, { words: "555-01" }).filter((h) => h.place.nodeId === "n_button0001");
  const next = apply(doc, replaceOps(doc, hits, "1"));
  expect(findText(next, { words: "555-01" })).toHaveLength(6);
});

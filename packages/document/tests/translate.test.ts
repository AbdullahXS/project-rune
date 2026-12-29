import { describe, expect, it } from "vitest";
import {
  createTable,
  inLanguage,
  markText,
  type Operation,
  ownLanguageName,
  type RuneDocument,
  readMarks,
  sayings,
  sayOps,
  speakIn,
} from "../src/index.ts";
import { fixture, insert, mustCommit } from "./helpers.ts";
import { op } from "./helpers-beta.ts";

/** One of everything that says something. */
function speaking(): RuneDocument {
  const { doc, rootId } = fixture();
  const pageId = doc.pageOrder[0] as string;
  return mustCommit(doc, [
    insert(rootId, {
      type: "section",
      id: "n_section001",
      children: [
        {
          type: "heading",
          id: "n_heading001",
          props: { text: "Good bread", level: 1, runs: [{ start: 5, end: 10, weight: 700 }] },
        },
        { type: "button", id: "n_button0001", props: { label: "Order", href: "/order" } },
        { type: "text", id: "n_number0001", props: { text: "1200 {{page}}" } },
        {
          type: "frame",
          id: "n_table00001",
          props: {
            table: createTable(
              [
                ["Bread", "Price"],
                ["Rye", "4"],
              ],
              doc.dna,
            ),
          },
        },
        {
          type: "frame",
          id: "n_card000001",
          children: [{ type: "text", id: "n_inside0001", props: { text: "Fresh" } }],
        },
      ],
    }),
    op("component.create", {
      nodeId: "n_card000001",
      name: "Card",
      componentId: "c_card0001",
      instanceId: "n_inst000001",
    }),
    op("page.update", { pageId, seo: { title: "Bakery" } }),
    op("language.set", { lang: "de" }),
  ]);
}
const say = (doc: RuneDocument, words: Record<string, string>) =>
  mustCommit(
    doc,
    sayOps(doc, "de", new Map(Object.entries(words).map(([key, text]) => [key, { text }]))),
  );
const inGerman = (doc: RuneDocument, ops: Operation[]) => mustCommit(doc, speakIn(doc, "de", ops));
const props = (doc: RuneDocument, id: string) => doc.nodes[id]?.props as Record<string, unknown>;
const cells = (doc: RuneDocument) =>
  (props(doc, "n_table00001") as { table: ReturnType<typeof createTable> }).table.rows.map((r) =>
    r.cells.map((c) => c.text),
  );

describe("what is there to translate", () => {
  it("lists every text with words in it, in reading order", () => {
    const doc = speaking();
    const pageId = doc.pageOrder[0] as string;
    expect(sayings(doc, "de").map((s) => [s.key, s.state])).toEqual([
      [`${pageId}/title`, "missing"],
      ["n_heading001/words", "missing"],
      ["n_button0001/words", "missing"],
      ["n_table00001/0.0", "missing"],
      ["n_table00001/0.1", "missing"],
      ["n_table00001/1.0", "missing"],
      ["n_inside0001/words", "missing"],
    ]);
  });

  it("knows what was translated from other words", () => {
    const doc = say(speaking(), { "n_heading001/words": "Gutes Brot" });
    const state = (d: RuneDocument) =>
      sayings(d, "de").find((s) => s.key === "n_heading001/words")?.state;
    expect(state(doc)).toBe("done");
    const next = mustCommit(doc, [
      op("node.updateProps", { nodeId: "n_heading001", props: { text: "Better bread" } }),
    ]);
    expect(state(next)).toBe("old");
    expect(
      state(mustCommit(next, sayOps(next, "de", new Map([["n_heading001/words", null]])))),
    ).toBe("missing");
  });
});

describe("a design in another language", () => {
  it("says what is translated and leaves the rest", () => {
    const doc = say(speaking(), {
      "n_heading001/words": "Gutes Brot",
      "n_button0001/words": "Bestellen",
      "n_table00001/1.0": "Roggen",
      "n_inside0001/words": "Frisch",
      [`${speaking().pageOrder[0]}/title`]: "Bäckerei",
    });
    const de = inLanguage(doc, "de");
    expect(de.meta.lang).toBe("de");
    expect(props(de, "n_heading001")).toEqual({ text: "Gutes Brot", level: 1 });
    expect(props(de, "n_button0001")).toEqual({ label: "Bestellen", href: "/order" });
    expect(cells(de)).toEqual([
      ["Bread", "Price"],
      ["Roggen", "4"],
    ]);
    expect(props(de, "n_inside0001").text).toBe("Frisch");
    expect(de.pages[de.pageOrder[0] as string]?.seo?.title).toBe("Bäckerei");
    // The design itself, and elements that say the same, stay the same objects.
    expect(inLanguage(doc, "fr")).toBe(doc);
    expect(inLanguage(doc, "de")).toBe(de);
    expect(de.nodes.n_number0001).toBe(doc.nodes.n_number0001);
  });

  it("keeps an element while something else changes", () => {
    const doc = say(speaking(), { "n_button0001/words": "Bestellen" });
    const next = mustCommit(doc, [
      op("node.updateProps", { nodeId: "n_heading001", props: { text: "Rolls" } }),
    ]);
    expect(inLanguage(next, "de").nodes.n_button0001).toBe(
      inLanguage(doc, "de").nodes.n_button0001,
    );
  });
});

describe("changes made in another language", () => {
  it("puts words there and everything else into the design", () => {
    const doc = speaking();
    const next = inGerman(doc, [
      op("node.updateProps", {
        nodeId: "n_heading001",
        props: { text: "Brot", runs: [{ start: 0, end: 4, italic: true }], level: 2 },
      }),
      op("node.updateProps", { nodeId: "n_button0001", props: { label: "Kaufen", href: "/kauf" } }),
      op("node.updateStyle", { nodeId: "n_button0001", target: "base", set: { width: 90 } }),
    ]);
    expect(props(next, "n_heading001")).toEqual({
      ...props(doc, "n_heading001"),
      level: 2,
    });
    expect(props(next, "n_button0001")).toEqual({ label: "Order", href: "/order" });
    expect(next.nodes.n_button0001?.style.base.width).toBe(90);
    const de = inLanguage(next, "de");
    expect(props(de, "n_heading001")).toEqual({
      text: "Brot",
      runs: [{ start: 0, end: 4, italic: true }],
      level: 2,
    });
    expect(props(de, "n_button0001")).toEqual({ label: "Kaufen", href: "/kauf" });
  });

  it("changes one part of an instance there, whichever words the panel had read", () => {
    const doc = inGerman(speaking(), [
      op("node.updateProps", {
        nodeId: "n_inst000001",
        props: { overrides: { n_inside0001: { text: "Warm" } } },
      }),
    ]);
    expect(props(doc, "n_inst000001").overrides).toBeUndefined();
    expect(props(inLanguage(doc, "de"), "n_inst000001").overrides).toEqual({
      n_inside0001: { text: "Warm" },
    });
    expect(sayings(doc, "de").find((s) => s.nodeId === "n_inst000001")).toMatchObject({
      text: "Fresh",
      said: { text: "Warm" },
      state: "done",
    });
    // The panel hides the element and hands over the German words it shows as well.
    const hidden = inGerman(doc, [
      op("node.updateProps", {
        nodeId: "n_inst000001",
        props: { overrides: { n_inside0001: { text: "Warm", hidden: true } } },
      }),
    ]);
    expect(props(hidden, "n_inst000001").overrides).toEqual({ n_inside0001: { hidden: true } });
  });

  it("takes the words of a table and leaves its looks in the design", () => {
    const doc = speaking();
    const { table } = structuredClone(props(doc, "n_table00001")) as {
      table: ReturnType<typeof createTable>;
    };
    (table.rows[0] as (typeof table.rows)[0]).cells[0] = { text: "Brot" };
    const next = inGerman(doc, [
      op("table.set", { nodeId: "n_table00001", table: { ...table, lines: "outer" } }),
    ]);
    expect(cells(next)).toEqual(cells(doc));
    expect(props(next, "n_table00001")).toMatchObject({ table: { lines: "outer" } });
    expect(cells(inLanguage(next, "de"))[0]).toEqual(["Brot", "Price"]);
  });
});

it("moves the words of cells with their row", () => {
  const doc = say(speaking(), { "n_table00001/1.0": "Roggen", "n_table00001/0.0": "Brot" });
  const { table } = structuredClone(props(doc, "n_table00001")) as {
    table: ReturnType<typeof createTable>;
  };
  const row = structuredClone(table.rows[1]) as (typeof table.rows)[0];
  for (const cell of row.cells) cell.text = "";
  table.rows.splice(1, 0, row);
  const more = mustCommit(doc, [op("table.set", { nodeId: "n_table00001", table })]);
  expect(cells(inLanguage(more, "de"))).toEqual([
    ["Brot", "Price"],
    ["", ""],
    ["Roggen", "4"],
  ]);
  table.rows.splice(0, 2);
  const less = mustCommit(more, [op("table.set", { nodeId: "n_table00001", table })]);
  expect(cells(inLanguage(less, "de"))).toEqual([["Roggen", "4"]]);
});

it("writes formatting as marks and reads it back, also in another order", () => {
  const runs = [
    { start: 0, end: 4, weight: 700 },
    { start: 5, end: 8, href: "/now" },
  ];
  expect(markText("Call now!", runs)).toBe("<1>Call</1> <2>now</2>!");
  expect(readMarks("<2>Jetzt</2> <1>rufen</1> <9>x</9>", runs)).toEqual({
    text: "Jetzt rufen <9>x</9>",
    runs: [
      { start: 0, end: 5, href: "/now" },
      { start: 6, end: 11, weight: 700 },
    ],
  });
});

it("runs a page the way of its language", () => {
  const { doc, rootId } = fixture();
  const next = mustCommit(doc, [
    insert(rootId, { type: "section", children: [] }),
    op("language.set", { lang: "ar" }),
    op("language.set", { lang: "fr" }),
  ]);
  const way = (d: RuneDocument, lang: string) =>
    inLanguage(d, lang).nodes[rootId]?.style.base.direction;
  expect([way(next, "ar"), way(next, "fr"), way(next, "en")]).toEqual([
    "rtl",
    undefined,
    undefined,
  ]);
  // An Arabic design in French, and the same element as long as it does not change.
  const arabic = mustCommit(next, [
    op("node.updateStyle", { nodeId: rootId, target: "base", set: { direction: "rtl" } }),
  ]);
  expect([way(arabic, "ar"), way(arabic, "fr")]).toEqual(["rtl", "ltr"]);
  const renamed = mustCommit(next, [op("meta.update", { name: "Other" })]);
  expect(inLanguage(renamed, "ar").nodes[rootId]).toBe(inLanguage(next, "ar").nodes[rootId]);
});

it("does not ask to translate the name of a language on the link to it", () => {
  const { doc, rootId } = fixture();
  const link = (text: string, href: string) => ({ type: "link", props: { text, href } });
  const next = mustCommit(doc, [
    op("language.set", { lang: "de" }),
    op("language.set", { lang: "ar" }),
    insert(rootId, {
      type: "section",
      children: [
        link(ownLanguageName("de"), "/de/"),
        link("Read in German", "/de/"),
        link("Deutsch", "/about"),
      ],
    }),
  ]);
  expect(ownLanguageName("de")).toBe("Deutsch");
  expect(sayings(next, "ar").map((s) => s.text)).toEqual(["Read in German", "Deutsch"]);
});

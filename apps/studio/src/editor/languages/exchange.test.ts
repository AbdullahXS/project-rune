import { commit, createDocument, type Operation, sayOps, sequentialIds } from "@rune/document";
import { expect, it } from "vitest";
import { fromCsv, fromXliff, toCsv, toXliff } from "./exchange.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
function apply(doc: ReturnType<typeof createDocument>, ops: Operation[]) {
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}
function bakery() {
  const doc = createDocument({ name: 'Bread & "Co"', ids: sequentialIds() });
  return apply(doc, [
    op("node.insert", {
      parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
      node: {
        type: "section",
        children: [
          {
            type: "heading",
            id: "n_title0001",
            props: {
              text: "Good bread, fresh",
              level: 1,
              runs: [{ start: 5, end: 10, weight: 700 }],
            },
          },
          { type: "text", id: "n_sum000001", props: { text: "=SUM(A1) & <b>" } },
          { type: "text", id: "n_lines0001", props: { text: 'Two\nlines, "quoted"' } },
        ],
      },
    }),
    op("language.set", { lang: "de" }),
  ]);
}

for (const [name, write, read] of [
  ["CSV", toCsv, fromCsv],
  ["XLIFF", toXliff, fromXliff],
] as const) {
  it(`${name} goes to a translator and comes back`, () => {
    const doc = bakery();
    const said = new Map([
      [
        "n_title0001/words",
        { text: "Frisches gutes Brot", runs: [{ start: 15, end: 19, weight: 700 }] },
      ],
      ["n_sum000001/words", { text: "=SUMME(A1) & <b>" }],
      ["n_lines0001/words", { text: 'Zwei\nZeilen, „so“ "und" so' }],
    ]);
    const done = apply(doc, sayOps(doc, "de", said as never));
    const back = read(doc, "de", write(done, "de"));
    if (typeof back === "string") throw new Error(back);
    expect(back).toMatchObject({ unknown: 0, old: 0 });
    expect(apply(doc, sayOps(doc, "de", back.texts))).toEqual({
      ...done,
      meta: expect.anything(),
    });
    // Nothing translated yet: nothing to read, and nothing is emptied.
    const empty = read(done, "de", write(doc, "de"));
    expect(typeof empty !== "string" && empty.texts.size).toBe(0);
  });

  it(`${name} leaves out what the design does not say any more`, () => {
    const doc = bakery();
    const file = write(
      apply(
        doc,
        sayOps(
          doc,
          "de",
          new Map([
            ["n_title0001/words", { text: "Gutes Brot" }],
            ["n_lines0001/words", { text: "Zwei Zeilen" }],
          ]),
        ),
      ),
      "de",
    );
    const next = apply(doc, [
      op("node.updateProps", { nodeId: "n_title0001", props: { text: "Best bread" } }),
      op("node.delete", { nodeId: "n_lines0001" }),
    ]);
    expect(read(next, "de", file)).toEqual({ texts: new Map(), unknown: 1, old: 1 });
  });
}

it("a spreadsheet does not run a text as a formula", () => {
  expect(toCsv(bakery(), "de")).toContain(`"'=SUM(A1) & <b>"`);
});

it("says what is wrong with a file", () => {
  const doc = bakery();
  expect(fromCsv(doc, "de", "a,b\n1,2")).toMatch(/columns/);
  expect(fromXliff(doc, "de", "<html></html>")).toBe("This is not an XLIFF file.");
  expect(fromXliff(doc, "de", "<xliff")).toBe("This is not an XLIFF file.");
  expect(fromXliff(doc, "de", '<!DOCTYPE x [<!ENTITY a "b">]><xliff/>')).toMatch(/cannot be read/);
  expect(
    fromXliff(
      doc,
      "de",
      toXliff(doc, "de").replace('target-language="de"', 'target-language="fr"'),
    ),
  ).toBe("This file is for “fr”, not for “de”.");
});

it("reads XLIFF 2, whose texts may be cut into segments", () => {
  const xml = `<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" trgLang="de"><file id="f">
    <unit id="n_title0001/words"><segment><source>Good <pc id="1">bread</pc>, </source><target>Gutes <pc id="1">Brot</pc>, </target></segment><segment><source>fresh</source><target>frisch</target></segment></unit></file></xliff>`;
  const back = fromXliff(bakery(), "de", xml);
  expect(typeof back !== "string" && back.texts.get("n_title0001/words")).toEqual({
    text: "Gutes Brot, frisch",
    runs: [{ start: 6, end: 10, weight: 700 }],
  });
});

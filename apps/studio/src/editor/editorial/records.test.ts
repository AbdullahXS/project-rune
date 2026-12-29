// @vitest-environment jsdom
import { commit, createId, type NodeSpec, type RuneDocument } from "@rune/document";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createGraphic } from "../../features/projects/artboards.ts";
import { checkCells, rowsText, tooLong, type WordBox } from "./records.ts";
import { decodeText, readTableFile } from "./table-file.ts";

function badge(nodes: NodeSpec[], rows: string[][], columns = ["Name", "Photo"]): RuneDocument {
  const doc = createGraphic("Badge", { width: 300, height: 200 });
  const root = doc.nodes[doc.pages[doc.pageOrder[0]!]!.rootId]!;
  const made = commit(
    doc,
    [
      {
        type: "asset.add",
        params: {
          asset: {
            id: "a_ada00001",
            kind: "image",
            name: "Ada.JPG",
            origin: "upload",
            storage: {
              key: `local/${"a".repeat(64)}`,
              sha256: "a".repeat(64),
              mime: "image/jpeg",
              bytes: 10,
              width: 10,
              height: 10,
            },
          },
        },
      },
      ...nodes.map((node) => ({
        type: "node.insert",
        params: { parentId: root.children[0]!, node },
      })),
      { type: "data.set", params: { data: { name: "guests.csv", columns, rows } } },
    ],
    { actor: "user", ids: createId },
  );
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}
const text = (value: string, more: object = {}): NodeSpec => ({
  type: "text",
  props: { text: value },
  style: { base: {} },
  ...more,
});

describe("the cells of many records", () => {
  const doc = badge(
    [
      text("{{ name }}, {{Company}} {{page}} {{note: see {x} }}"),
      { type: "image", props: { field: "Photo" }, style: { base: {} } } as NodeSpec,
    ],
    [
      ["Ada", "pictures/ada.jpg"],
      [" ", "ada"],
      ["Lin", "lin.png"],
      ["Bo", ""],
    ],
  );
  const found = (records: number[]) =>
    checkCells(doc, records).map((p) => [p.kind, p.field, p.records]);

  it("are checked for empty ones, lost pictures and columns that do not exist", () => {
    expect(found([0, 1, 2, 3])).toEqual([
      ["unknown", "Company", [0, 1, 2, 3]],
      ["empty", "Name", [1]],
      ["empty", "Photo", [3]],
      ["picture", "Photo", [2]],
    ]);
    expect(found([0]).filter(([kind]) => kind !== "unknown")).toEqual([]);
  });

  it("do not count where nothing shows them", () => {
    expect(checkCells(badge([text("Fixed")], [["", ""]]), [0])).toEqual([]);
  });

  it("are named by rows as people count them", () => {
    expect(rowsText([0, 2, 3, 4, 8])).toBe("1, 3-5, 9");
    expect(rowsText([0, 2, 4, 6, 7], 3)).toBe("1, 3, 5 and 2 more");
  });
});

describe("words that do not fit", () => {
  const line = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
  });
  const box = (id: string, lines: WordBox["lines"], more: Partial<WordBox> = {}): WordBox => ({
    id,
    lines,
    filled: true,
    spills: false,
    room: line(0, 0, 300, 200),
    ancestors: [],
    ...more,
  });

  it("leave the page, their box, or run over other words", () => {
    const fixed = box("title", [line(20, 80, 200, 100)], { filled: false });
    expect(tooLong([box("a", [line(20, 20, 200, 40)]), fixed])).toEqual([]);
    expect(tooLong([box("a", [line(20, 20, 310, 40)]), fixed])).toEqual(["a"]);
    expect(tooLong([box("a", [line(20, 20, 200, 40)], { spills: true }), fixed])).toEqual(["a"]);
    // A second line that reaches the words below. Those are fixed and not to blame.
    expect(tooLong([box("a", [line(20, 20, 200, 40), line(20, 60, 90, 90)]), fixed])).toEqual([
      "a",
    ]);
  });
});

/** The test browser's files cannot be read. */
function fileOf(parts: BlobPart[], name: string): File {
  const file = new File(parts, name);
  const [part] = parts;
  const bytes = typeof part === "string" ? strToU8(part) : (part as Uint8Array<ArrayBuffer>);
  return Object.assign(file, { arrayBuffer: async () => bytes.slice().buffer });
}

describe("a table from a file", () => {
  it("is read in the character sets of spreadsheets", async () => {
    expect(decodeText(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c]))).toBe("Müll");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe("A");
    expect(decodeText(new Uint8Array([1, 0, 2, 0]))).toBeNull();
    const csv = await readTableFile(fileOf(["Name;Ort\nAda;Köln"], "guests.csv"));
    expect(csv).toMatchObject({
      name: "guests.csv",
      table: {
        rows: [
          ["Name", "Ort"],
          ["Ada", "Köln"],
        ],
      },
    });
    expect(await readTableFile(fileOf([new Uint8Array([0, 1, 2])], "x.csv"))).toMatch(/neither/);
    expect(await readTableFile(fileOf([""], "x.csv"))).toMatch(/empty/);
  });

  it("offers the sheets of an Excel file, the first seen one chosen", async () => {
    const sheet = (value: string) =>
      strToU8(
        `<worksheet><sheetData><row><c t="str"><v>${value}</v></c></row></sheetData></worksheet>`,
      );
    const bytes = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook xmlns:r="r"><sheets><sheet name="Old" state="hidden" r:id="a"/><sheet name="Guests" r:id="b"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        '<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/><Relationship Id="b" Target="worksheets/sheet2.xml"/></Relationships>',
      ),
      "xl/worksheets/sheet1.xml": sheet("old"),
      "xl/worksheets/sheet2.xml": sheet("new"),
    });
    const got = await readTableFile(fileOf([bytes as BlobPart], "guests.xlsx"));
    if (typeof got === "string") throw new Error(got);
    expect(got.sheets?.at).toBe(1);
    expect(got.table.rows).toEqual([["new"]]);
    expect((await got.sheets!.read(0)).rows).toEqual([["old"]]);
    expect(await readTableFile(fileOf([bytes.slice(0, 90)], "broken.xlsx"))).toMatch(/damaged/);
  });
});

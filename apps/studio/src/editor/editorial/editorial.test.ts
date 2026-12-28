import { compose } from "@rune/compiler";
import {
  createId,
  flowOf,
  loadDocument,
  outputPages,
  parseTable,
  type RuneDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { createGraphic } from "../../features/projects/artboards.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { serialize } from "../clipboard.ts";
import { duplicateNodes } from "../commands.ts";
import { arrowTo, cellName, selectCells, tabTo } from "./cell-keys.ts";
import {
  addPagesToFit,
  dataFrom,
  insertContents,
  insertField,
  insertTable,
  linkNewBox,
  newParentPage,
  tableFrom,
} from "./commands.ts";
import { parseRecords } from "./EditorialPanel.tsx";
import { editorialState, tableOf } from "./state.ts";
import { storyPart } from "./story.ts";
import { retype } from "./TableLayer.tsx";

const SIZE = { width: 600, height: 800 };
function setup() {
  const store = createEditorStore({
    doc: createGraphic("Book", SIZE),
    save: async () => {},
    autosaveMs: 1_000_000,
  });
  const doc = () => store.getState().doc;
  const section = doc().nodes[doc().pages[doc().pageOrder[0]!]!.rootId]!.children[0]!;
  const text = (words: string) => {
    const id = createId("n");
    const r = store.getState().dispatch(
      [
        {
          type: "node.insert",
          params: {
            parentId: section,
            node: {
              id,
              type: "text",
              props: { text: words },
              style: {
                base: {
                  position: "absolute",
                  left: 50,
                  top: 50,
                  width: 500,
                  height: 700,
                  fontSize: 16,
                  lineHeight: 1.5,
                },
              },
            },
          },
        },
      ],
      { label: "t" },
    );
    expect(r.ok).toBe(true);
    store.getState().select(id);
    return id;
  };
  return { store, doc, text };
}
const words = (doc: RuneDocument, id: string) =>
  (doc.nodes[id] as { props: { text: string } }).props.text;

describe("linked text", () => {
  it("gets as many pages as it needs, in one undo step, and none too many", () => {
    const { store, doc, text } = setup();
    const id = text("word ".repeat(12000).trim());
    const before = store.getState().history.past.length;
    const { added, fits } = addPagesToFit(store, id);
    expect(fits).toBe(true);
    expect(added).toBeGreaterThan(20);
    expect(store.getState().history.past.length).toBe(before + 1);
    const { parts, overset } = compose(doc());
    expect(overset.size).toBe(0);
    const boxes = flowOf(doc(), id)!.boxes;
    expect(boxes).toHaveLength(added + 1);
    expect(parts.get(boxes.at(-1)!)!.to).toBe(words(doc(), id).length);
    expect(parts.get(boxes.at(-1)!)!.from).toBeLessThan(words(doc(), id).length);
    const loaded = loadDocument(JSON.parse(JSON.stringify(doc())));
    expect(loaded.ok).toBe(true);
    store.getState().undo();
    expect(outputPages(doc())).toHaveLength(1);
  });

  it("does nothing when all of it fits", () => {
    const { store, doc, text } = setup();
    expect(addPagesToFit(store, text("Short")).added).toBe(0);
    expect(outputPages(doc())).toHaveLength(1);
  });

  it("is edited in the box where it stands", () => {
    const { store, doc, text } = setup();
    const id = text(Array.from({ length: 80 }, (_, i) => `Paragraph ${i}`).join("\n"));
    expect(linkNewBox(store, id, doc().pageOrder[0]!, { x: 10, y: 10 })).toBe(true);
    const second = flowOf(doc(), id)!.boxes[1]!;
    const part = storyPart(doc(), second)!;
    expect(part.headId).toBe(id);
    expect(part.node.props.text.startsWith("Paragraph 0")).toBe(false);
    // A copy of the box takes the words along that it shows.
    const shown = part.node.props.text;
    expect(serialize(doc(), [second]).items[0]!.spec.props).toMatchObject({ text: shown });
    duplicateNodes(store, [id]);
    expect(flowOf(doc(), store.getState().selection!)).toBeNull();
    expect(words(doc(), store.getState().selection!).endsWith(shown)).toBe(false);
    duplicateNodes(store, [second]);
    expect(words(doc(), store.getState().selection!)).toBe(shown);
    const step = part.whole({ label: "Edit text", value: { text: "Changed", runs: [] } });
    expect(step.value.text.startsWith("Paragraph 0\n")).toBe(true);
    expect(step.value.text.endsWith("\nChanged")).toBe(true);
  });
});

describe("tables", () => {
  it("come from a spreadsheet with a header and numbers on the right", () => {
    const { doc } = setup();
    const { rows } = parseTable("Item\tPrice\nTea\t2.50\nCake\t€ 4.00");
    const table = tableFrom(rows, doc(), 500);
    expect(table.headerRows).toBe(1);
    expect(table.rows[1]!.cells[1]!.look).toEqual({ align: "right" });
    expect(table.rows[1]!.cells[0]!.look).toBeUndefined();
    const plain = tableFrom(parseTable("1\t2\n3\t4").rows, doc(), 500);
    expect(plain.headerRows).toBe(0);
  });

  it("open with the first cell chosen, which closes with the selection", () => {
    const { store, doc } = setup();
    const id = insertTable(store)!;
    expect(tableOf(doc(), id)!.rows).toHaveLength(4);
    expect(editorialState(store).getState().cells).toMatchObject({ nodeId: id, row: 0 });
    store.getState().select(null);
    expect(editorialState(store).getState().cells).toBeNull();
  });

  it("are walked with the keyboard, merged cells as one", () => {
    const { store, doc } = setup();
    const id = insertTable(store)!;
    const table = structuredClone(tableOf(doc(), id)!);
    table.rows[1]!.cells[0]!.colSpan = 2;
    const at = (row: number, column: number) => selectCells(table, id, { row, column });
    expect(arrowTo(table, at(0, 1), "ArrowDown", false)).toMatchObject({
      row: 1,
      column: 0,
      columns: 2,
    });
    expect(tabTo(table, at(1, 0), false)).toMatchObject({ row: 1, column: 2 });
    expect(tabTo(table, at(3, 2), false)).toBeNull();
    expect(arrowTo(table, at(0, 0), "ArrowRight", true)).toMatchObject({ column: 0, columns: 2 });
    expect(cellName(2, 27)).toBe("AB3");
  });

  it("keep the look of words that were not retyped", () => {
    const cell = { text: "One two", runs: [{ start: 4, end: 7, weight: 700 }] };
    expect(retype(cell, "Once two").runs).toEqual([{ start: 5, end: 8, weight: 700 }]);
  });
});

describe("parent pages, data and contents", () => {
  it("make a parent page with a page number that the page follows", () => {
    const { store, doc } = setup();
    const page = doc().pageOrder[0]!;
    const parent = newParentPage(store, [page])!;
    expect(doc().pages[page]!.parent).toEqual({ pageId: parent });
    const made = Object.values(compose(doc()).doc.nodes).filter(
      (n) => n.type === "text" && n.props.text === "1",
    );
    expect(made).toHaveLength(1);
  });

  it("name every column once and leave out what does not fit", () => {
    const table = parseTable("Name,name,\nA,B,C");
    expect(dataFrom(table, "x")!.data.columns).toEqual(["Name", "name 2", "Column 3"]);
    expect(dataFrom(parseTable("Name"), "x")).toBeNull();
  });

  it("read the records to export", () => {
    expect(parseRecords("", 3)).toEqual([0, 1, 2]);
    expect(parseRecords("2-3, 1", 3)).toEqual([0, 1, 2]);
    expect(parseRecords("4", 3)).toBeNull();
    expect(parseRecords("x", 3)).toBeNull();
  });

  it("write a field into the selected text and list headings", () => {
    const { store, doc, text } = setup();
    const id = text("Page");
    insertField(store, "page");
    expect(words(doc(), id)).toBe("Page {{page}}");
    expect(insertContents(store)).not.toBeNull();
  });
});

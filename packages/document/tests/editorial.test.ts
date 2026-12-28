import { describe, expect, it } from "vitest";
import {
  createTable,
  fitColumns,
  formatPageNumber,
  insertLines,
  mergeCells,
  outputPages,
  pageLabels,
  pasteCells,
  type RuneDocument,
  removeLines,
  roughWidth,
  sequentialIds,
  type Table,
  tableProblem,
  tableTexts,
} from "../src/index.ts";
import { expectValid, failCode, fixture, insert, mustCommit, rootOf } from "./helpers.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params });

/** An ordinary page, a second one and a parent page with a line of text. */
function book() {
  const { doc, rootId } = fixture();
  const first = doc.pageOrder[0]!;
  let next = mustCommit(doc, [
    op("page.add", { pageId: "p_second0001", name: "Second", slug: "second" }),
    op("page.add", { pageId: "p_parent0001", name: "Parent", slug: "parent" }),
  ]);
  const parentRoot = next.pages.p_parent0001!.rootId;
  next = mustCommit(next, [
    insert(parentRoot, {
      id: "n_psection01",
      type: "section",
      children: [
        { id: "n_folio00001", type: "text", props: { text: "Page {{page}}" } },
        { id: "n_logo000001", type: "text", props: { text: "Acme" } },
      ],
    }),
    insert(rootId, {
      id: "n_section001",
      type: "section",
      children: [
        { id: "n_box0000001", type: "text", props: { text: "One\nTwo" } },
        { id: "n_box0000002", type: "text", props: { text: "Three" } },
        { id: "n_box0000003", type: "text", props: { text: "" } },
        { id: "n_table00001", type: "frame" },
      ],
    }),
    op("page.layout", { pageId: "p_parent0001", role: "parent" }),
    op("page.layout", { pageId: first, parent: "p_parent0001" }),
  ]);
  return { doc: next, first };
}
const textOf = (doc: RuneDocument, id: string) =>
  (doc.nodes[id] as { props: { text: string } }).props.text;

describe("parent pages", () => {
  it("are left out of the pages of the output and lend one page its own changes", () => {
    const { doc, first } = book();
    expect(outputPages(doc)).toEqual([first, "p_second0001"]);
    const changed = mustCommit(doc, [
      op("page.override", { pageId: first, nodeId: "n_logo000001", set: { text: "Other" } }),
    ]);
    expect(changed.pages[first]!.parent!.overrides).toEqual({ n_logo000001: { text: "Other" } });
    const back = mustCommit(changed, [
      op("page.override", { pageId: first, nodeId: "n_logo000001", set: null }),
    ]);
    expect(back.pages[first]!.parent).toEqual({ pageId: "p_parent0001" });
  });

  it("refuse circles, a project of parents only and pages that are none", () => {
    const { doc, first } = book();
    expect(failCode(doc, [op("page.layout", { pageId: first, parent: "p_second0001" })])).toBe(
      "INVALID_TARGET",
    );
    expect(
      failCode(doc, [op("page.layout", { pageId: "p_parent0001", parent: "p_parent0001" })]),
    ).toBe("INVALID_TARGET");
    expect(failCode(doc, [op("page.layout", { pageId: "p_parent0001", role: null })])).toBe(
      "IN_USE",
    );
    expect(
      failCode(doc, [
        op("page.delete", { pageId: first }),
        op("page.delete", { pageId: "p_second0001" }),
      ]),
    ).toBe("INVALID_TARGET");
  });

  it("deleting one frees the pages that follow it", () => {
    const { doc, first } = book();
    const next = mustCommit(doc, [op("page.delete", { pageId: "p_parent0001" })]);
    expect(next.pages[first]!.parent).toBeUndefined();
  });

  it("an element becomes the page's own and is hidden on the parent there", () => {
    const { doc, first } = book();
    const next = mustCommit(
      doc,
      [
        op("page.override", { pageId: first, nodeId: "n_logo000001", set: { text: "Mine" } }),
        op("page.localise", { pageId: first, nodeId: "n_logo000001", newId: "n_mine000001" }),
      ],
      "user",
      sequentialIds("yy"),
    );
    // A web page takes the whole section the element is in.
    const own = next.nodes.n_mine000001!;
    expect(own.type).toBe("section");
    expect(textOf(next, own.children[1]!)).toBe("Mine");
    expect(next.pages[first]!.parent!.overrides).toEqual({ n_psection01: { hidden: true } });
  });

  it("number pages in sections and styles", () => {
    const { doc, first } = book();
    const next = mustCommit(doc, [
      op("page.layout", { pageId: first, numbering: { style: "lower-roman", start: 4 } }),
      op("page.layout", { pageId: "p_second0001", numbering: { start: 1 } }),
    ]);
    expect([...pageLabels(next).values()].map((l) => l.number)).toEqual(["iv", "1"]);
    expect(formatPageNumber(1994, "upper-roman")).toBe("MCMXCIV");
    expect([26, 27, 703].map((n) => formatPageNumber(n, "upper-alpha"))).toEqual([
      "Z",
      "AA",
      "AAA",
    ]);
  });
});

describe("linked boxes", () => {
  const link = (fromId: string, toId: string) =>
    op("flow.link", { fromId, toId, flowId: "w_flow000001" });

  it("join their words in the first box", () => {
    const { doc } = book();
    const next = mustCommit(doc, [link("n_box0000001", "n_box0000002")]);
    expect(textOf(next, "n_box0000001")).toBe("One\nTwo\nThree");
    expect(textOf(next, "n_box0000002")).toBe("");
    expect(next.flows!.w_flow000001!.boxes).toEqual(["n_box0000001", "n_box0000002"]);
    expect(failCode(next, [link("n_box0000001", "n_box0000002")])).toBe("CONFLICT");
    expect(failCode(next, [link("n_box0000001", "n_table00001")])).toBe("INVALID_TARGET");
  });

  it("lose no word when a box is deleted, whichever it is", () => {
    const { doc } = book();
    const linked = mustCommit(doc, [
      link("n_box0000001", "n_box0000002"),
      link("n_box0000002", "n_box0000003"),
    ]);
    const without = (id: string) => mustCommit(linked, [op("node.delete", { nodeId: id })]);
    expect(textOf(without("n_box0000002"), "n_box0000001")).toBe("One\nTwo\nThree");
    const head = without("n_box0000001");
    expect(textOf(head, "n_box0000002")).toBe("One\nTwo\nThree");
    expect(head.flows!.w_flow000001!.boxes).toEqual(["n_box0000002", "n_box0000003"]);
    const single = mustCommit(head, [op("flow.unlink", { nodeId: "n_box0000002" })]);
    expect(textOf(single, "n_box0000003")).toBe("One\nTwo\nThree");
    expect(single.flows).toBeUndefined();
  });

  it("share their type settings, but not their place", () => {
    const { doc } = book();
    const linked = mustCommit(doc, [
      link("n_box0000001", "n_box0000002"),
      op("node.updateStyle", { nodeId: "n_box0000002", target: "base", set: { fontSize: 11 } }),
      op("node.updateStyle", { nodeId: "n_box0000002", target: "base", set: { left: "40px" } }),
    ]);
    expect(linked.nodes.n_box0000001!.style.base).toMatchObject({ fontSize: 11 });
    expect(linked.nodes.n_box0000001!.style.base.left).toBeUndefined();
  });

  it("are copied with a page as links of their own", () => {
    const { doc, first } = book();
    const linked = mustCommit(
      doc,
      [
        link("n_box0000001", "n_box0000002"),
        op("page.duplicate", { pageId: first, name: "Copy", slug: "copy" }),
      ],
      "user",
      sequentialIds("yy"),
    );
    expect(Object.keys(linked.flows!)).toHaveLength(2);
    expectValid(linked);
  });
});

describe("tables", () => {
  const base = () =>
    createTable(
      [
        ["A", "B", "C"],
        ["1", "2", "3"],
        ["4", "5", "6"],
      ],
      fixture().doc.dna,
    );

  it("merge without losing words, and grow and shrink with their rows and columns", () => {
    const merged = mergeCells(base(), { row: 1, column: 0, rows: 2, columns: 2 })!;
    expect(merged.rows[1]!.cells[0]).toMatchObject({ text: "1\n2\n4\n5", colSpan: 2, rowSpan: 2 });
    const wider = insertLines(merged, "column", 1)!;
    expect(wider.rows[1]!.cells[0]!.colSpan).toBe(3);
    expect(tableProblem(wider)).toBeNull();
    const less = removeLines(merged, "row", 1)!;
    expect(less.rows[1]!.cells[0]).toMatchObject({ text: "1\n2\n4\n5", colSpan: 2 });
    expect(less.rows[1]!.cells[0]!.rowSpan).toBeUndefined();
    expect(tableProblem(less)).toBeNull();
    expect(mergeCells(base(), { row: 0, column: 0, rows: 2, columns: 1 })).toBeNull();
  });

  it("grow for a pasted block", () => {
    const next = pasteCells(base(), 2, 2, [
      ["x", "y"],
      ["z", "w"],
    ]);
    expect(tableTexts(next).at(-1)).toEqual(["", "", "z", "w"]);
    expect(tableProblem(next)).toBeNull();
  });

  it("are set as one step and refused when they do not hold together", () => {
    const { doc } = book();
    const table = base();
    const next = mustCommit(doc, [op("table.set", { nodeId: "n_table00001", table })]);
    expect((next.nodes.n_table00001 as { props: { table: Table } }).props.table).toEqual(table);
    const broken = structuredClone(table);
    broken.rows[0]!.cells[2]!.colSpan = 2;
    expect(failCode(next, [op("table.set", { nodeId: "n_table00001", table: broken })])).toBe(
      "INVALID_RESULT",
    );
  });

  it("columns fitted to their words make the table lower than sharing by the longest cell", () => {
    const long = "A note that goes on for a while about the way this part was made and why ";
    const rows = Array.from({ length: 30 }, (_, i) => [
      `No ${i}`,
      long.repeat(1 + (i % 3)),
      i === 7 ? long.repeat(3) : "In stock",
      "Oak and brass, oiled by hand",
    ]);
    const table = createTable(rows, fixture().doc.dna, { headerRows: 0 });
    const size = 12;
    const measure = (text: string) => roughWidth(text) * size;
    const width = 600;
    const height = (widths: number[]) => {
      let total = 0;
      for (const row of rows) {
        total += Math.max(
          ...row.map((text, c) => {
            let used = 0;
            let n = 1;
            for (const word of text.trim().split(" ")) {
              const w = measure(word);
              if (used > 0 && used + measure(" ") + w > widths[c]! - table.padding.x * 2) {
                n++;
                used = w;
              } else used += (used > 0 ? measure(" ") : 0) + w;
            }
            return n;
          }),
        );
      }
      return total;
    };
    const natural = rows[0]!.map((_, c) => Math.max(...rows.map((r) => measure(r[c]!))));
    const sum = natural.reduce((a, b) => a + b, 0);
    const simple = height(natural.map((w) => (w / sum) * width));
    const fitted = fitColumns(table, { width, measure });
    expect(fitted.reduce((a, b) => a + b, 0)).toBeCloseTo(width, 3);
    console.info(`table height in lines: shared ${simple}, fitted ${height(fitted)}`);
    expect(height(fitted)).toBeLessThan(simple * 0.75);
  });
});

it("keeps data for many designs and removes it again", () => {
  const { doc } = book();
  const data = { name: "guests.csv", columns: ["Name"], rows: [["Ada"], ["Grace"]] };
  const next = mustCommit(doc, [op("data.set", { data })]);
  expect(next.data).toEqual(data);
  expect(mustCommit(next, [op("data.set", { data: null })]).data).toBeUndefined();
  expect(failCode(doc, [op("data.set", { data: { ...data, rows: [["a", "b"]] } })])).toBe(
    "INVALID_PARAMS",
  );
  expect(rootOf(doc)).toBeTruthy();
});

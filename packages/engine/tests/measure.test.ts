import { createDocument, type RuneDocument, type StyleProps } from "@rune/document";
import { describe, expect, it } from "vitest";
import { type Box, measure } from "../src/measure.ts";
// What a browser makes of the same rows, written down by `scripts/row-widths.mjs`.
import drawn from "./row-widths.json" with { type: "json" };

const WORDS = "Fill the tray two fingers deep. Put the ball in the middle.";

/** The columns of one row on a page that is 1000 wide. */
function row(columns: StyleProps[], gap: number, type: "frame" | "text" = "frame"): Box[] {
  const doc: RuneDocument = structuredClone(createDocument({ name: "Row" }));
  const page = doc.pageOrder[0] as string;
  const root = doc.pages[page]?.rootId as string;
  const put = (id: string, kind: string, parentId: string, base: object, props: object = {}) => {
    const node = { id, type: kind, name: id, props, style: { base }, children: [], parentId };
    (doc.nodes as Record<string, unknown>)[id] = node;
    doc.nodes[parentId]?.children.push(id);
  };
  put("s", "section", root, { width: 1000 });
  put("r", "frame", "s", { display: "flex", columnGap: gap, width: 1000 });
  for (const [i, base] of columns.entries())
    put(`c${i}`, type, "r", { height: 20, fontSize: 20, ...base }, { text: WORDS });
  return measure(doc, page, { width: 1000 }).boxes.filter((b) => /(^|\/)c\d$/.test(b.id));
}

describe("columns that grow", () => {
  for (const { name, columns, gap, widths } of drawn.rows)
    it(`are as wide as in a browser: ${name}`, () => {
      const found = row(columns as StyleProps[], gap).map((b) => b.width);
      expect(found).toHaveLength(widths.length);
      for (const [i, w] of widths.entries()) expect(found[i]).toBeCloseTo(w, 1);
    });

  it("break their words for the width that is there in the end", () => {
    const [a, b] = row(
      [
        { flexGrow: 1, width: 10 },
        { flexGrow: 1, width: 10 },
      ],
      20,
      "text",
    );
    for (const box of [a, b]) {
      expect(box?.text?.lines).toBeLessThanOrEqual(2);
      expect(box?.text?.spills).toBe(false);
    }
  });
});

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  adjustRuns,
  applyOverride,
  commit,
  createDocument,
  formatRange,
  MAX_TEXT_RUNS,
  normalizeRuns,
  type RuneDocument,
  type RuneNode,
  sequentialIds,
  spliceText,
  type TextRun,
  TextRunsSchema,
  textLines,
  textSegments,
} from "../src/index.ts";

const run = (start: number, end: number, format: Partial<TextRun> = { weight: 700 }): TextRun => ({
  start,
  end,
  ...format,
});

describe("text ranges", () => {
  it("cut the text into pieces that add up to it", () => {
    expect(textSegments("Hello big world", [run(6, 9)])).toEqual([
      { text: "Hello " },
      { text: "big", format: { weight: 700 } },
      { text: " world" },
    ]);
    expect(textLines("a\n\nb", [run(0, 4)])).toHaveLength(3);
    expect(textLines("a\n\nb", [run(0, 4)])[1]).toEqual([]);
  });

  it("formatting splits, joins and clears ranges", () => {
    const text = "Hello big world";
    const bold = formatRange(text, undefined, 6, 9, { weight: 700 });
    expect(bold).toEqual([run(6, 9)]);
    const more = formatRange(text, bold, 9, 15, { weight: 700 });
    expect(more).toEqual([run(6, 15)]);
    expect(formatRange(text, more, 8, 11, { italic: true })).toEqual([
      run(6, 8),
      run(8, 11, { weight: 700, italic: true }),
      run(11, 15),
    ]);
    expect(formatRange(text, more, 0, 15, { weight: null })).toEqual([]);
  });

  it("follow an edit that knows nothing about them", () => {
    const text = "Hello big world";
    const runs = [run(6, 9)];
    expect(adjustRuns(text, runs, "Oh, hello big world")).toEqual([run(10, 13)]);
    expect(adjustRuns(text, runs, "Hello bigger world")).toEqual([run(6, 9)]);
    expect(adjustRuns(text, runs, "Hello world")).toEqual([]);
    expect(adjustRuns(text, runs, "")).toEqual([]);
    // A range over everything stays over everything.
    expect(adjustRuns("Card", [run(0, 4)], "Another")).toEqual([run(0, 7)]);
  });

  it("splice keeps what is around the change", () => {
    const next = spliceText("Hello big world", [run(6, 9)], 0, 6, [
      { text: "A ", format: { italic: true } },
    ]);
    expect(next.text).toBe("A big world");
    expect(next.runs).toEqual([run(0, 2, { italic: true }), run(2, 5)]);
  });

  it("never cut a character in half", () => {
    const text = "a😀b";
    expect(textSegments(text, [run(0, 2)]).map((s) => s.text)).toEqual(["a", "😀b"]);
  });

  it("stay sorted, separate and inside the text for any input", () => {
    const anyRun = fc.record({
      start: fc.integer({ min: -5, max: 40 }),
      end: fc.integer({ min: -5, max: 40 }),
      weight: fc.constantFrom(400, 700),
    });
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.array(anyRun), (text, after, runs) => {
        for (const [value, list] of [
          [text, normalizeRuns(text, runs)],
          [after, adjustRuns(text, runs, after)],
        ] as const) {
          let at = 0;
          for (const r of list) {
            expect(r.start).toBeGreaterThanOrEqual(at);
            expect(r.end).toBeGreaterThan(r.start);
            at = r.end;
          }
          expect(at).toBeLessThanOrEqual(value.length);
          expect(
            textSegments(value, list)
              .map((s) => s.text)
              .join(""),
          ).toBe(value);
        }
      }),
    );
  });
});

describe("hostile ranges are refused", () => {
  it.each([
    ["overlap", [run(0, 4), run(3, 6)]],
    ["wrong order", [run(4, 6), run(0, 2)]],
    ["empty", [run(2, 2)]],
    ["script address", [run(0, 2, { href: "javascript:alert(1)" })]],
    ["data address", [run(0, 2, { href: "data:text/html,x" })]],
    ["raw CSS colour", [run(0, 2, { color: "red;background:url(//x)" })]],
    ["raw font", [run(0, 2, { font: { token: 'font.x";}' } })]],
    ["unknown key", [{ ...run(0, 2), html: "<b>" } as unknown as TextRun]],
    ["huge size", [run(0, 2, { scale: 1e9 })]],
    ["too many", Array.from({ length: MAX_TEXT_RUNS + 1 }, (_, i) => run(i * 2, i * 2 + 1))],
  ])("%s", (_name, runs) => {
    expect(TextRunsSchema.safeParse(runs).success).toBe(false);
  });
});

function withText(): { doc: RuneDocument; id: string } {
  const doc = createDocument({ name: "T", ids: sequentialIds() });
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const r = commit(
    doc,
    [
      {
        type: "node.insert",
        params: {
          parentId,
          node: {
            id: "n_section01",
            type: "section",
            children: [
              {
                id: "n_words0001",
                type: "text",
                props: { text: "Hello big world", runs: [run(6, 9)] },
              },
            ],
          },
        },
      },
    ],
    { actor: "user" },
  );
  if (!r.ok) throw new Error(r.error.message);
  return { doc: r.doc, id: "n_words0001" };
}

describe("operations", () => {
  const props = (doc: RuneDocument, id: string) =>
    (doc.nodes[id] as Extract<RuneNode, { type: "text" }>).props;

  it("changing only the words moves the ranges, and drops them when their words go", () => {
    const { doc, id } = withText();
    const edit = (text: string) => {
      const r = commit(
        doc,
        [{ type: "node.updateProps", params: { nodeId: id, props: { text } } }],
        {
          actor: "ai",
        },
      );
      if (!r.ok) throw new Error(r.error.message);
      return props(r.doc, id);
    };
    expect(edit("Oh hello big world").runs).toEqual([run(9, 12)]);
    expect(edit("Bye")).toEqual({ text: "Bye" });
  });

  it("a colour that does not exist is refused, and one in use cannot be deleted", () => {
    const { doc, id } = withText();
    const set = (token: string) =>
      commit(
        doc,
        [
          {
            type: "node.updateProps",
            params: { nodeId: id, props: { runs: [run(0, 5, { color: { token } })] } },
          },
        ],
        { actor: "user" },
      );
    expect(set("color.nothing").ok).toBe(false);
    const key = Object.keys(doc.dna.color)[0]!;
    const ok = set(`color.${key}`);
    if (!ok.ok) throw new Error(ok.error.message);
    const gone = commit(ok.doc, [{ type: "token.delete", params: { path: `color.${key}` } }], {
      actor: "user",
    });
    expect(gone.ok).toBe(false);
  });

  it("an instance with other words keeps the look of those that stayed", () => {
    const { doc, id } = withText();
    const shown = applyOverride(doc.nodes[id]!, { text: "Hello big day" });
    expect((shown as Extract<RuneNode, { type: "text" }>).props.runs).toEqual([run(6, 9)]);
  });
});

import { createDocument, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { crossings } from "../src/legibility.ts";
import type { Box, Measured } from "../src/measure.ts";

const CELL = 60;

/**
 * A page like a wall calendar: in each cell a drawn part and a word, some of them touching, and in
 * every third cell an opaque block painted between the two.
 */
function wall(cells: number): { doc: RuneDocument; page: Measured } {
  const doc = structuredClone(createDocument({ name: "Wall" }));
  const columns = 20;
  const boxes: Box[] = [];
  const add = (id: string, type: string, props: object, style: object, at: number[]) => {
    const [x = 0, y = 0, width = 0, height = 0] = at;
    const node = { id, type, props, style: { base: style }, children: [], parentId: "root" };
    boxes.push({ id, node, style, x, y, width, height, parent: -1 } as unknown as Box);
  };
  for (let i = 0; i < cells; i++) {
    const [x, y] = [(i % columns) * CELL, Math.floor(i / columns) * CELL];
    const part = [
      { type: "ellipse", cx: 20, cy: 20, rx: 16, ry: 12, fill: "#C2410C" },
      { type: "path", d: "M2 30C10 4 30 4 38 30L20 38Z", fill: "#FACC15" },
      { type: "line", x1: 0, y1: 20, x2: 40, y2: 24, stroke: "#111111", strokeWidth: 3 },
      { type: "rect", x: 0, y: 0, width: 40, height: 40, fill: "#1E3A8A" },
    ][i % 4];
    const asset = {
      id: `a${i}`,
      kind: "vector",
      viewBox: [0, 0, 40, 40],
      rootIds: ["p"],
      nodes: { p: part },
    };
    (doc.assets as Record<string, unknown>)[asset.id] = asset;
    add(`d${i}`, "vector", { assetId: asset.id }, {}, [x + (i % 5) * 7, y + (i % 7) * 4, 40, 40]);
    if (i % 3 === 0) {
      add(`b${i}`, "frame", {}, { backgroundColor: "#FFFFFF" }, [x, y, CELL, CELL]);
    }
    const text = { content: String(i), size: 16, weight: 400, lines: 1, spills: false, needed: 20 };
    add(`w${i}`, "text", { text: text.content }, { fontSize: 16, color: "#111111" }, [
      x + 8,
      y + 8,
      44,
      20,
    ]);
    boxes.at(-1)!.text = text;
  }
  return { doc, page: { width: columns * CELL, height: (cells / columns) * CELL, boxes } };
}

describe("words across artwork", () => {
  it("finds what it found when it still asked every word about every shape", () => {
    const { doc, page } = wall(60);
    const found = crossings(doc, page).map((c) => `${c.box.id} ${c.severity}`);
    // Written down from that older version, commit e13e789.
    expect(found).toEqual([
      "w1 0.6",
      "w2 1",
      "w7 1",
      "w11 1",
      "w14 1",
      "w16 0.6",
      "w17 0.6",
      "w22 1",
      "w23 1",
      "w25 0.6",
      "w28 0.6",
      "w31 1",
      "w32 0.6",
      "w37 0.6",
      "w43 1",
      "w47 1",
      "w50 1",
      "w52 0.6",
      "w55 1",
      "w56 0.6",
      "w58 1",
      "w59 1",
    ]);
  });

  it("looks at each box about as often however many there are", () => {
    /** How often anything of a box is read, for each word on the page. */
    const work = (cells: number) => {
      const { doc, page } = wall(cells);
      let reads = 0;
      const boxes = page.boxes.map(
        (box) =>
          new Proxy(box, {
            get(target, key) {
              reads++;
              return Reflect.get(target, key);
            },
          }),
      );
      crossings(doc, { ...page, boxes });
      return reads / cells;
    };
    const [small, middle, large] = [work(200), work(400), work(800)];
    expect(middle).toBeLessThan(small * 1.5);
    expect(large).toBeLessThan(small * 2);
  });

  it("knows where a part is that was moved, turned or put into a group", () => {
    /** One word at 100, 100 and a bar of 60 by 10 that lies at 0, 0 until something moves it. */
    const crossed = (transform?: object, group?: object) => {
      const { doc, page } = wall(1);
      const bar = { id: "p", type: "rect", x: 0, y: 0, width: 60, height: 10, fill: "#111111" };
      const nodes = {
        g: { id: "g", type: "group", children: ["p"], ...(group && { transform: group }) },
        p: { ...bar, ...(transform && { transform }) },
      };
      Object.assign(doc.assets, {
        a0: { id: "a0", kind: "vector", viewBox: [0, 0, 300, 300], rootIds: ["g"], nodes },
      });
      const [art, word] = [page.boxes[0], page.boxes.at(-1)];
      if (!art || !word) throw new Error("No boxes");
      const boxes = [
        { ...art, x: 0, y: 0, width: 300, height: 300 },
        { ...word, x: 100, y: 100 },
      ];
      return crossings(doc, { width: 300, height: 300, boxes }).length > 0;
    };
    const to = (x: number, y: number, more = {}) => ({
      x,
      y,
      rotate: 0,
      scaleX: 1,
      scaleY: 1,
      ...more,
    });
    expect(crossed()).toBe(false);
    expect(crossed(to(90, 106))).toBe(true);
    expect(crossed(undefined, to(90, 106))).toBe(true);
    expect(crossed(to(45, 53), to(45, 53))).toBe(true);
    // Upright beside the word, and across it again once it lies down.
    expect(crossed(to(90, 60, { rotate: 90 }))).toBe(false);
    expect(crossed(to(150, 116, { rotate: 180 }))).toBe(true);
    expect(crossed(to(30, 106))).toBe(false);
    expect(crossed(to(30, 106, { scaleX: 3 }))).toBe(true);
  });
});

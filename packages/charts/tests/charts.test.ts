import {
  CHART_TYPES,
  type Chart,
  sequentialIds,
  VectorAssetSchema,
  type VectorNode,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  checkChart,
  csvOf,
  describeChart,
  drawChart,
  type Lettering,
  newChart,
  readCsv,
  readNumber,
  shapesOf,
  tableOf,
} from "../src/index.ts";
import { axisNumbers, scaleOf, writeNumber } from "../src/numbers.ts";
import { hatch } from "../src/sketch.ts";

/** Every letter a box half as wide as the text is high. */
const boxes: Lettering = (text, size) => ({
  width: text.length * size * 0.5,
  d: `M0 0H${text.length * size * 0.5}V${-size * 0.7}H0Z`,
});
const hex = (c: string) => (c.startsWith("#") ? c : "#808080");
const draw = (set: Partial<Chart>) => drawChart(newChart(set), boxes, hex, sequentialIds("t"));
const nodesIn = (asset: ReturnType<typeof draw>, name: string): VectorNode[] => {
  const group = Object.values(asset.nodes).find((v) => v.type === "group" && v.name === name);
  return group?.type === "group" ? group.children.map((id) => asset.nodes[id] as VectorNode) : [];
};
const rects = (asset: ReturnType<typeof draw>, name: string) =>
  nodesIn(asset, name).filter((v) => v.type === "rect");

/** Outer box of a node, from its own numbers. */
function reach(node: VectorNode): [number, number, number, number] | null {
  if (node.type === "rect") return [node.x, node.y, node.x + node.width, node.y + node.height];
  if (node.type === "ellipse") {
    return [node.cx - node.rx, node.cy - node.ry, node.cx + node.rx, node.cy + node.ry];
  }
  if (node.type === "line") return [node.x1, node.y1, node.x2, node.y2];
  if (node.type !== "path" || !node.transform) return null;
  const width = Number(/H([\d.]+)/.exec(node.d)?.[1] ?? 0);
  const { x, y, rotate } = node.transform;
  const a = (rotate * Math.PI) / 180;
  return [x, y, x + width * Math.cos(a), y + width * Math.sin(a)];
}

describe("drawing", () => {
  it.each(CHART_TYPES)("%s is valid artwork inside its frame, in every arrangement", (type) => {
    for (const legend of ["none", "top", "right", "bottom", "beside"] as const) {
      for (const flags of [
        {},
        { values: true, horizontal: true, share: true, stack: true, smooth: true, radius: 6 },
        { title: "A title that goes on and on", xTitle: "Across", yTitle: "Up", patterns: false },
        { width: 160, height: 140, textSize: 20, values: true },
      ]) {
        const asset = draw({ type, legend, ...flags });
        const parsed = VectorAssetSchema.safeParse(asset);
        expect(parsed.error?.issues).toBeUndefined();
        const [, , w, h] = asset.viewBox;
        if (w < 200) continue;
        for (const node of Object.values(asset.nodes)) {
          const box = reach(node);
          if (!box) continue;
          expect(Math.min(...box)).toBeGreaterThanOrEqual(-1);
          expect(Math.max(box[0], box[2]), node.name).toBeLessThanOrEqual(w + 1);
          expect(Math.max(box[1], box[3]), node.name).toBeLessThanOrEqual(h + 1);
        }
      }
    }
  });

  it("bars are as long as their numbers, also below zero", () => {
    const table = {
      columns: ["", "A"],
      rows: [10, 20, -5].map((v, i) => ({ label: `r${i}`, values: [v] })),
    };
    for (const horizontal of [false, true]) {
      const bars = rects(draw({ table, horizontal }), "A");
      const size = bars.map((b) => (b.type === "rect" ? (horizontal ? b.width : b.height) : 0));
      expect(size[1]! / size[0]!).toBeCloseTo(2, 1);
      expect(size[2]! / size[0]!).toBeCloseTo(0.5, 1);
    }
  });

  it("a stack at 100 % fills the plot whatever the numbers", () => {
    const table = {
      columns: ["", "A", "B"],
      rows: [
        { label: "x", values: [1, 3] },
        { label: "y", values: [500, 500] },
      ],
    };
    const asset = draw({ type: "stacked-bar", share: true, table });
    const [a, b] = [rects(asset, "A"), rects(asset, "B")];
    const tall = (v: VectorNode | undefined) => (v?.type === "rect" ? v.height : 0);
    // Two pixels of the upper part are the gap.
    expect(tall(a[0]) + tall(b[0]) + 2).toBeCloseTo(tall(a[1]) + tall(b[1]) + 2, 1);
    expect(tall(a[0]) / (tall(b[0]) + 2)).toBeCloseTo(1 / 3, 1);
  });

  it("a missing value breaks a line and leaves out its bar", () => {
    const table = {
      columns: ["", "A"],
      rows: [1, 2, null, 4, 5].map((v, i) => ({ label: `r${i}`, values: [v] })),
    };
    const lines = nodesIn(draw({ type: "line", table }), "A").filter((v) => v.name === "Line");
    expect(lines).toHaveLength(2);
    expect(rects(draw({ table }), "A")).toHaveLength(4);
  });

  it("series differ by shape, dash and hatching, not only by colour", () => {
    const line = draw({ type: "line" });
    const [a, b] = ["North", "South"].map((s) => nodesIn(line, s));
    expect(a?.at(-1)?.type).toBe("ellipse");
    expect(b?.at(-1)?.type).toBe("path");
    expect(b?.some((v) => v.strokeDash)).toBe(true);
    expect(nodesIn(draw({}), "South").some((v) => v.name === "Hatching")).toBe(true);
  });

  it("project colours stay linked, and the same chart is drawn the same", () => {
    const asset = draw({ colors: ["color.accent", "#112233"], text: "color.text" });
    expect(rects(asset, "North")[0]?.fill).toEqual({ token: "color.accent" });
    const again = drawChart(asset.chart!, boxes, hex);
    expect(shapesOf(again)).toBe(shapesOf(asset));
    expect(shapesOf(draw({ textSize: 14 }))).not.toBe(shapesOf(asset));
  });

  it("the largest table stays within what a document may hold", () => {
    const table = {
      columns: Array.from({ length: 13 }, (_, i) => `c${i}`),
      rows: Array.from({ length: 200 }, (_, i) => ({
        label: `${i}`,
        values: Array.from({ length: 12 }, (_, k) => i * k),
      })),
    };
    for (const type of CHART_TYPES) {
      const asset = draw({ type, table, values: true });
      expect(VectorAssetSchema.safeParse(asset).success).toBe(true);
      expect(Object.keys(asset.nodes).length).toBeLessThan(4100);
    }
  });

  it("an empty table draws nothing and says so", () => {
    const table = { columns: ["", "A"], rows: [] };
    const chart = newChart({ table });
    expect(drawChart(chart, boxes, hex).rootIds).toEqual([]);
    expect(describeChart(chart)).toBe("Bars chart. No data.");
    expect(checkChart(chart, hex)).toEqual(["The table has no numbers yet."]);
  });
});

describe("words and warnings", () => {
  it("the text alternative names every value of a small chart and fits a label", () => {
    expect(describeChart(newChart({ title: "Sales" }))).toBe(
      "Bars chart: Sales. North: Q1 42, Q2 55, Q3 48, Q4 67. South: Q1 28, Q2 31, Q3 44, Q4 52. By Quarter.",
    );
    const long = newChart({
      table: {
        columns: ["", ...Array.from({ length: 12 }, (_, i) => `Series with a long name ${i}`)],
        rows: Array.from({ length: 30 }, (_, i) => ({ label: `${i}`, values: Array(12).fill(i) })),
      },
    });
    expect(describeChart(long).length).toBeLessThanOrEqual(300);
    expect(describeChart(long)).toMatch(/more\.$/);
  });
  it("warns of what misleads", () => {
    expect(checkChart(newChart({ min: 20 }), hex).join()).toContain("leaves out zero");
    expect(checkChart(newChart({ colors: ["#ffffff", "#257de0"] }), hex).join()).toContain("seen");
    expect(checkChart(newChart({ type: "scatter" }), hex).join()).toContain("first column");
    expect(checkChart(newChart(), hex)).toEqual([]);
  });
});

describe("reading tables", () => {
  it("quotes, separators and line ends", () => {
    expect(readCsv('a;b\r\n"x;1";"say ""hi"""\r\n').rows).toEqual([
      ["a", "b"],
      ["x;1", 'say "hi"'],
    ]);
    expect(readCsv("a\tb\n1\t2").rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(readCsv("\uFEFFa,b\n1,2").rows[0]).toEqual(["a", "b"]);
  });
  it("numbers as people write them", () => {
    for (const [text, value] of [
      ["1,234.50", 1234.5],
      ["1.234,5", 1234.5],
      ["1,234", 1234],
      ["12,5", 12.5],
      ["€ 12", 12],
      ["45 %", 45],
      ["(30)", -30],
      ["−4", -4],
      ["1e3", 1000],
      ["12 apples", null],
      ["", null],
      ["1e999", null],
    ] as const) {
      expect(readNumber(text), text).toBe(value);
    }
  });
  it("finds names, counts what it cannot read, and stops at the limits", () => {
    const read = tableOf(readCsv("Year,2023,2024\nTea,1,2\nCoffee,x,4"));
    expect(read?.table.columns).toEqual(["Year", "2023", "2024"]);
    expect(read?.table.rows[1]).toEqual({ label: "Coffee", values: [null, 4] });
    expect(read?.notes).toEqual(["One cell is not a number."]);
    expect(tableOf(readCsv("1,2\n3,4"))?.table.rows).toHaveLength(2);
    expect(tableOf(readCsv("Sales\n5\n6"))?.table).toEqual({
      columns: ["", "Sales"],
      rows: [
        { label: "1", values: [5] },
        { label: "2", values: [6] },
      ],
    });
    const huge = tableOf(readCsv("a,b\n".repeat(20_000)));
    expect(huge?.table.rows).toHaveLength(200);
    expect(readCsv(`"${"x".repeat(9)}`).rows).toEqual([["xxxxxxxxx"]]);
  });
  it("goes to a spreadsheet and back, without formulas", () => {
    const { table } = newChart();
    expect(tableOf(readCsv(csvOf(table)))?.table).toEqual(table);
    const evil = { columns: ["", "=cmd()"], rows: [{ label: "+1", values: [1] }] };
    expect(csvOf(evil)).toBe(",'=cmd()\r\n'+1,1");
  });
});

describe("numbers", () => {
  it("axis steps are round and cover the data", () => {
    expect(scaleOf(0, 67).ticks).toEqual([0, 10, 20, 30, 40, 50, 60, 70]);
    expect(scaleOf(-3, 7).ticks[0]).toBeLessThanOrEqual(-3);
    expect(scaleOf(5, 5).ticks.length).toBeGreaterThan(1);
    expect(axisNumbers(scaleOf(0, 40_000), {})[1]).toBe("10K");
    expect(writeNumber(-1234.5, { separator: "point", suffix: " €" })).toBe("−1.234,5 €");
  });
  it("hatching stays inside the shape", () => {
    const d = hatch(
      [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
      ],
      45,
      3,
    );
    const all = [...d.matchAll(/-?[\d.]+/g)].map(Number);
    expect(all.length).toBeGreaterThan(8);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(-0.01);
    expect(Math.max(...all)).toBeLessThanOrEqual(10.01);
  });
});

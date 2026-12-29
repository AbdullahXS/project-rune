import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  checkChart,
  describeChart,
  drawChart,
  newChart,
  readCsv,
  shapesOf,
  tableOf,
} from "@rune/charts";
import {
  commit,
  createDocument,
  type RuneDocument,
  VectorAssetSchema,
  validateDocument,
} from "@rune/document";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEditorStore } from "../../store/editor-store.ts";
import { loadLetters } from "../lettering.ts";
import { nodesShowing } from "../open.ts";
import { lessColumn, withCells, withColumn, withRow } from "./DataGrid.tsx";
import {
  changedCells,
  distance,
  freshChart,
  mended,
  projectLook,
  resolver,
  sourceOf,
  today,
  updateOps,
} from "./model.ts";

const blank = (text: string, size: number) => ({ d: "M0 0H1", width: text.length * size * 0.5 });

/** A document with one chart placed on its page. */
function placed(): { doc: RuneDocument; assetId: string } {
  const doc = createDocument({ name: "Charts" });
  const asset = drawChart(freshChart(doc), blank, resolver(doc.dna));
  const root = Object.values(doc.nodes).find((n) => n.type === "root")!;
  const r = commit(
    doc,
    [
      { type: "asset.add", params: { asset } },
      {
        type: "node.insert",
        params: {
          parentId: root.id,
          node: {
            type: "section",
            children: [
              {
                type: "vector",
                props: { assetId: asset.id },
                style: { base: { width: 320, height: 200 } },
                a11y: { label: describeChart(asset.chart!) },
              },
            ],
          },
        },
      },
    ],
    { actor: "user" },
  );
  if (!r.ok) throw new Error(r.error.message);
  return { doc: r.doc, assetId: asset.id };
}

describe("chart in a project", () => {
  it("new charts take colours of the project that can be told apart", () => {
    const doc = createDocument({ name: "x" });
    const look = projectLook(doc.dna);
    const hex = look.colors.map(resolver(doc.dna));
    expect(look.colors[0]).toMatch(/^color\./);
    hex.forEach((a, i) => {
      for (const b of hex.slice(i + 1)) expect(distance(a, b)).toBeGreaterThanOrEqual(15);
    });
    expect(checkChart(freshChart(doc), resolver(doc.dna))).toEqual([]);
  });

  it("changing the data changes the placed chart, its words and its size in one undo step", () => {
    const { doc, assetId } = placed();
    const store = createEditorStore({ doc, save: async () => {} });
    const old = store.getState().doc.assets[assetId];
    if (old?.kind !== "vector" || !old.chart) throw new Error("no chart");
    const chart = { ...old.chart, height: 800, table: withRow(old.chart.table) };
    chart.table.rows[0]!.values[0] = 99;
    const next = drawChart(chart, blank, resolver(doc.dna));
    const r = store.getState().dispatch(updateOps(store, old, next), { label: "Update chart" });
    expect(r.ok).toBe(true);
    const now = store.getState().doc;
    const [node] = nodesShowing(now, assetId);
    expect(node?.a11y?.label).toContain("99");
    expect(node?.style.base).toMatchObject({ width: 320, height: 400 });
    expect(validateDocument(JSON.parse(JSON.stringify(now))).ok).toBe(true);
    store.getState().undo();
    expect(store.getState().doc.assets[assetId]).toEqual(old);
    expect(nodesShowing(store.getState().doc, assetId)[0]?.a11y?.label).not.toContain("99");
  });

  it("a colour or typeface that is gone from the project is replaced", () => {
    const { dna } = createDocument({ name: "x" });
    const chart = mended(
      newChart({ colors: ["color.gone"], text: "color.gone", font: "gone" }),
      dna,
    );
    expect(chart.colors[0]).toMatch(/^#/);
    expect(chart.font).toBeUndefined();
    expect(dna.color[chart.text.slice(6)]).toBeDefined();
  });
});

describe("table editing", () => {
  it("pasted cells spread and the table grows, up to its limits", () => {
    const { table } = newChart();
    const next = withCells(table, { row: 3, column: 2 }, readCsv("1\t2\n3\tx").rows);
    expect(next.columns).toHaveLength(4);
    expect(next.rows).toHaveLength(5);
    expect(next.rows[3]?.values).toEqual([67, 1, 2]);
    expect(next.rows[4]?.values).toEqual([null, 3, null]);
    const wide = withCells(table, { row: 0, column: 1 }, [Array(40).fill("1")]);
    expect(wide.columns).toHaveLength(13);
    expect(lessColumn(withColumn(table), 3)).toEqual(table);
    expect(tableOf({ rows: [], cut: false })).toBeNull();
  });
});

describe("words as shapes", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("outlines come from the built-in typeface when the project's cannot be read", async () => {
    const find = createRequire(import.meta.url).resolve;
    vi.stubGlobal("fetch", async (url: string) => {
      const name = /geist-[\w-]+\.woff2/.exec(url)?.[0];
      return name
        ? new Response(readFileSync(find(`@fontsource-variable/geist/files/${name}`)))
        : new Response(null, { status: 404 });
    });
    const doc = createDocument({ name: "x" });
    const letters = await loadLetters(doc, undefined, "Aé");
    const [thin, bold] = [letters.write("Total é", 20, 400), letters.write("Total é", 20, 600)];
    expect(thin.width).toBeGreaterThan(40);
    expect(bold.width).not.toBe(thin.width);
    const asset = drawChart(newChart({ title: "Größe" }), letters.write);
    expect(VectorAssetSchema.safeParse(asset).error?.issues).toBeUndefined();
    letters.write("漢", 20, 400);
    expect([...letters.missing]).toEqual(["漢"]);
  });
});

describe("where the numbers come from", () => {
  it("is kept with the chart, written under it and said to those who cannot see it", () => {
    const { source } = sourceOf({ name: "Census", url: "", date: "2021-03-01" });
    const chart = newChart({ source });
    const asset = drawChart(chart, blank);
    expect(VectorAssetSchema.parse(asset).chart?.source).toEqual({
      name: "Census",
      date: "2021-03-01",
    });
    const names = Object.values(asset.nodes).map((n) => n.name);
    expect(names).toContain("Census, 2021-03-01");
    expect(describeChart(chart)).toContain("Census, 2021-03-01.");
    // Nothing of the plot lies on the line below it.
    expect(shapesOf(asset)).not.toBe(shapesOf(drawChart(newChart(), blank)));
  });

  it("takes a name from the address, and only addresses that are safe to open", () => {
    const url = "https://docs.example.org/a.csv";
    expect(sourceOf({ name: "", url, date: "" })).toEqual({
      source: { name: "docs.example.org", url },
      wrong: false,
    });
    for (const bad of ["http://example.org/a.csv", "javascript:alert(1)", "table"]) {
      const made = sourceOf({ name: "Mine", url: bad, date: "" });
      expect(made).toEqual({ source: { name: "Mine" }, wrong: true });
    }
    expect(sourceOf({ name: " ", url: "", date: "2021-03-01" })).toEqual({ wrong: false });
  });

  it("counts what a new table changes", () => {
    const { table } = newChart();
    const next = structuredClone(table);
    expect(changedCells(table, next)).toBe(0);
    next.rows[0]!.values[1] = 29;
    next.rows.push({ label: "Q5", values: [1, 2] });
    expect(changedCells(table, next)).toBe(4);
    expect(today(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

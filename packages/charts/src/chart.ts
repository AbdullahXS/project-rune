/** A chart as editable artwork, its words for people who cannot see it, and what to look out for. */
import {
  type Chart,
  type ChartTable,
  createId,
  type IdFactory,
  type VectorAsset,
} from "@rune/document";
import { Context, contrast, paintOf, type Resolve } from "./context.ts";
import { writeNumber } from "./numbers.ts";
import { drawPlot } from "./plot.ts";
import { drawRound } from "./round.ts";
import { type Lettering, Sketch } from "./sketch.ts";
import {
  acrossOf,
  isBar,
  isRound,
  isStacked,
  MAX_SLICES,
  seriesNames,
  slicesOf,
} from "./values.ts";

/** Told apart with every common form of colour blindness, in this order. */
export const SERIES_COLORS = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
] as const;

export const CHART_NAMES: Record<Chart["type"], string> = {
  bar: "Bars",
  "stacked-bar": "Stacked bars",
  line: "Lines",
  area: "Areas",
  pie: "Pie",
  donut: "Donut",
  scatter: "Dots",
};

export const SAMPLE: ChartTable = {
  columns: ["Quarter", "North", "South"],
  rows: [
    { label: "Q1", values: [42, 28] },
    { label: "Q2", values: [55, 31] },
    { label: "Q3", values: [48, 44] },
    { label: "Q4", values: [67, 52] },
  ],
};

export function newChart(set: Partial<Chart> = {}): Chart {
  return {
    type: "bar",
    table: structuredClone(SAMPLE),
    width: 640,
    height: 400,
    colors: [...SERIES_COLORS],
    text: "#1f2328",
    line: "#d8dce0",
    ground: "#ffffff",
    textSize: 13,
    legend: "top",
    patterns: true,
    grid: true,
    ...set,
  };
}

/** Where the numbers come from, as it stands under the chart: only what somebody typed. */
export const sourceLine = ({ source }: Pick<Chart, "source">): string =>
  source ? [source.name, source.date].filter(Boolean).join(", ") : "";

export function drawChart(
  chart: Chart,
  letters: Lettering,
  resolve: Resolve = (c) => (c.startsWith("#") ? c : "#808080"),
  ids: IdFactory = createId,
): VectorAsset {
  const out = new Sketch(ids);
  const ctx = new Context(chart, out, letters, resolve);
  const { width, height, textSize: s } = chart;
  if (chart.filled) out.rect(0, 0, width, height, { fill: paintOf(chart.ground) }, "Ground");
  const pad = s;
  let top = pad;
  if (chart.title) {
    const size = s * 1.45;
    ctx.write(chart.title, pad, top + size * 0.8, { size, weight: 600, max: width - pad * 2 });
    top += size * 1.75;
  }
  let below = pad;
  const from = sourceLine(chart);
  if (from) {
    const size = s * 0.85;
    ctx.write(from, pad, height - pad, { size, max: width - pad * 2 });
    below += size * 1.9;
  }
  const area = { x: pad, y: top, w: width - pad * 2, h: height - top - below };
  if (chart.table.rows.length > 0) (isRound(chart) ? drawRound : drawPlot)(ctx, area);
  return {
    id: ids("a"),
    kind: "vector",
    name: (chart.title || CHART_NAMES[chart.type]).slice(0, 120),
    viewBox: [0, 0, width, height],
    nodes: out.nodes,
    rootIds: out.rootIds,
    origin: "generated",
    chart: structuredClone(chart),
  };
}

/** Everything about the shapes but their ids: two drawings of the same chart are equal. */
export function shapesOf(asset: VectorAsset): string {
  const visit = (id: string): unknown => {
    const node = asset.nodes[id];
    if (!node) return null;
    const { id: _, ...rest } = node;
    return node.type === "group" ? { ...rest, children: node.children.map(visit) } : rest;
  };
  return JSON.stringify([asset.viewBox, asset.rootIds.map(visit)]);
}

const MAX_WORDS = 300;

/** The text alternative: what it is, then each series with its span, most important first. */
export function describeChart(chart: Chart): string {
  const { rows, columns } = chart.table;
  const what = `${CHART_NAMES[chart.type]} chart${chart.title ? `: ${chart.title}` : ""}.`;
  const say = (v: number) => writeNumber(v, chart);
  const parts: string[] = [];
  if (isRound(chart)) {
    for (const e of [...slicesOf(chart)].sort((a, b) => b.value - a.value)) {
      parts.push(`${e.name} ${say(e.value)} (${Math.round(e.share * 100)}%)`);
    }
  } else {
    for (const { name, index } of seriesNames(chart)) {
      const known = rows.flatMap((r) => {
        const value = r.values[index];
        return value === null || value === undefined ? [] : [{ label: r.label, value }];
      });
      if (known.length === 0) continue;
      const ends = [...known].sort((a, b) => a.value - b.value);
      const [low, high] = [ends[0], ends.at(-1)] as [(typeof known)[0], (typeof known)[0]];
      parts.push(
        known.length <= 4
          ? `${name}: ${known.map((k) => `${k.label} ${say(k.value)}`).join(", ")}`
          : `${name}: lowest ${say(low.value)} (${low.label}), highest ${say(high.value)} (${high.label}), ${known.length} values`,
      );
    }
  }
  if (parts.length === 0) return `${what} No data.`;
  let text = what;
  for (const [i, part] of parts.entries()) {
    const next = `${text} ${part}.`;
    const left = parts.length - i;
    const more = ` And ${left} more.`;
    if (next.length > MAX_WORDS - (left > 1 ? more.length : 0)) {
      return `${text}${more}`.slice(0, MAX_WORDS);
    }
    text = next;
  }
  // The first column says what the rows are.
  const by = columns[0] && !isRound(chart) ? ` By ${columns[0]}.` : "";
  const from = sourceLine(chart);
  for (const more of [by, from && ` ${from}.`]) {
    if (text.length + more.length <= MAX_WORDS) text += more;
  }
  return text;
}

/** Things a reader could be misled by or would not see, in words for the maker. */
export function checkChart(chart: Chart, resolve: Resolve): string[] {
  const out: string[] = [];
  const { rows } = chart.table;
  const values = rows.flatMap((r) => r.values).filter((v) => v !== null);
  if (values.length === 0) return ["The table has no numbers yet."];
  if (isRound(chart)) {
    const first = rows.map((r) => r.values[0] ?? 0);
    if (first.some((v) => v < 0)) out.push("Values below zero have no slice.");
    if (first.filter((v) => v > 0).length > MAX_SLICES) {
      out.push(`Slices after the ${MAX_SLICES - 1}th are put together as Other.`);
    }
    if (chart.table.columns.length > 2) out.push("Only the first column of numbers is shown.");
  } else {
    if (isBar(chart) || chart.type === "area") {
      if ((chart.min ?? 0) > 0 || (chart.max ?? 0) < 0) {
        out.push("An axis that leaves out zero makes differences look larger than they are.");
      }
    }
    if (!isStacked(chart)) {
      const hidden = values.filter(
        (v) => v < (chart.min ?? -Infinity) || v > (chart.max ?? Infinity),
      ).length;
      if (hidden && isBar(chart)) out.push(`Values cut off by the axis: ${hidden}.`);
      else if (hidden) out.push(`Values outside the axis are not shown: ${hidden}.`);
    }
    if (chart.type === "area" && chart.stack && values.some((v) => v < 0)) {
      out.push("Stacked areas are hard to read with values below zero.");
    }
    if (chart.type === "scatter") {
      const lost = acrossOf(chart).filter((v) => v === null).length;
      if (lost) out.push(`Rows without a number in the first column are not shown: ${lost}.`);
    }
  }
  const used = isRound(chart)
    ? slicesOf(chart).map((e) => e.index)
    : seriesNames(chart).map((e) => e.index);
  if (used.length > chart.colors.length) out.push("Some series share a colour.");
  const ground = resolve(chart.ground);
  if (
    used.some(
      (i) => contrast(resolve(chart.colors[i % chart.colors.length] as string), ground) < 1.5,
    )
  ) {
    out.push("A colour can hardly be seen on the ground.");
  }
  if (contrast(resolve(chart.text), ground) < 4.5)
    out.push("The text is hard to read on the ground.");
  return out;
}

/** Between a chart and the project: its colours, its place on the page, its changes. */

import { describeChart, isRound, newChart, SERIES_COLORS } from "@rune/charts";
import {
  CHART_LIMITS,
  type Chart,
  type ChartSource,
  ChartSourceSchema,
  type ChartTable,
  type Operation,
  type RuneDocument,
  type VectorAsset,
} from "@rune/document";
import { styleOp } from "../../editor/commands.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { nodesShowing } from "../open.ts";

type Dna = RuneDocument["dna"];

export const resolver = (dna: Dna) => (color: string) =>
  color.startsWith("#") ? color : (dna.color[color.slice(6)]?.value.slice(0, 7) ?? "#808080");

/** #abc and #aabbccdd as #aabbcc. */
const six = (hex: string) =>
  hex.length < 6 ? `#${[...hex.slice(1, 4)].map((c) => c + c).join("")}` : hex.slice(0, 7);

/** Place of a colour in OKLab, times 100: distances there match what the eye sees. */
function lab(hex: string): [number, number, number] {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
export const distance = (a: string, b: string) => {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

const MIN_APART = 15;

/** Colours of the project that can be told apart, filled up with the built-in ones. */
export function projectLook(dna: Dna): Pick<Chart, "colors" | "text" | "line" | "ground"> {
  const entries = Object.entries(dna.color);
  const byRole = (role: string) => entries.find(([, c]) => c.role === role)?.[0];
  const hexOf = (key: string | undefined, spare: string) =>
    key ? six(dna.color[key]?.value ?? spare) : spare;
  const [ground, text, line] = [byRole("bg"), byRole("text"), byRole("border")];
  const base = hexOf(ground, "#ffffff");
  const rank = ["accent", "other", "success", "warning", "danger"];
  const own = entries
    .filter(([, c]) => !c.role || rank.includes(c.role))
    .sort(([, a], [, b]) => rank.indexOf(a.role ?? "other") - rank.indexOf(b.role ?? "other"))
    .map(([key]) => `color.${key}`);
  const colors: string[] = [];
  const taken = [base, hexOf(text, "#1f2328")];
  for (const color of [...own, ...SERIES_COLORS]) {
    const hex = color.startsWith("#") ? color : hexOf(color.slice(6), "#808080");
    if (colors.length >= 8 || taken.some((t) => distance(t, hex) < MIN_APART)) continue;
    taken.push(hex);
    colors.push(color);
  }
  return {
    colors: colors.length ? colors : [...SERIES_COLORS],
    text: text ? `color.${text}` : "#1f2328",
    line: line ? `color.${line}` : "#d8dce0",
    ground: ground ? `color.${ground}` : "#ffffff",
  };
}

export function freshChart(doc: RuneDocument): Chart {
  const font = doc.dna.text.body?.font ?? Object.keys(doc.dna.font)[0];
  return newChart({ ...projectLook(doc.dna), ...(font && { font }) });
}

/** A colour the project no longer has would make the artwork invalid. */
export function mended(chart: Chart, dna: Dna): Chart {
  const ok = (c: string) => c.startsWith("#") || Boolean(dna.color[c.slice(6)]);
  const look = projectLook(dna);
  const { font, ...rest } = chart;
  return {
    ...rest,
    ...(font && dna.font[font] && { font }),
    colors: chart.colors.map((c, i) => (ok(c) ? c : (SERIES_COLORS[i % 8] as string))),
    text: ok(chart.text) ? chart.text : look.text,
    line: ok(chart.line) ? chart.line : look.line,
    ground: ok(chart.ground) ? chart.ground : look.ground,
  };
}

/** Colour fields shown: one for each series or slice, as many as there are colours for. */
export function colourNames(chart: Chart): string[] {
  const names = isRound(chart)
    ? chart.table.rows.map((r, i) => r.label || `Row ${i + 1}`)
    : chart.table.columns.slice(1).map((c, i) => c || `Series ${i + 1}`);
  return names.slice(0, CHART_LIMITS.colors);
}
export function setColour(chart: Chart, index: number, color: string): Chart {
  const colors = [...chart.colors];
  const have = colors.length;
  for (let i = have; i <= index; i++) colors.push(chart.colors[i % have] as string);
  colors[index] = color;
  return { ...chart, colors };
}

/**
 * Puts the redrawn chart in place of the old one: every copy changes, keeps its scale when the
 * proportions changed, and gets the new text alternative unless someone wrote their own.
 */
export function updateOps(store: EditorStore, old: VectorAsset, next: VectorAsset): Operation[] {
  const { doc } = store.getState();
  const ops: Operation[] = [
    { type: "asset.replace", params: { asset: { ...next, id: old.id, name: old.name } } },
  ];
  if (!next.chart || !old.chart) return ops;
  const [before, after] = [describeChart(old.chart), describeChart(next.chart)];
  const [kx, ky] = [next.viewBox[2] / old.viewBox[2], next.viewBox[3] / old.viewBox[3]];
  for (const node of nodesShowing(doc, old.id)) {
    if (!node.a11y?.label || node.a11y.label === before) {
      const a11y = { ...node.a11y, label: after };
      ops.push({ type: "node.updateA11y", params: { nodeId: node.id, a11y } });
    }
    const { width, height } = node.style.base;
    if ((kx !== 1 || ky !== 1) && typeof width === "number" && typeof height === "number") {
      ops.push(
        styleOp(store, node.id, {
          width: Math.round(width * kx),
          height: Math.round(height * ky),
        }),
      );
    }
  }
  return ops;
}

/** The source of a chart from what was typed; null for an address that cannot be one. */
export function sourceOf(typed: { name: string; url: string; date: string }): {
  source?: ChartSource;
  wrong: boolean;
} {
  const url = typed.url.trim();
  const address = url && /^https:\/\//i.test(url) && URL.canParse(url) ? new URL(url) : null;
  const name = typed.name.trim().slice(0, 200) || address?.hostname || "";
  if (!name) return { wrong: Boolean(url) };
  const made = ChartSourceSchema.safeParse({
    name,
    ...(address && { url }),
    ...(typed.date && { date: typed.date }),
  });
  return {
    ...(made.success && { source: made.data }),
    wrong: !made.success || Boolean(url && !address),
  };
}

/** How many cells differ between two tables, names included. */
export function changedCells(a: ChartTable, b: ChartTable): number {
  const cells = (t: ChartTable) => [
    t.columns as (string | number | null)[],
    ...t.rows.map((r) => [r.label, ...r.values]),
  ];
  const [x, y] = [cells(a), cells(b)];
  let count = 0;
  for (let r = 0; r < Math.max(x.length, y.length); r++) {
    const wide = Math.max(x[r]?.length ?? 0, y[r]?.length ?? 0);
    for (let c = 0; c < wide; c++) if (x[r]?.[c] !== y[r]?.[c]) count++;
  }
  return count;
}

export const today = (now = new Date()): string =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");

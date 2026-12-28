/** The numbers a chart shows, worked out from its table. */
import type { Chart } from "@rune/document";
import { readNumber } from "./table.ts";

/** From where to where a mark reaches, or null for no value. */
export type Span = [from: number, to: number] | null;

export const isBar = (c: Pick<Chart, "type">) => c.type === "bar" || c.type === "stacked-bar";
export const isRound = (c: Pick<Chart, "type">) => c.type === "pie" || c.type === "donut";
export const isStacked = (c: Chart) =>
  c.type === "stacked-bar" || (c.type === "area" && Boolean(c.stack));

/** `spans[series][row]`. Stacks grow away from zero on both sides. */
export function spansOf(chart: Chart): Span[][] {
  const { rows, columns } = chart.table;
  const spans: Span[][] = columns.slice(1).map(() => []);
  const stacked = isStacked(chart);
  for (const row of rows) {
    const total = row.values.reduce<number>((sum, v) => sum + Math.abs(v ?? 0), 0);
    let [up, down] = [0, 0];
    for (const [s, value] of row.values.entries()) {
      const list = spans[s] as Span[];
      if (!stacked) {
        list.push(value === null ? null : [0, value]);
        continue;
      }
      if (value === null && chart.type !== "area") {
        list.push(null);
        continue;
      }
      const v = chart.share ? (total ? ((value ?? 0) / total) * 100 : 0) : (value ?? 0);
      const from = v < 0 ? down : up;
      if (v < 0) down += v;
      else up += v;
      list.push([from, from + v]);
    }
  }
  return spans;
}

export function rangeOf(spans: readonly Span[][], zero: boolean): [number, number] {
  let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const span of spans.flat()) {
    if (!span) continue;
    low = Math.min(low, span[1]);
    high = Math.max(high, span[1]);
  }
  if (low > high) return [0, 1];
  // Lines may leave zero out only when they would otherwise be nearly flat.
  const flat = high - low < Math.max(Math.abs(low), Math.abs(high)) / 6;
  if (zero || !flat) return [Math.min(0, low), Math.max(0, high)];
  return [low, high];
}

export const MAX_SLICES = 12;
export interface Slice {
  name: string;
  value: number;
  /** Colour and pattern, fixed by the place in the table. */
  index: number;
  share: number;
}

/** Slices of the first series. What is over twelve comes together as the last one. */
export function slicesOf(chart: Chart): Slice[] {
  const all = chart.table.rows.flatMap((r, index) => {
    const value = r.values[0] ?? 0;
    return value > 0 ? [{ name: r.label || `Row ${index + 1}`, value, index }] : [];
  });
  const total = all.reduce((sum, s) => sum + s.value, 0);
  const shown = all.slice(0, all.length > MAX_SLICES ? MAX_SLICES - 1 : MAX_SLICES);
  const rest = all.slice(shown.length);
  if (rest.length) {
    const value = rest.reduce((sum, s) => sum + s.value, 0);
    shown.push({ name: "Other", value, index: MAX_SLICES - 1 });
  }
  return shown.map((s) => ({ ...s, share: s.value / total }));
}

export const acrossOf = (chart: Chart) => chart.table.rows.map((r) => readNumber(r.label));
export const seriesNames = (chart: Chart) =>
  chart.table.columns
    .slice(1)
    .map((name, index) => ({ name: name || `Series ${index + 1}`, index }));

/** Which chart fits a table, from what its rows and numbers are. */
import type { Chart, ChartTable } from "@rune/document";
import { readNumber } from "./table.ts";

export interface Fit {
  set: Partial<Chart> & Pick<Chart, "type">;
  /** Why, in a few words. */
  why: string;
}

const MONTHS =
  /^(jan|feb|mar|apr|may|mai|jun|jul|aug|sep|sept|okt|oct|nov|dec|dez)[a-zäé]*\.?(\s*'?\d{2,4})?$/i;
const PARTS =
  /^(q[1-4]|h[12]|(week|day|month|year|woche|tag|monat|jahr|kw|w)\s*\d+)([\s/-]*'?\d{2,4})?$/i;
const DATE =
  /^(\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|(\d{4}\s*)?q[1-4](\s*\d{4})?)$/i;
const isYear = (s: string) => /^(1[5-9]|20|21)\d\d$/.test(s.trim());
const isTime = (s: string) =>
  isYear(s) || MONTHS.test(s.trim()) || PARTS.test(s.trim()) || DATE.test(s.trim());

export function suggestChart(table: ChartTable): Fit {
  const labels = table.rows.map((r) => r.label.trim());
  const values = table.rows.flatMap((r) => r.values).filter((v) => v !== null);
  const [rows, series] = [table.rows.length, table.columns.length - 1];
  const plain: Fit = { set: { type: "bar", horizontal: false }, why: "to compare amounts" };
  if (rows === 0 || values.length === 0) return plain;
  const legend = series > 1 ? ("top" as const) : ("none" as const);
  const positive = values.every((v) => v >= 0);
  const filled = labels.filter(Boolean);
  const times = filled.length === rows && filled.every(isTime);

  const across = labels.map(readNumber);
  if (!times && rows >= 4 && across.every((v) => v !== null)) {
    // Even steps, such as 1, 2, 3, are places in a row; uneven ones are measurements.
    const x = across as number[];
    const step = (x[1] as number) - (x[0] as number);
    const even = step > 0 && x.every((v, i) => Math.abs(v - (x[0] as number) - i * step) < 1e-9);
    return even
      ? { set: { type: "line", legend: series > 1 ? "beside" : "none" }, why: "to follow a course" }
      : { set: { type: "scatter", legend }, why: "to see how two amounts go together" };
  }
  const near = (sum: number, whole: number) => Math.abs(sum - whole) <= whole * 0.011;
  const sums = table.rows.map((r) => r.values.reduce<number>((a, v) => a + (v ?? 0), 0));
  if (times) {
    const enough = rows >= 5;
    if (series > 1 && positive && sums.every((s) => near(s, 100) || near(s, 1))) {
      return {
        set: enough
          ? { type: "area", stack: true, share: true, legend: "beside" }
          : { type: "stacked-bar", share: true, legend: "top" },
        why: "to follow shares of a whole",
      };
    }
    if (enough) {
      const names = series > 1 && series <= 6 ? "beside" : legend;
      return { set: { type: "line", legend: names }, why: "to follow a course in time" };
    }
    return { set: { type: "bar", horizontal: false, legend }, why: "to compare a few moments" };
  }
  if (series === 1 && positive && rows >= 2 && rows <= 6) {
    const total = values.reduce((a, v) => a + v, 0);
    if (near(total, 100) || near(total, 1)) {
      return { set: { type: "donut", legend: "beside" }, why: "to show parts of a whole" };
    }
  }
  const words = Math.max(...labels.map((l) => l.length));
  const horizontal = rows > 7 || words > 12 || words * rows > 70;
  if (series > 1 && positive && sums.every((s) => near(s, 100) || near(s, 1))) {
    return {
      set: { type: "stacked-bar", share: true, horizontal, legend },
      why: "to compare shares of a whole",
    };
  }
  return { set: { type: "bar", horizontal, legend }, why: plain.why };
}

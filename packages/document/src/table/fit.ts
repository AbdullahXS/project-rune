/**
 * Column widths that make a table low. Sharing the width by the longest text, as browsers do,
 * gives too much to a column with one long cell. Here the words of every row count: width moves
 * from column to column for as long as the whole table gets lower.
 */
import type { Table } from "../schema/table.ts";
import { cellOwners } from "./edit.ts";

export interface FitOptions {
  /** Width of the table, in the same unit as `measure`. */
  width: number;
  /** Width of a piece of text on one line. */
  measure(text: string): number;
}

/** Cells looked at per column. More would not change the answer, only the time. */
const SAMPLE = 400;

interface Cell {
  row: number;
  /** Width of each word, and of a space. */
  words: number[];
  all: number;
}

export function fitColumns(table: Table, { width, measure }: FitOptions): number[] {
  const count = table.columns.length;
  const padding = table.padding.x * 2;
  const space = Math.max(0.01, measure("n n") - measure("nn"));
  const step = Math.max(1, Math.ceil(table.rows.length / SAMPLE));
  const owners = cellOwners(table);
  const known = new Map<string, number>();
  const wordWidth = (word: string) => {
    let w = known.get(word);
    if (w === undefined) {
      w = measure(word);
      known.set(word, w);
    }
    return w;
  };
  const columns: Cell[][] = table.columns.map(() => []);
  let rows = 0;
  for (let r = 0; r < table.rows.length; r += step, rows++) {
    for (const [c, cell] of table.rows[r]!.cells.entries()) {
      const own = owners[r]![c]!;
      // Text over several columns does not tell how wide one of them should be.
      if (own.row !== r || own.column !== c || (cell.colSpan ?? 1) > 1) continue;
      const words = cell.text.split(/\s+/).filter(Boolean).map(wordWidth);
      if (words.length === 0) continue;
      const all = words.reduce((a, b) => a + b, 0) + space * (words.length - 1);
      columns[c]!.push({ row: r / step, words, all });
    }
  }
  const most = columns.map((cells) => Math.max(0, ...cells.map((c) => c.all)) + padding);
  const least = columns.map(
    (cells) => Math.max(0, ...cells.flatMap((c) => c.words)) + padding + 0.5,
  );
  const wanted = most.reduce((a, b) => a + b, 0);
  // With room for every cell on one line the rest is shared evenly.
  if (wanted <= width) return most.map((w) => w + (width - wanted) / count);
  const needed = least.reduce((a, b) => a + b, 0);
  if (needed >= width) return least.map((w) => (w * width) / needed);

  const lines = (cell: Cell, room: number) => {
    if (cell.all <= room) return 1;
    let used = 0;
    let n = 1;
    for (const w of cell.words) {
      if (used > 0 && used + space + w > room) {
        n++;
        used = w;
      } else used += (used > 0 ? space : 0) + w;
    }
    return n;
  };
  const heightsOf = (c: number, w: number) => {
    const out = new Uint16Array(rows).fill(1);
    for (const cell of columns[c]!) out[cell.row] = lines(cell, w - padding);
    return out;
  };
  /** Height in lines, and as a tie-break how full the columns are. */
  const heightOf = (all: readonly Uint16Array[]) => {
    let total = 0;
    let sum = 0;
    for (let r = 0; r < rows; r++) {
      let high = 1;
      for (const own of all) {
        if (own[r]! > high) high = own[r]!;
        sum += own[r]!;
      }
      total += high;
    }
    return total + sum / (rows * count * 100);
  };

  // Start in proportion to the square root of the words, the best split of plain areas.
  const areas = columns.map((cells) => Math.sqrt(cells.reduce((sum, c) => sum + c.all, 0) + 1));
  const areaSum = areas.reduce((a, b) => a + b, 0);
  const spare = width - needed;
  const widths = least.map((w, c) => w + (spare * areas[c]!) / areaSum);
  const heights = widths.map((w, c) => heightsOf(c, w));
  let best = heightOf(heights);
  for (let move = spare / 2; move > width / 400; move /= 2) {
    for (let improved = true, rounds = 0; improved && rounds < 12; rounds++) {
      improved = false;
      for (let to = 0; to < count; to++) {
        const wide = heightsOf(to, widths[to]! + move);
        for (let from = 0; from < count; from++) {
          if (from === to || widths[from]! - move < least[from]!) continue;
          const narrow = heightsOf(from, widths[from]! - move);
          const next = heightOf(
            heights.map((own, c) => (c === to ? wide : c === from ? narrow : own)),
          );
          if (next >= best - 1e-9) continue;
          best = next;
          widths[to]! += move;
          widths[from]! -= move;
          heights[to] = wide;
          heights[from] = narrow;
          improved = true;
          break;
        }
      }
    }
  }
  return widths;
}

/** Width of text by the kind of its letters, close enough to compare columns. */
export function roughWidth(text: string): number {
  let width = 0;
  for (const c of text) {
    if (/[ilj.,:;'|!]/.test(c)) width += 0.28;
    else if (/[mwMW@%]/.test(c)) width += 0.85;
    else if (/[A-Z]/.test(c)) width += 0.66;
    else if (/[ frt()[\]-]/.test(c)) width += 0.34;
    else if (c.charCodeAt(0) > 0x2e80) width += 1;
    else width += 0.54;
  }
  return width;
}

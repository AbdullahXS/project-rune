/** Reading a table out of text, and numbers out of cells the way people write them. */
import { CHART_LIMITS, type ChartTable } from "@rune/document";

const MAX_TEXT = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const MAX_COLUMNS = 256;

/** The separator that splits the first lines into the most equal columns. */
function separatorOf(text: string): string {
  const lines = text
    .slice(0, 20_000)
    .split(/\r\n|\r|\n/, 10)
    .filter(Boolean);
  let best = ",";
  let score = 0;
  for (const mark of ["\t", ";", ",", "|"]) {
    // Marks inside quotes belong to the text.
    const counts = lines.map((l) => l.replace(/"[^"]*"/g, "").split(mark).length - 1);
    const least = Math.min(...counts);
    const value = least * 10 + (counts.every((c) => c === counts[0]) ? 1 : 0);
    if (least > 0 && value > score) [best, score] = [mark, value];
  }
  return best;
}

export interface Cells {
  rows: string[][];
  /** The text held more than is read. */
  cut: boolean;
}

/**
 * Rows of a comma, semicolon, tab or bar separated text (RFC 4180 quoting). This one function is
 * the only reader the charts use, so that another with the same purpose can take its place.
 */
export function readCsv(source: string): Cells {
  let cut = source.length > MAX_TEXT;
  const text = source.slice(0, MAX_TEXT).replace(/^\uFEFF/, "");
  const mark = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    if (row.length < MAX_COLUMNS) row.push(cell);
    else cut = true;
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    if (rows.length >= MAX_ROWS) {
      cut = true;
      row = [];
      cell = "";
      break;
    }
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === mark) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) endRow();
  return { rows, cut };
}

/** "1,234.50", "1.234,5", "€ 12", "45 %", "(30)". Null when it is not a number. */
export function readNumber(source: string): number | null {
  let text = source.trim();
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text);
  text = text
    .replace(/[\s'’%()]/g, "")
    .replace(/\p{Sc}/gu, "")
    .replace(/^\+/, "")
    .replace("−", "-");
  const comma = text.lastIndexOf(",");
  const point = text.lastIndexOf(".");
  if (comma >= 0 && point >= 0) {
    text = comma > point ? text.replaceAll(".", "").replace(",", ".") : text.replaceAll(",", "");
  } else if (comma >= 0) {
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replaceAll(",", "") : text.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(text)) text = text.replaceAll(".", "");
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || Math.abs(value) > 1e15) return null;
  return negative ? -value : value;
}

export interface ReadTable {
  table: ChartTable;
  /** What was left out or could not be read, in words. */
  notes: string[];
}

/** Cells as a chart table. The first line gives the names unless it holds numbers itself. */
export function tableOf(cells: Cells): ReadTable | null {
  const width = Math.max(0, ...cells.rows.map((r) => r.length));
  if (cells.rows.length === 0) return null;
  const notes: string[] = [];
  let rows = cells.rows.map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? "").trim()));
  const first = rows[0] as string[];
  const body = rows.slice(1);
  // A year above a column is a name: the first line counts as values only without any text in it.
  const named = body.length > 0 && (first[0] === "" || first.some((c) => readNumber(c) === null));
  // One column of numbers has no names for its rows.
  if (width === 1)
    rows = rows.map((r, i) => [named && i === 0 ? "" : String(named ? i : i + 1), ...r]);
  const columns = named
    ? (rows[0] as string[])
    : (rows[0] as string[]).map((_, i) => (i ? `Series ${i}` : ""));
  let data = named ? rows.slice(1) : rows;
  const { series } = CHART_LIMITS;
  if (columns.length - 1 > series)
    notes.push(`Only the first ${series} columns of numbers are used.`);
  if (data.length > CHART_LIMITS.rows || cells.cut) {
    notes.push(`Only the first ${CHART_LIMITS.rows} rows are used.`);
    data = data.slice(0, CHART_LIMITS.rows);
  }
  let unread = 0;
  const table: ChartTable = {
    columns: columns.slice(0, series + 1).map((c, i) => c.slice(0, 80) || (i ? `Series ${i}` : "")),
    rows: data.map((r) => ({
      label: (r[0] ?? "").slice(0, 80),
      values: r.slice(1, series + 1).map((c) => {
        const value = readNumber(c);
        if (value === null && c) unread++;
        return value;
      }),
    })),
  };
  if (unread)
    notes.push(unread === 1 ? "One cell is not a number." : `${unread} cells are not numbers.`);
  return { table, notes };
}

/** The table as text for a spreadsheet. */
export function csvOf(table: ChartTable): string {
  // A cell that starts like a formula would be run by some spreadsheets.
  const quote = (s: string) => {
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return [
    table.columns.map(quote).join(","),
    ...table.rows.map((r) => [quote(r.label), ...r.values.map((v) => v ?? "")].join(",")),
  ].join("\r\n");
}

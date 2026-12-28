/**
 * Reading a table from text: comma, semicolon or tab separated, as spreadsheets save and copy it.
 * The text is untrusted, so every size is bounded before anything is kept.
 */

export interface TableLimits {
  /** Characters read; the rest is left out. */
  chars: number;
  rows: number;
  columns: number;
  /** Characters kept of one cell. */
  cell: number;
}

export const CSV_LIMITS: TableLimits = {
  chars: 5_000_000,
  rows: 5000,
  columns: 100,
  cell: 2000,
};

export interface TableText {
  /** Every row has the same number of cells. */
  rows: string[][];
  delimiter: Delimiter;
  /** Something did not fit the limits and was left out. */
  cut: boolean;
}

export const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters do not belong in a cell
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/g;

/** The separator that splits the first lines into the most even columns. */
export function guessDelimiter(text: string): Delimiter {
  let best: Delimiter = ",";
  let most = 0;
  for (const delimiter of DELIMITERS) {
    const counts: number[] = [];
    let quoted = false;
    let count = 0;
    let filled = false;
    for (let i = 0; i < Math.min(text.length, 20_000) && counts.length < 20; i++) {
      const c = text[i];
      if (c === '"') quoted = !quoted;
      else if (!quoted && c === delimiter) count++;
      else if (!quoted && c === "\n") {
        if (filled) counts.push(count);
        count = 0;
        filled = false;
        continue;
      }
      if (c !== "\r") filled = true;
    }
    if (filled) counts.push(count);
    if (counts.length === 0) continue;
    const least = Math.min(...counts);
    const even = counts.filter((n) => n === counts[0]).length / counts.length;
    const score = least * even + (counts[0]! > 0 ? 0.01 : 0);
    if (score > most) {
      most = score;
      best = delimiter;
    }
  }
  return best;
}

/**
 * RFC 4180 with the liberties real files take: any line ending, a byte order mark, quotes in the
 * middle of a cell, rows of different lengths, a missing last quote. Never throws.
 */
export function parseTable(
  source: string,
  options: { delimiter?: Delimiter | undefined; limits?: Partial<TableLimits> | undefined } = {},
): TableText {
  const limits = { ...CSV_LIMITS, ...options.limits };
  let cut = source.length > limits.chars;
  let text = cut ? source.slice(0, limits.chars) : source;
  if (text.startsWith("\ufeff")) text = text.slice(1);
  // Excel may name the separator in a first line of its own.
  const named = /^sep=([,;\t|])\r?\n/i.exec(text);
  if (named) text = text.slice(named[0].length);
  const delimiter =
    options.delimiter ?? (named?.[1] as Delimiter | undefined) ?? guessDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let columns = 0;
  const endCell = () => {
    if (row.length < limits.columns) {
      let value = cell.replace(/\r\n?/g, "\n").replace(CONTROL, "");
      if (value.length > limits.cell) {
        value = value.slice(0, limits.cell);
        cut = true;
      }
      row.push(value);
    } else if (cell) cut = true;
    cell = "";
  };
  const endRow = () => {
    endCell();
    columns = Math.max(columns, row.length);
    rows.push(row);
    row = [];
  };
  let i = 0;
  for (; i < text.length && rows.length < limits.rows; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) endCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (rows.length < limits.rows) {
    if (cell !== "" || row.length > 0) endRow();
  } else if (text.slice(i).trim()) cut = true;
  while (rows.length > 0 && rows.at(-1)!.every((value) => value === "")) rows.pop();
  columns = Math.max(0, ...rows.map((r) => r.length));
  for (const r of rows) while (r.length < columns) r.push("");
  return { rows, delimiter, cut };
}

/** True for text that a spreadsheet put on the clipboard: several cells in rows and columns. */
export function looksLikeTable(text: string): boolean {
  if (!text.includes("\t")) return false;
  const { rows } = parseTable(text.slice(0, 20_000), { delimiter: "\t" });
  return (rows[0]?.length ?? 0) > 1;
}

export function writeCsv(rows: readonly (readonly string[])[], delimiter: Delimiter = ","): string {
  const quote = (value: string) =>
    /["\r\n]/.test(value) || value.includes(delimiter) || /^\s|\s$/.test(value)
      ? `"${value.replaceAll('"', '""')}"`
      : value;
  return rows.map((row) => row.map(quote).join(delimiter)).join("\r\n");
}

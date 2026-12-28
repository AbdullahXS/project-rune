/** Pure work on tables. Every function answers with a new table; what cannot be done answers null. */
import type { RuneDocument } from "../schema/document.ts";
import { type CellLook, TABLE_LIMITS, type Table, type TableCell } from "../schema/table.ts";
import { normalizeRuns } from "../text-runs.ts";

export interface CellRange {
  row: number;
  column: number;
  rows: number;
  columns: number;
}

const blank = (): TableCell => ({ text: "" });

export function createTable(
  rows: readonly (readonly string[])[],
  dna: RuneDocument["dna"],
  options: { headerRows?: number } = {},
): Table {
  const byRole = (role: string) => Object.entries(dna.color).find(([, c]) => c.role === role)?.[0];
  const token = (role: string, fallback: string) => {
    const key = byRole(role);
    return key ? { token: `color.${key}` } : fallback;
  };
  const columns = Math.max(1, Math.min(TABLE_LIMITS.columns, rows[0]?.length ?? 1));
  const most = Math.min(TABLE_LIMITS.rows, Math.floor(TABLE_LIMITS.cells / columns));
  const kept = rows.slice(0, most);
  return {
    columns: Array.from({ length: columns }, () => ({ width: 1 })),
    rows: (kept.length > 0 ? kept : [[""]]).map((row) => ({
      cells: Array.from({ length: columns }, (_, c) => ({
        text: (row[c] ?? "").slice(0, TABLE_LIMITS.text),
      })),
    })),
    headerRows: options.headerRows ?? 1,
    padding: { x: 10, y: 6 },
    lines: "rows",
    line: { width: 1, color: token("border", "#d0d4da") },
    header: { weight: 600, fill: token("surface", "#f4f5f7") },
  };
}

/** Which cell shows at a place: itself, or the merged one that covers it. */
export function cellOwners(table: Table): { row: number; column: number }[][] {
  const height = table.rows.length;
  const width = table.columns.length;
  const owners: { row: number; column: number }[][] = table.rows.map(() => []);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (owners[row]![column]) continue;
      const cell = table.rows[row]!.cells[column];
      const own = { row, column };
      const bottom = Math.min(height, row + (cell?.rowSpan ?? 1));
      const right = Math.min(width, column + (cell?.colSpan ?? 1));
      for (let r = row; r < bottom; r++) {
        for (let c = column; c < right; c++) owners[r]![c] ??= own;
      }
    }
  }
  return owners;
}

/** Why a table does not hold together, or null when it does. */
export function tableProblem(table: Table): string | null {
  const width = table.columns.length;
  if (table.rows.length * width > TABLE_LIMITS.cells) {
    return `A table can have ${TABLE_LIMITS.cells} cells`;
  }
  if (table.rows.some((r) => r.cells.length !== width)) {
    return "Every row needs a cell for each column";
  }
  const taken = new Set<number>();
  for (const [r, row] of table.rows.entries()) {
    for (const [c, cell] of row.cells.entries()) {
      const down = cell.rowSpan ?? 1;
      const across = cell.colSpan ?? 1;
      if (cell.style !== undefined && !Object.hasOwn(table.styles ?? {}, cell.style)) {
        return `Cell style "${cell.style}" does not exist`;
      }
      if (down === 1 && across === 1) continue;
      if (r + down > table.rows.length || c + across > width) {
        return "A merged cell reaches outside the table";
      }
      const header = table.headerRows ?? 0;
      if (r < header && r + down > header) return "A merged cell cannot leave the header";
      for (let y = r; y < r + down; y++) {
        for (let x = c; x < c + across; x++) {
          const at = y * width + x;
          if (taken.has(at)) return "Merged cells overlap";
          taken.add(at);
        }
      }
    }
  }
  return null;
}

const clip = (table: Table, range: CellRange): CellRange | null => {
  const row = Math.max(0, range.row);
  const column = Math.max(0, range.column);
  const rows = Math.min(table.rows.length - row, range.rows);
  const columns = Math.min(table.columns.length - column, range.columns);
  return rows > 0 && columns > 0 ? { row, column, rows, columns } : null;
};

/** The range grown until no merged cell is cut in half. */
export function wholeCells(table: Table, range: CellRange): CellRange {
  const owners = cellOwners(table);
  let { row, column } = range;
  let bottom = range.row + range.rows;
  let right = range.column + range.columns;
  for (let grew = true; grew; ) {
    grew = false;
    for (let r = row; r < bottom; r++) {
      for (let c = column; c < right; c++) {
        const own = owners[r]?.[c];
        if (!own) continue;
        const cell = table.rows[own.row]!.cells[own.column]!;
        const end = [own.row + (cell.rowSpan ?? 1), own.column + (cell.colSpan ?? 1)] as const;
        if (own.row < row || own.column < column || end[0] > bottom || end[1] > right) {
          row = Math.min(row, own.row);
          column = Math.min(column, own.column);
          bottom = Math.max(bottom, end[0]);
          right = Math.max(right, end[1]);
          grew = true;
        }
      }
    }
  }
  return { row, column, rows: bottom - row, columns: right - column };
}

/** Changes every cell of a range that shows. */
export function mapCells(
  table: Table,
  range: CellRange,
  change: (cell: TableCell, row: number, column: number) => TableCell,
): Table {
  const at = clip(table, range);
  if (!at) return table;
  const owners = cellOwners(table);
  const wanted = new Set<string>();
  for (let r = at.row; r < at.row + at.rows; r++) {
    for (let c = at.column; c < at.column + at.columns; c++) {
      const own = owners[r]![c]!;
      wanted.add(`${own.row}:${own.column}`);
    }
  }
  return {
    ...table,
    rows: table.rows.map((row, r) =>
      row.cells.some((_, c) => wanted.has(`${r}:${c}`))
        ? {
            ...row,
            cells: row.cells.map((x, c) => (wanted.has(`${r}:${c}`) ? change(x, r, c) : x)),
          }
        : row,
    ),
  };
}

export function setCellText(cell: TableCell, text: string, runs?: TableCell["runs"]): TableCell {
  const { runs: _old, ...rest } = cell;
  const kept = text.slice(0, TABLE_LIMITS.text);
  const own = normalizeRuns(kept, runs);
  return { ...rest, text: kept, ...(own.length > 0 && { runs: own }) };
}

/** A look with values set, or taken away where they are null. */
export function patchLook(
  look: CellLook | undefined,
  patch: { [K in keyof CellLook]?: CellLook[K] | null },
): CellLook | undefined {
  const out: Record<string, unknown> = { ...look };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete out[key];
    else out[key] = value;
  }
  return Object.keys(out).length > 0 ? (out as CellLook) : undefined;
}

export function setCellLook(cell: TableCell, look: CellLook | undefined): TableCell {
  const { look: _old, ...rest } = cell;
  return look ? { ...rest, look } : rest;
}

export function mergeCells(table: Table, range: CellRange): Table | null {
  const at = clip(table, range);
  if (!at) return null;
  const { row, column, rows, columns } = wholeCells(table, at);
  if (rows * columns < 2) return null;
  const header = table.headerRows ?? 0;
  if (row < header && row + rows > header) return null;
  // The words of every cell are kept, in reading order.
  const words: string[] = [];
  for (let r = row; r < row + rows; r++) {
    for (let c = column; c < column + columns; c++) {
      const { text } = table.rows[r]!.cells[c]!;
      if (text) words.push(text);
    }
  }
  const first = table.rows[row]!.cells[column]!;
  const text = words.join("\n");
  return {
    ...table,
    rows: table.rows.map((line, r) => {
      if (r < row || r >= row + rows) return line;
      return {
        ...line,
        cells: line.cells.map((cell, c) => {
          if (c < column || c >= column + columns) return cell;
          if (r !== row || c !== column) return blank();
          const { colSpan: _c, rowSpan: _r, ...rest } = first;
          return {
            ...(first.text === text ? rest : setCellText(rest, text, first.runs)),
            ...(columns > 1 && { colSpan: columns }),
            ...(rows > 1 && { rowSpan: rows }),
          };
        }),
      };
    }),
  };
}

export function splitCells(table: Table, range: CellRange): Table {
  return mapCells(table, range, ({ colSpan: _c, rowSpan: _r, ...cell }) => cell);
}

/** New rows or columns before `at`. A merged cell that stands across the place grows. */
export function insertLines(
  table: Table,
  axis: "row" | "column",
  at: number,
  count = 1,
): Table | null {
  const size = axis === "row" ? table.rows.length : table.columns.length;
  if (at < 0 || at > size || count < 1) return null;
  const owners = cellOwners(table);
  const crossing = new Set<string>();
  if (at > 0 && at < size) {
    const other = axis === "row" ? table.columns.length : table.rows.length;
    for (let i = 0; i < other; i++) {
      const before = axis === "row" ? owners[at - 1]![i]! : owners[i]![at - 1]!;
      const after = axis === "row" ? owners[at]![i]! : owners[i]![at]!;
      if (before === after) crossing.add(`${before.row}:${before.column}`);
    }
  }
  const span = axis === "row" ? "rowSpan" : "colSpan";
  const grown = table.rows.map((row, r) => ({
    ...row,
    cells: row.cells.map((cell, c) =>
      crossing.has(`${r}:${c}`) ? { ...cell, [span]: (cell[span] ?? 1) + count } : cell,
    ),
  }));
  let next: Table;
  if (axis === "row") {
    // New rows look like the one they are added to.
    const like = grown[at > 0 ? at - 1 : 0]!;
    const made = Array.from({ length: count }, () => ({
      ...(like.height !== undefined && { height: like.height }),
      cells: like.cells.map((cell) => lookOnly(cell)),
    }));
    next = { ...table, rows: [...grown.slice(0, at), ...made, ...grown.slice(at)] };
    const header = table.headerRows ?? 0;
    if (at < header) next.headerRows = Math.min(10, header + count);
  } else {
    const like = at > 0 ? at - 1 : 0;
    const width = table.columns[like]!.width;
    next = {
      ...table,
      columns: [
        ...table.columns.slice(0, at),
        ...Array.from({ length: count }, () => ({ width })),
        ...table.columns.slice(at),
      ],
      rows: grown.map((row) => ({
        ...row,
        cells: [
          ...row.cells.slice(0, at),
          ...Array.from({ length: count }, () => lookOnly(row.cells[like]!)),
          ...row.cells.slice(at),
        ],
      })),
    };
  }
  const { rows, columns, cells } = TABLE_LIMITS;
  return next.rows.length > rows ||
    next.columns.length > columns ||
    next.rows.length * next.columns.length > cells
    ? null
    : next;
}

const lookOnly = (cell: TableCell): TableCell => ({
  text: "",
  ...(cell.style !== undefined && { style: cell.style }),
  ...(cell.look && { look: cell.look }),
});

/** Takes rows or columns away. The last one stays. Merged cells shrink, and keep their words. */
export function removeLines(
  table: Table,
  axis: "row" | "column",
  at: number,
  count = 1,
): Table | null {
  const size = axis === "row" ? table.rows.length : table.columns.length;
  const end = Math.min(size, at + count);
  if (at < 0 || end <= at || end - at >= size) return null;
  const gone = (i: number) => i >= at && i < end;
  const span = axis === "row" ? "rowSpan" : "colSpan";
  const cells = table.rows.map((row) => row.cells.map((cell) => ({ ...cell })));
  for (const [r, row] of table.rows.entries()) {
    for (const [c, cell] of row.cells.entries()) {
      const length = cell[span] ?? 1;
      if (length === 1) continue;
      const from = axis === "row" ? r : c;
      let left = 0;
      let first = -1;
      for (let i = from; i < from + length; i++) {
        if (gone(i)) continue;
        if (first < 0) first = i;
        left++;
      }
      if (left === 0) continue;
      const { [span]: _span, ...rest } = cell;
      const kept: TableCell = { ...rest, ...(left > 1 && { [span]: left }) };
      cells[r]![c] = blank();
      if (axis === "row") cells[first]![c] = kept;
      else cells[r]![first] = kept;
    }
  }
  const header = table.headerRows ?? 0;
  if (axis === "row") {
    const lost = Array.from({ length: header }, (_, i) => i).filter(gone).length;
    return {
      ...table,
      rows: table.rows.map((row, r) => ({ ...row, cells: cells[r]! })).filter((_, r) => !gone(r)),
      ...(table.headerRows !== undefined && { headerRows: header - lost }),
    };
  }
  return {
    ...table,
    columns: table.columns.filter((_, c) => !gone(c)),
    rows: table.rows.map((row, r) => ({ ...row, cells: cells[r]!.filter((_, c) => !gone(c)) })),
  };
}

/** Puts a block of texts into the table from one cell on. The table grows when they reach out. */
export function pasteCells(
  table: Table,
  row: number,
  column: number,
  block: readonly (readonly string[])[],
): Table {
  const { rows: maxRows, columns: maxColumns, cells: maxCells } = TABLE_LIMITS;
  const wide = Math.max(0, ...block.map((r) => r.length));
  let next = table;
  const columns = Math.min(maxColumns, column + wide) - next.columns.length;
  if (columns > 0) next = insertLines(next, "column", next.columns.length, columns) ?? next;
  const most = Math.min(maxRows, Math.floor(maxCells / next.columns.length));
  const rows = Math.min(most, row + block.length) - next.rows.length;
  if (rows > 0) next = insertLines(next, "row", next.rows.length, rows) ?? next;
  return {
    ...next,
    rows: next.rows.map((line, r) => {
      const words = block[r - row];
      if (r < row || !words) return line;
      return {
        ...line,
        cells: line.cells.map((cell, c) =>
          c >= column && c - column < words.length ? setCellText(cell, words[c - column]!) : cell,
        ),
      };
    }),
  };
}

/** The texts of a range, for a spreadsheet or a chart. */
export function tableTexts(table: Table, range?: CellRange): string[][] {
  const at = clip(
    table,
    range ?? { row: 0, column: 0, rows: table.rows.length, columns: table.columns.length },
  );
  if (!at) return [];
  return table.rows
    .slice(at.row, at.row + at.rows)
    .map((r) => r.cells.slice(at.column, at.column + at.columns).map((c) => c.text));
}

/** Everything that decides how one cell looks, from the weakest to the strongest. */
export function lookOfCell(table: Table, row: number, column: number): CellLook {
  const cell = table.rows[row]?.cells[column];
  const headerRows = table.headerRows ?? 0;
  const heads = row < headerRows || (table.headerColumn === true && column === 0);
  const named = cell?.style === undefined ? undefined : table.styles?.[cell.style]?.look;
  return {
    ...table.body,
    ...(table.stripe && row >= headerRows && (row - headerRows) % 2 === 1
      ? { fill: table.stripe }
      : {}),
    ...(heads ? table.header : {}),
    ...named,
    ...cell?.look,
  };
}

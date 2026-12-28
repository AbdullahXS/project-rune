/** Moving through the cells of a table. Merged cells count as one. */
import { type CellRange, cellOwners, type Table, wholeCells } from "@rune/document";
import type { CellSelection } from "./state.ts";

export function selectCells(
  table: Table,
  nodeId: string,
  anchor: { row: number; column: number },
  to: { row: number; column: number } = anchor,
): CellSelection {
  const row = Math.min(anchor.row, to.row);
  const column = Math.min(anchor.column, to.column);
  const range: CellRange = wholeCells(table, {
    row,
    column,
    rows: Math.abs(anchor.row - to.row) + 1,
    columns: Math.abs(anchor.column - to.column) + 1,
  });
  return { nodeId, anchor, ...range };
}

export const allCells = (table: Table, nodeId: string): CellSelection =>
  selectCells(
    table,
    nodeId,
    { row: 0, column: 0 },
    { row: table.rows.length - 1, column: table.columns.length - 1 },
  );

const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/** Where an arrow key leads, or null for other keys. With Shift the range grows instead. */
export function arrowTo(
  table: Table,
  cells: CellSelection,
  key: string,
  extend: boolean,
): CellSelection | null {
  const step = ARROWS[key];
  if (!step) return null;
  const last = { row: table.rows.length - 1, column: table.columns.length - 1 };
  const clamp = (at: number, most: number) => Math.max(0, Math.min(most, at));
  const { anchor } = cells;
  const bottom = cells.row + cells.rows - 1;
  const right = cells.column + cells.columns - 1;
  if (extend) {
    // The end that moves is the one across from the anchor.
    const end = {
      row: cells.row < anchor.row ? cells.row : bottom,
      column: cells.column < anchor.column ? cells.column : right,
    };
    return selectCells(table, cells.nodeId, anchor, {
      row: clamp(end.row + step[0], last.row),
      column: clamp(end.column + step[1], last.column),
    });
  }
  const to = {
    row: clamp(step[0] < 0 ? cells.row - 1 : step[0] > 0 ? bottom + 1 : anchor.row, last.row),
    column: clamp(
      step[1] < 0 ? cells.column - 1 : step[1] > 0 ? right + 1 : anchor.column,
      last.column,
    ),
  };
  const own = cellOwners(table)[to.row]![to.column]!;
  return selectCells(table, cells.nodeId, own);
}

/** The next or previous cell in reading order; null after the last and before the first. */
export function tabTo(table: Table, cells: CellSelection, back: boolean): CellSelection | null {
  const owners = cellOwners(table);
  const width = table.columns.length;
  const { row, column } = owners[cells.anchor.row]![cells.anchor.column]!;
  const step = back ? -1 : 1;
  for (let i = row * width + column + step; i >= 0 && i < width * table.rows.length; i += step) {
    const at = { row: Math.floor(i / width), column: i % width };
    const own = owners[at.row]![at.column]!;
    if (own.row === at.row && own.column === at.column)
      return selectCells(table, cells.nodeId, own);
  }
  return null;
}

/** A1, B2: how a cell is called out loud. */
export function cellName(row: number, column: number): string {
  let letters = "";
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${letters}${row + 1}`;
}

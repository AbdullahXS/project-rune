/** The table behind a chart. Cells take what is typed or pasted; several cells spread out. */
import { readCsv, readNumber } from "@rune/charts";
import { CHART_LIMITS, type ChartTable } from "@rune/document";
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { numberKeys } from "../../touch/media.ts";

/** Row and column of a cell; row -1 is the line of names, column 0 the names of the rows. */
type Spot = { row: number; column: number };

const grown = (table: ChartTable, rows: number, columns: number): ChartTable => {
  const wide = Math.min(CHART_LIMITS.series + 1, Math.max(columns, table.columns.length));
  const tall = Math.min(CHART_LIMITS.rows, Math.max(rows, table.rows.length));
  return {
    columns: Array.from({ length: wide }, (_, i) => table.columns[i] ?? `Series ${i}`),
    rows: Array.from({ length: tall }, (_, i) => ({
      label: table.rows[i]?.label ?? "",
      values: Array.from({ length: wide - 1 }, (_, k) => table.rows[i]?.values[k] ?? null),
    })),
  };
};

export function withCell(table: ChartTable, { row, column }: Spot, text: string): ChartTable {
  if (row < 0) {
    return {
      ...table,
      columns: table.columns.map((c, i) => (i === column ? text.slice(0, 80) : c)),
    };
  }
  return {
    ...table,
    rows: table.rows.map((r, i) => {
      if (i !== row) return r;
      if (column === 0) return { ...r, label: text.slice(0, 80) };
      return {
        ...r,
        values: r.values.map((v, k) => (k === column - 1 ? readNumber(text) : v)),
      };
    }),
  };
}

/** Pasted cells from `spot` on; the table grows to take them, up to its limits. */
export function withCells(table: ChartTable, spot: Spot, cells: string[][]): ChartTable {
  const wide = Math.max(...cells.map((r) => r.length));
  let next = grown(table, spot.row + cells.length, spot.column + wide);
  cells.forEach((line, i) => {
    line.forEach((text, k) => {
      next = withCell(next, { row: spot.row + i, column: spot.column + k }, text.trim());
    });
  });
  return next;
}

export const withRow = (table: ChartTable) => grown(table, table.rows.length + 1, 0);
export const withColumn = (table: ChartTable) => grown(table, 0, table.columns.length + 1);
export const lessRow = (table: ChartTable, row: number): ChartTable => ({
  ...table,
  rows: table.rows.filter((_, i) => i !== row),
});
export const lessColumn = (table: ChartTable, column: number): ChartTable => ({
  columns: table.columns.filter((_, i) => i !== column),
  rows: table.rows.map((r) => ({ ...r, values: r.values.filter((_, i) => i !== column - 1) })),
});

function Cell({
  label,
  value,
  number,
  spot,
  onText,
  onSpread,
  onSpot,
}: {
  label: string;
  value: string;
  number?: boolean;
  spot: Spot;
  onText: (spot: Spot, text: string) => void;
  onSpread: (spot: Spot, cells: string[][]) => void;
  onSpot: (spot: Spot) => void;
}) {
  // What is being typed stays as typed; the table holds the number.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const paste = (e: ClipboardEvent) => {
    const got = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(got.trim())) return;
    e.preventDefault();
    setDraft(null);
    onSpread(spot, readCsv(got).rows);
  };
  return (
    <input
      aria-label={label}
      data-cell={`${spot.row}:${spot.column}`}
      inputMode={number ? numberKeys(() => true) : "text"}
      value={text}
      maxLength={number ? 40 : 80}
      aria-invalid={number && text.trim() !== "" && readNumber(text) === null}
      onChange={(e) => {
        setDraft(e.target.value);
        onText(spot, e.target.value);
      }}
      onFocus={(e) => {
        onSpot(spot);
        e.target.select();
      }}
      onBlur={() => setDraft(null)}
      onPaste={paste}
    />
  );
}

export function DataGrid({
  table,
  across,
  onChange,
  onSpot,
}: {
  table: ChartTable;
  /** The first column holds numbers, as in a chart of dots. */
  across: boolean;
  onChange: (table: ChartTable) => void;
  onSpot: (spot: Spot) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(table);
  useEffect(() => {
    latest.current = table;
  }, [table]);
  const send = (next: ChartTable) => {
    latest.current = next;
    onChange(next);
  };
  const shared = {
    onText: (spot: Spot, text: string) => send(withCell(latest.current, spot, text)),
    onSpread: (spot: Spot, cells: string[][]) => send(withCells(latest.current, spot, cells)),
    onSpot,
  };
  const move = (e: KeyboardEvent) => {
    const down = e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey);
    const up = e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey);
    const [row, column] = ((e.target as HTMLElement).dataset.cell ?? "").split(":").map(Number);
    if (!(down || up) || row === undefined || column === undefined) return;
    e.preventDefault();
    const next = row + (down ? 1 : -1);
    box.current?.querySelector<HTMLInputElement>(`[data-cell="${next}:${column}"]`)?.focus();
  };
  const name = (i: number) => table.columns[i] || `Column ${i + 1}`;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys between the fields inside
    <div className="st-grid" ref={box} onKeyDown={move}>
      <table aria-label="Data">
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the place is the identity of a column
              <th key={i} scope="col">
                <Cell
                  {...shared}
                  label={i ? `Name of series ${i}` : across ? "Name across" : "Name of the rows"}
                  value={c}
                  spot={{ row: -1, column: i }}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the place is the identity of a row
            <tr key={i}>
              <th scope="row">
                <Cell
                  {...shared}
                  label={`Row ${i + 1} name`}
                  value={r.label}
                  spot={{ row: i, column: 0 }}
                />
              </th>
              {r.values.map((v, k) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the place is the identity of a cell
                <td key={k}>
                  <Cell
                    {...shared}
                    number
                    label={`${name(k + 1)}, ${r.label || `row ${i + 1}`}`}
                    value={v === null ? "" : String(v)}
                    spot={{ row: i, column: k + 1 }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

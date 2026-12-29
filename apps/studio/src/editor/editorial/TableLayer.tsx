/**
 * The cells of a table on the canvas: choose, type, paste, and drag the lines between columns. One
 * text field holds the keyboard the whole time, so typing, input methods and the clipboard work.
 */
import {
  type CellRange,
  insertLines,
  looksLikeTable,
  mapCells,
  normalizeRuns,
  parseTable,
  pasteCells,
  setCellText,
  spliceText,
  type Table,
  type TableCell,
  tableTexts,
  textSegments,
  writeCsv,
} from "@rune/document";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shownDoc } from "../../store/editor-store.ts";
import { elementRect, nodeElement } from "../canvas/dom.ts";
import { drag } from "../canvas/pointer.ts";
import type { Rect } from "../geometry/rect.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { allCells, arrowTo, cellName, selectCells, tabTo } from "./cell-keys.ts";
import { setTable } from "./commands.ts";
import type { LayerProps } from "./EditorialLayer.tsx";
import { type CellSelection, editorialState, tableOf, useEditorial } from "./state.ts";
import { usePlace } from "./use-place.ts";

interface Place {
  table: Rect;
  cells: { row: number; column: number; rect: Rect; text: Record<string, string> }[];
}

/** Keeps the formatting of the words that did not change. */
export function retype(cell: TableCell, text: string): TableCell {
  const old = cell.text;
  if (!cell.runs?.length || old === text) return setCellText(cell, text, cell.runs);
  let from = 0;
  while (from < old.length && old[from] === text[from]) from++;
  let end = 0;
  while (
    end < Math.min(old.length, text.length) - from &&
    old[old.length - 1 - end] === text[text.length - 1 - end]
  ) {
    end++;
  }
  const next = spliceText(
    old,
    cell.runs,
    from,
    old.length - end,
    textSegments(text.slice(from, text.length - end), undefined),
  );
  return setCellText(cell, next.text, normalizeRuns(next.text, next.runs));
}

/** What is behind a cell, so that the words of the page do not show through the field. */
function ground(cell: Element, frame: Document): string {
  for (let el: Element | null = cell; el; el = el.parentElement) {
    const { backgroundColor } = frame.defaultView!.getComputedStyle(el);
    if (!/^rgba\(.*, 0\)$|^transparent$/.test(backgroundColor)) return backgroundColor;
  }
  return "#fff";
}

const LOOK = ["font", "color", "letterSpacing", "textAlign", "padding", "lineHeight"] as const;

export function TableLayer({ scale, frame }: LayerProps) {
  const store = useEditorStore();
  const cells = useEditorial((s) => s.cells) as CellSelection;
  const shownId = useEditor((s) => s.selection) ?? cells.nodeId;
  const table = useEditor((s) => tableOf(shownDoc(s), cells.nodeId));
  const [draft, setDraft] = useState<string | null>(null);
  const [line, setLine] = useState<number | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const place = usePlace<Place | null>(
    frame,
    (frame) => {
      const host = nodeElement(frame, shownId);
      const el = host?.querySelector("table");
      if (!el) return null;
      return {
        table: elementRect(el),
        cells: [...el.querySelectorAll<HTMLElement>("[data-cell]")].map((cell) => {
          const [row = 0, column = 0] = cell.dataset.cell!.split(":").map(Number);
          const active = row === cells.anchor.row && column === cells.anchor.column;
          const css = active ? frame.defaultView!.getComputedStyle(cell) : null;
          return {
            row,
            column,
            rect: elementRect(cell),
            text: css
              ? {
                  ...Object.fromEntries(LOOK.map((key) => [key, css[key]])),
                  backgroundColor: ground(cell, frame),
                }
              : {},
          };
        }),
      };
    },
    [shownId, cells],
  );

  const choose = (next: CellSelection | null) => {
    setDraft(null);
    editorialState(store).setState({ cells: next });
  };
  const { row, column } = cells.anchor;
  const cell = table?.rows[row]?.cells[column];
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new cell takes the keyboard
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), [cells, place === null]);
  // Rows or columns may have gone with an undo.
  useEffect(() => {
    if (table && !cell) editorialState(store).setState({ cells: null });
  }, [table, cell, store]);
  const typed = useRef<string | null>(null);
  typed.current = draft;

  if (!table || !place || !cell) return null;
  const range: CellRange = cells;
  const only: CellRange = { row, column, rows: 1, columns: 1 };

  const store_ = (next: Table, label: string, group?: string) =>
    setTable(store, cells.nodeId, next, label, group);
  /** The table with what is being typed, stored when it differs. */
  const keep = (): Table => {
    if (typed.current === null || typed.current === cell.text) return table;
    const text = typed.current;
    const next = mapCells(table, only, (c) => retype(c, text));
    typed.current = null;
    return store_(next, "Edit cell") ? next : table;
  };
  const go = (next: CellSelection | null) => {
    keep();
    choose(next ?? selectCells(table, cells.nodeId, { row, column }));
  };

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    const { key } = e;
    const mod = e.ctrlKey || e.metaKey;
    const use = () => e.preventDefault();
    if (key === "Tab") {
      use();
      const next = tabTo(table, cells, e.shiftKey);
      if (next || e.shiftKey) return go(next);
      const grown = insertLines(keep(), "row", table.rows.length);
      if (grown && store_(grown, "Add row")) {
        choose(selectCells(grown, cells.nodeId, { row: table.rows.length, column: 0 }));
      }
      return;
    }
    if (draft !== null) {
      if (key === "Escape") {
        use();
        setDraft(null);
      } else if (key === "Enter" && !e.shiftKey && !e.altKey) {
        use();
        go(arrowTo(table, cells, "ArrowDown", false));
      }
      return;
    }
    if (key === "Escape") {
      use();
      return choose(null);
    }
    if (mod && !e.altKey) {
      const letter = key.toLowerCase();
      if (letter === "a") {
        use();
        choose(allCells(table, cells.nodeId));
      } else if (letter === "z" || letter === "y") {
        use();
        if (letter === "y" || e.shiftKey) store.getState().redo();
        else store.getState().undo();
      }
      return;
    }
    const next = arrowTo(table, cells, key, e.shiftKey);
    if (next) {
      use();
      choose(next);
    } else if (key === "Enter" || key === "F2") {
      use();
      setDraft(cell.text);
      requestAnimationFrame(() => field.current?.select());
    } else if (key === "Delete" || key === "Backspace") {
      use();
      store_(
        mapCells(table, range, (c) => setCellText(c, "")),
        "Clear cells",
      );
    }
  };

  const at = (e: React.PointerEvent | PointerEvent, box: DOMRect) => ({
    x: place.table.x + (e.clientX - box.left) / scale,
    y: place.table.y + (e.clientY - box.top) / scale,
  });
  const hit = (p: { x: number; y: number }) =>
    place.cells.find(
      ({ rect }) =>
        p.x >= rect.x && p.x < rect.x + rect.w && p.y >= rect.y && p.y < rect.y + rect.h,
    );
  const inside = (c: { row: number; column: number }) =>
    c.row >= range.row &&
    c.row < range.row + range.rows &&
    c.column >= range.column &&
    c.column < range.column + range.columns;

  // Where the columns meet, from their shares of the width.
  const total = table.columns.reduce((sum, c) => sum + c.width, 0);
  const edges = table.columns.reduce<number[]>((out, c) => {
    out.push((out.at(-1) ?? 0) + (c.width / total) * place.table.w);
    return out;
  }, []);
  const resize = (index: number, dx: number) => {
    const px = table.columns.map((c) => (c.width / total) * place.table.w);
    const move = Math.max(12 - px[index]!, Math.min(px[index + 1]! - 12, dx));
    return { move, px };
  };
  const setEdge = (index: number, dx: number, group?: string) => {
    const { move, px } = resize(index, dx);
    px[index]! += move;
    px[index + 1]! -= move;
    store_(
      { ...table, columns: px.map((w) => ({ width: Math.max(0.01, Math.round(w * 100) / 100) })) },
      "Column width",
      group,
    );
  };

  const active = place.cells.find((c) => c.row === row && c.column === column);
  return (
    <div
      className="table-layer"
      data-testid="table-cells"
      style={{
        left: place.table.x,
        top: place.table.y,
        width: place.table.w,
        height: place.table.h,
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (e.target === field.current && draft !== null) return;
        e.preventDefault();
        const box = e.currentTarget.getBoundingClientRect();
        const from = hit(at(e, box));
        if (!from) return;
        const start = e.shiftKey ? cells.anchor : from;
        const target = e.currentTarget;
        const same = from.row === row && from.column === column;
        go(selectCells(table, cells.nodeId, start, from));
        target.setPointerCapture(e.pointerId);
        const move = (event: PointerEvent) => {
          const to = hit(at(event, box));
          if (to) {
            editorialState(store).setState({ cells: selectCells(table, cells.nodeId, start, to) });
          }
        };
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
          target.removeEventListener("pointercancel", up);
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
        target.addEventListener("pointercancel", up);
        if (same && e.detail > 1) {
          setDraft(cell.text);
          requestAnimationFrame(() => field.current?.focus());
        }
      }}
    >
      {place.cells.map((c) =>
        inside(c) ? (
          <div
            key={`${c.row}:${c.column}`}
            className="table-cell-on"
            style={{
              left: c.rect.x - place.table.x,
              top: c.rect.y - place.table.y,
              width: c.rect.w,
              height: c.rect.h,
            }}
          />
        ) : null,
      )}
      <textarea
        ref={field}
        className="table-field"
        data-editing={draft !== null ? "" : undefined}
        aria-label={`Cell ${cellName(row, column)}`}
        spellCheck={false}
        maxLength={2000}
        value={draft ?? ""}
        style={{
          ...(active && {
            left: active.rect.x - place.table.x,
            top: active.rect.y - place.table.y,
            width: active.rect.w,
            minHeight: active.rect.h,
            height: active.rect.h,
            ...active.text,
          }),
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onKeyUp={(e) => e.stopPropagation()}
        onBlur={() => {
          keep();
          setDraft(null);
        }}
        onCopy={(e) => {
          e.stopPropagation();
          if (draft !== null) return;
          e.preventDefault();
          e.clipboardData.setData("text/plain", writeCsv(tableTexts(table, range), "\t"));
        }}
        onCut={(e) => {
          e.stopPropagation();
          if (draft !== null) return;
          e.preventDefault();
          e.clipboardData.setData("text/plain", writeCsv(tableTexts(table, range), "\t"));
          store_(
            mapCells(table, range, (c) => setCellText(c, "")),
            "Cut cells",
          );
        }}
        onPaste={(e) => {
          e.stopPropagation();
          const text = e.clipboardData.getData("text/plain");
          if (draft !== null && !looksLikeTable(text)) return;
          e.preventDefault();
          const { rows } = parseTable(text, { delimiter: "\t" });
          if (rows.length === 0) return;
          const one = rows.length === 1 && rows[0]!.length === 1;
          const next = one
            ? mapCells(table, range, (c) => setCellText(c, rows[0]![0]!))
            : pasteCells(table, range.row, range.column, rows);
          setDraft(null);
          if (store_(next, "Paste cells") && !one) {
            choose(
              selectCells(next, cells.nodeId, range, {
                row: Math.min(next.rows.length, range.row + rows.length) - 1,
                column: Math.min(next.columns.length, range.column + rows[0]!.length) - 1,
              }),
            );
          }
        }}
      />
      {edges.slice(0, -1).map((x, i) => (
        // biome-ignore lint/a11y/useSemanticElements: a line that is dragged, not a rule in a text
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: columns have no other name
          key={i}
          role="separator"
          aria-orientation="vertical"
          aria-label={`Width of column ${cellName(0, i).replace("1", "")}`}
          aria-valuenow={Math.round(edges[i]! - (edges[i - 1] ?? 0))}
          aria-valuemin={12}
          tabIndex={0}
          className="table-edge"
          data-on={line === i ? "" : undefined}
          style={{ left: x }}
          onKeyDown={(e) => {
            const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
            if (!dir) return;
            e.preventDefault();
            e.stopPropagation();
            setEdge(i, dir * (e.shiftKey ? 10 : 1), `edge${i}`);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const el = e.currentTarget;
            let moved = 0;
            setLine(i);
            const end = () => {
              setLine(null);
              el.style.transform = "";
            };
            drag(e, {
              move(dx) {
                moved = resize(i, dx / scale).move;
                el.style.transform = `translateX(${moved}px)`;
              },
              end() {
                end();
                if (moved) setEdge(i, moved);
              },
              cancel: end,
            });
          }}
        />
      ))}
    </div>
  );
}

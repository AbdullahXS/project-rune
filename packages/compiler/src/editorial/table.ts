/** Turns the table a frame holds into elements that HTML, SVG and PDF already know how to draw. */
import {
  type CellLook,
  cellOwners,
  lookOfCell,
  type RuneNode,
  type StyleProps,
  type Table,
} from "@rune/document";
import type { Made } from "./made.ts";

export interface TablePart {
  /** Body rows to show, as positions in the table. Header rows come first every time. */
  from: number;
  to: number;
}

type NodeOf<T extends RuneNode["type"]> = Extract<RuneNode, { type: T }>;

export function generated<T extends "frame" | "text">(
  type: T,
  id: string,
  parentId: string,
  props: NodeOf<T>["props"],
  style: StyleProps,
  made: Omit<Made, "generated"> = {},
  children: string[] = [],
): RuneNode {
  return {
    id,
    type,
    parentId,
    props,
    style: { base: style },
    children,
    made: { generated: true, ...made },
  } as unknown as RuneNode;
}

/** Rows that can begin on a new page: no merged cell stands across their upper edge. */
export function breakRows(table: Table): boolean[] {
  const owners = cellOwners(table);
  return table.rows.map((_, r) => r === 0 || owners[r]!.every((own) => own.row === r));
}

/** The nodes of one part of a table inside the frame `hostId`; the first is the table itself. */
export function tableNodes(
  table: Table,
  hostId: string,
  /** Text size of the frame in pixels, for cells that scale it. */
  size: number,
  part?: TablePart,
): RuneNode[] {
  const out: RuneNode[] = [];
  const tableId = `${hostId}t`;
  const header = Math.min(table.headerRows ?? 0, table.rows.length);
  const from = part ? Math.max(header, part.from) : header;
  const to = part?.to ?? table.rows.length;
  const shown = [
    ...Array.from({ length: header }, (_, i) => i),
    ...Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i),
  ];
  const owners = cellOwners(table);
  const total = table.columns.reduce((sum, c) => sum + c.width, 0) || 1;
  const root = generated(
    "frame",
    tableId,
    hostId,
    {},
    {},
    {
      tag: "table",
      ...(table.caption && !table.captionShown && { attrs: { "aria-label": table.caption } }),
    },
  );
  out.push(root);
  if (table.caption && table.captionShown) {
    root.children.push(`${tableId}c`);
    out.push(
      generated("text", `${tableId}c`, tableId, { text: table.caption }, {}, { tag: "caption" }),
    );
  }
  const group = generated("frame", `${tableId}g`, tableId, {}, {}, { tag: "colgroup" });
  root.children.push(group.id);
  out.push(group);
  for (const [c, column] of table.columns.entries()) {
    const id = `${group.id}${c}`;
    const width = `${Math.round((column.width / total) * 100000) / 1000}%`;
    group.children.push(id);
    out.push(generated("frame", id, group.id, {}, { width }, { tag: "col" }));
  }

  // Cells that look alike share one rule, or a long table would need a rule for each.
  const looks = new Map<string, string>();
  const bodies: { tag: "thead" | "tbody"; rows: number[] }[] = [
    { tag: "thead", rows: shown.slice(0, header) },
    { tag: "tbody", rows: shown.slice(header) },
  ];
  const lastRow = shown.at(-1);
  for (const body of bodies) {
    if (body.rows.length === 0) continue;
    const bodyId = `${tableId}${body.tag === "thead" ? "h" : "b"}`;
    const section = generated("frame", bodyId, tableId, {}, {}, { tag: body.tag });
    root.children.push(bodyId);
    out.push(section);
    for (const r of body.rows) {
      const line = table.rows[r]!;
      const rowId = `${tableId}r${r}`;
      const row = generated(
        "frame",
        rowId,
        bodyId,
        {},
        line.height === undefined ? {} : { height: line.height },
        { tag: "tr" },
      );
      section.children.push(rowId);
      out.push(row);
      for (const [c, cell] of line.cells.entries()) {
        const own = owners[r]![c]!;
        if (own.row !== r || own.column !== c) continue;
        const across = cell.colSpan ?? 1;
        const down = cell.rowSpan ?? 1;
        const look = lookOfCell(table, r, c);
        const style = cellStyle(table, look, size, {
          top: r === shown[0],
          left: c === 0,
          right: c + across === table.columns.length,
          bottom: lastRow !== undefined && r + down - 1 >= lastRow,
        });
        const key = JSON.stringify(style);
        let shared = looks.get(key);
        if (!shared) {
          shared = `r-${tableId}-${looks.size}`;
          looks.set(key, shared);
        }
        const heading = r < header ? "col" : table.headerColumn && c === 0 ? "row" : null;
        const id = `${rowId}c${c}`;
        row.children.push(id);
        out.push(
          generated(
            "text",
            id,
            rowId,
            { text: cell.text, ...(cell.runs && { runs: cell.runs }) },
            style,
            {
              tag: heading ? "th" : "td",
              look: shared,
              ...(look.vertical &&
                look.vertical !== "top" && {
                  classes: [look.vertical === "middle" ? "rvm" : "rvb"],
                }),
              attrs: {
                "data-cell": `${r}:${c}`,
                ...(across > 1 && { colspan: String(across) }),
                ...(down > 1 && { rowspan: String(down) }),
                ...(heading && {
                  scope: heading === "col" && across > 1 ? "colgroup" : heading,
                }),
              },
            },
          ),
        );
      }
    }
  }
  return out;
}

function cellStyle(
  table: Table,
  look: CellLook,
  size: number,
  at: { top: boolean; left: boolean; right: boolean; bottom: boolean },
): StyleProps {
  const { x, y } = table.padding;
  const style: Record<string, unknown> = {
    paddingTop: y,
    paddingRight: x,
    paddingBottom: y,
    paddingLeft: x,
  };
  if (look.fill) style.backgroundColor = look.fill;
  if (look.color) style.color = look.color;
  if (look.align) style.textAlign = look.align;
  if (look.weight) style.fontWeight = look.weight;
  if (look.italic !== undefined) style.fontStyle = look.italic ? "italic" : "normal";
  if (look.scale && look.scale !== 1) style.fontSize = Math.round(size * look.scale * 100) / 100;
  const { lines } = table;
  // Each line is drawn by one cell only, so that neighbours never double it.
  const sides = {
    Top: at.top && (lines === "all" || lines === "outer"),
    Left: at.left && (lines === "all" || lines === "outer"),
    Right: lines === "all" || (lines === "outer" && at.right),
    Bottom: lines === "all" || (lines === "rows" && !at.bottom) || (lines === "outer" && at.bottom),
  };
  if (table.line.width > 0) {
    for (const [side, drawn] of Object.entries(sides)) {
      if (!drawn) continue;
      style[`border${side}Width`] = table.line.width;
      style[`border${side}Style`] = table.line.style ?? "solid";
      style[`border${side}Color`] = table.line.color;
    }
  }
  return style as StyleProps;
}

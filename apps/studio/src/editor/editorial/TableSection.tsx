/** The inspector of a table: its rows and columns, and the look of the chosen cells or of all. */
import {
  type CellLook,
  type CellRange,
  insertLines,
  lookOfCell,
  mapCells,
  mergeCells,
  patchLook,
  type RuneNode,
  removeLines,
  setCellLook,
  splitCells,
  TABLE_LINES,
  type Table,
} from "@rune/document";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Bold,
  Italic,
  MoreHorizontal,
  TableCellsMerge,
  TableCellsSplit,
} from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { ColourField } from "../colour/ColourField.tsx";
import type { ColourValue } from "../colour/ColourPanel.tsx";
import {
  IconAction,
  IconChoice,
  IconToggle,
  NumberField,
  PanelSection,
  Row,
} from "../controls/index.tsx";
import { DraftField } from "../inspector/DraftField.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DirectionChoice } from "../text/Direction.tsx";
import { selectCells } from "./cell-keys.ts";
import { fitTable, setTable } from "./commands.ts";
import { Check, Choice, numberInput } from "./parts.tsx";
import {
  type CellSelection,
  editorialState,
  oneCell,
  tableHost,
  tableOf,
  useEditorial,
} from "./state.ts";

const ALIGN = [
  { id: "left" as const, label: "Left", icon: AlignLeft },
  { id: "center" as const, label: "Centre", icon: AlignCenter },
  { id: "right" as const, label: "Right", icon: AlignRight },
];
const VERTICAL = [
  { id: "top" as const, label: "Top", icon: AlignVerticalJustifyStart },
  { id: "middle" as const, label: "Middle", icon: AlignVerticalJustifyCenter },
  { id: "bottom" as const, label: "Bottom", icon: AlignVerticalJustifyEnd },
];
const LINES: Record<(typeof TABLE_LINES)[number], string> = {
  all: "All",
  rows: "Between rows",
  outer: "Outer",
  none: "None",
};
const PADDING = numberInput({ min: 0, max: 200 });
const COUNT = numberInput({ min: 0, max: 10, int: true });
const LINE = numberInput({ min: 0, max: 20 }, 0.5);
const HEIGHT = numberInput({ min: 0, max: 5000 });
const SCALE = numberInput({ min: 25, max: 800, int: true });

export default function TableSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const hostId = useEditor((s) => tableHost(s.doc, node.id));
  const table = useEditor((s) => tableOf(s.doc, hostId));
  const host = useEditor((s) => (hostId ? s.doc.nodes[hostId] : undefined));
  const cells = useEditorial((s) => s.cells);
  const [problem, setProblem] = useState<string | null>(null);
  if (!hostId || !table || !host) return null;
  const set = (next: Table, label: string, group?: string) =>
    void setTable(store, hostId, next, label, group);
  const patch = (part: Partial<Table>, label: string, group?: string) =>
    set({ ...table, ...part }, label, group);

  return (
    <>
      <PanelSection
        id="table"
        title="Table"
        actions={
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label="Table actions">
                <MoreHorizontal size={14} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem id="fit" onAction={() => fitTable(store, hostId)}>
              Fit columns to text
            </MenuItem>
            <MenuItem
              id="even"
              onAction={() =>
                patch({ columns: table.columns.map(() => ({ width: 1 })) }, "Even columns")
              }
            >
              Same width for all columns
            </MenuItem>
          </Menu>
        }
      >
        {cells ? null : (
          <Button onPress={() => editorialState(store).setState({ cells: oneCell(hostId, 0, 0) })}>
            Edit cells
          </Button>
        )}
        {/* Right to left, the first column is on the right. */}
        <Row>
          <DirectionChoice nodes={[host]} />
        </Row>
        <Row>
          <NumberField
            label="Header rows"
            prefix="Header"
            value={table.headerRows ?? 0}
            {...COUNT}
            onCommit={(v) =>
              v !== undefined &&
              v <= table.rows.length &&
              patch({ headerRows: v }, "Header rows", "header")
            }
          />
          <Check
            label="Header column"
            isOn={table.headerColumn ?? false}
            onChange={(on) => patch({ headerColumn: on }, "Header column")}
          />
        </Row>
        <Row label="Cell padding">
          <NumberField
            label="Horizontal padding"
            prefix="X"
            value={table.padding.x}
            {...PADDING}
            onCommit={(v) =>
              v !== undefined && patch({ padding: { ...table.padding, x: v } }, "Padding", "px")
            }
          />
          <NumberField
            label="Vertical padding"
            prefix="Y"
            value={table.padding.y}
            {...PADDING}
            onCommit={(v) =>
              v !== undefined && patch({ padding: { ...table.padding, y: v } }, "Padding", "py")
            }
          />
        </Row>
        <Row>
          <Choice
            label="Lines"
            value={table.lines}
            options={TABLE_LINES.map((id) => ({ id, label: LINES[id] }))}
            onChange={(lines) => patch({ lines }, "Lines")}
          />
          <div className="ed-choice">
            <span className="field-label">Line width</span>
            <NumberField
              label="Line width"
              value={table.line.width}
              {...LINE}
              onCommit={(v) =>
                v !== undefined && patch({ line: { ...table.line, width: v } }, "Line width", "lw")
              }
            />
          </div>
        </Row>
        <Row label="Line colour">
          <ColourField
            label="Line colour"
            value={table.line.color as ColourValue}
            onPick={(color) =>
              patch({ line: { ...table.line, color } } as Partial<Table>, "Line colour", "lc")
            }
            onError={setProblem}
          />
        </Row>
        <Row label="Every second row">
          <ColourField
            label="Colour of every second row"
            value={table.stripe as ColourValue | undefined}
            none
            onPick={(color) => {
              const { stripe: _stripe, ...rest } = table;
              set(
                (color === "transparent" ? rest : { ...rest, stripe: color }) as Table,
                "Row colour",
                "stripe",
              );
            }}
            onError={setProblem}
          />
        </Row>
        <DraftField
          key={`${hostId}-caption`}
          label="Caption"
          value={table.caption ?? ""}
          apply={(text) => {
            const { caption: _caption, ...rest } = table;
            set(text ? { ...rest, caption: text.slice(0, 300) } : rest, "Caption", "caption");
            return null;
          }}
        />
        {table.caption ? (
          <Check
            label="Show caption"
            isOn={table.captionShown ?? false}
            onChange={(on) => patch({ captionShown: on }, "Caption")}
          />
        ) : null}
        {problem ? (
          <p className="ct-error" role="alert">
            {problem}
          </p>
        ) : null}
      </PanelSection>
      {cells ? <Cells table={table} cells={cells} set={set} onError={setProblem} /> : null}
    </>
  );
}

/** What a style takes from a cell: its own look, not the colour its row happens to have. */
function lookFor(table: Table, { anchor }: CellSelection): CellLook {
  const cell = table.rows[anchor.row]?.cells[anchor.column];
  const own = { ...(cell?.style && table.styles?.[cell.style]?.look), ...cell?.look };
  return Object.keys(own).length > 0 ? own : lookOfCell(table, anchor.row, anchor.column);
}

function Cells({
  table,
  cells,
  set,
  onError,
}: {
  table: Table;
  cells: CellSelection;
  set: (table: Table, label: string, group?: string) => void;
  onError: (message: string | null) => void;
}) {
  const store = useEditorStore();
  const range: CellRange = cells;
  const looks: CellLook[] = [];
  let merged = false;
  mapCells(table, range, (cell, r, c) => {
    looks.push(lookOfCell(table, r, c));
    merged ||= Boolean(cell.colSpan || cell.rowSpan);
    return cell;
  });
  /** The value all chosen cells share, else null. */
  const shared = <K extends keyof CellLook>(key: K): CellLook[K] | null =>
    looks.every((l) => JSON.stringify(l[key]) === JSON.stringify(looks[0]?.[key]))
      ? looks[0]?.[key]
      : null;
  const look = (patch: Parameters<typeof patchLook>[1], label: string, group?: string) =>
    set(
      mapCells(table, range, (cell) => setCellLook(cell, patchLook(cell.look, patch))),
      label,
      group,
    );
  const lines = (axis: "row" | "column", at: number, count: number, label: string) => {
    const next = insertLines(table, axis, at, count);
    if (next) set(next, label);
  };
  const remove = (axis: "row" | "column") => {
    const next =
      axis === "row"
        ? removeLines(table, axis, range.row, range.rows)
        : removeLines(table, axis, range.column, range.columns);
    if (!next) return;
    set(next, axis === "row" ? "Delete rows" : "Delete columns");
    editorialState(store).setState({
      cells: selectCells(next, cells.nodeId, {
        row: Math.min(range.row, next.rows.length - 1),
        column: Math.min(range.column, next.columns.length - 1),
      }),
    });
  };
  const whole = selectCells(table, cells.nodeId, range);
  const canMerge =
    Boolean(mergeCells(table, range)) && (range.rows > whole.rows || range.columns > whole.columns);
  const colour = (key: "fill" | "color") => {
    const value = shared(key);
    return value === null
      ? { value: undefined, effective: "Mixed" }
      : { value: value as ColourValue | undefined };
  };
  const heights = table.rows.slice(range.row, range.row + range.rows).map((r) => r.height);
  const styles = Object.entries(table.styles ?? {});
  const names = new Set(
    table.rows
      .slice(range.row, range.row + range.rows)
      .flatMap((r) => r.cells.slice(range.column, range.column + range.columns))
      .map((c) => c.style ?? ""),
  );

  const named = names.size === 1 ? [...names][0] : undefined;
  const ownLook = Boolean(table.rows[cells.anchor.row]?.cells[cells.anchor.column]?.look);

  return (
    <PanelSection
      id="cells"
      title={looks.length === 1 ? "Cell" : `${looks.length} cells`}
      actions={
        <>
          {canMerge ? (
            <IconAction
              label="Merge cells"
              icon={TableCellsMerge}
              onPress={() => {
                const next = mergeCells(table, range);
                if (!next) return;
                set(next, "Merge cells");
                editorialState(store).setState({
                  cells: selectCells(next, cells.nodeId, range),
                });
              }}
            />
          ) : null}
          {merged ? (
            <IconAction
              label="Split cells"
              icon={TableCellsSplit}
              onPress={() => set(splitCells(table, range), "Split cells")}
            />
          ) : null}
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label="Rows and columns">
                <MoreHorizontal size={14} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem
              id="above"
              onAction={() => lines("row", range.row, range.rows, "Insert rows")}
            >
              Insert above
            </MenuItem>
            <MenuItem
              id="below"
              onAction={() => lines("row", range.row + range.rows, range.rows, "Insert rows")}
            >
              Insert below
            </MenuItem>
            <MenuItem
              id="left"
              onAction={() => lines("column", range.column, range.columns, "Insert columns")}
            >
              Insert left
            </MenuItem>
            <MenuItem
              id="right"
              onAction={() =>
                lines("column", range.column + range.columns, range.columns, "Insert columns")
              }
            >
              Insert right
            </MenuItem>
            {named && ownLook ? (
              <MenuItem
                id="style"
                onAction={() => {
                  const own = lookFor(table, cells);
                  const next: Table = {
                    ...table,
                    styles: { ...table.styles, [named]: { ...table.styles![named]!, look: own } },
                  };
                  set(
                    mapCells(next, range, (cell) => setCellLook(cell, undefined)),
                    "Update cell style",
                  );
                }}
              >
                Update cell style
              </MenuItem>
            ) : null}
            <MenuItem id="rows" onAction={() => remove("row")}>
              Delete rows
            </MenuItem>
            <MenuItem id="columns" onAction={() => remove("column")}>
              Delete columns
            </MenuItem>
          </Menu>
        </>
      }
    >
      <div className="ed-tools">
        <IconChoice
          label="Align"
          value={(shared("align") ?? null) as "left" | "center" | "right" | null}
          options={ALIGN}
          onChange={(align) => look({ align }, "Align cells")}
        />
        <IconChoice
          label="Vertical"
          value={shared("vertical") ?? null}
          options={VERTICAL}
          onChange={(vertical) => look({ vertical }, "Align cells")}
        />
        <IconToggle
          label="Bold"
          icon={Bold}
          isOn={looks.every((l) => (l.weight ?? 400) >= 600)}
          onChange={(on) => look({ weight: on ? 700 : 400 }, "Bold")}
        />
        <IconToggle
          label="Italic"
          icon={Italic}
          isOn={looks.every((l) => l.italic === true)}
          onChange={(on) => look({ italic: on }, "Italic")}
        />
      </div>
      <Row label="Fill">
        <ColourField
          label="Cell fill"
          {...colour("fill")}
          none
          onPick={(fill) => look({ fill } as Partial<CellLook>, "Cell fill", "fill")}
          onError={onError}
        />
      </Row>
      <Row label="Text colour">
        <ColourField
          label="Cell text colour"
          {...colour("color")}
          onPick={(color) => look({ color } as Partial<CellLook>, "Text colour", "color")}
          onError={onError}
        />
      </Row>
      <Row>
        <div className="ed-choice">
          <span className="field-label">Text size</span>
          <NumberField
            label="Text size"
            unit="%"
            value={shared("scale") === null ? undefined : Math.round((shared("scale") ?? 1) * 100)}
            {...(shared("scale") === null && { effective: "Mixed" })}
            {...SCALE}
            onCommit={(v) => v !== undefined && look({ scale: v / 100 }, "Text size", "scale")}
          />
        </div>
        <div className="ed-choice">
          <span className="field-label">Row height</span>
          <NumberField
            label="Least row height"
            value={heights.every((h) => h === heights[0]) ? heights[0] : undefined}
            effective="Auto"
            {...HEIGHT}
            onReset={() =>
              set(
                {
                  ...table,
                  rows: table.rows.map(({ height, ...row }, r) =>
                    (r >= range.row && r < range.row + range.rows) || height === undefined
                      ? row
                      : { ...row, height },
                  ),
                },
                "Row height",
              )
            }
            onCommit={(v) =>
              v !== undefined &&
              set(
                {
                  ...table,
                  rows: table.rows.map((row, r) =>
                    r >= range.row && r < range.row + range.rows ? { ...row, height: v } : row,
                  ),
                },
                "Row height",
                "height",
              )
            }
          />
        </div>
      </Row>
      <Row>
        <Choice
          label="Cell style"
          value={names.size === 1 ? [...names][0]! : "mixed"}
          options={[
            ...(names.size === 1 ? [] : [{ id: "mixed", label: "Mixed", disabled: true }]),
            { id: "", label: "None" },
            ...styles.map(([id, s]) => ({ id, label: s.name })),
          ]}
          onChange={(id) =>
            set(
              mapCells(table, range, ({ style: _style, ...cell }) =>
                // The named look counts, not what the cell had of its own.
                id ? { ...setCellLook(cell, undefined), style: id } : cell,
              ),
              "Cell style",
            )
          }
        />
        <div className="ed-choice">
          <span className="field-label" aria-hidden>
            &nbsp;
          </span>
          <Button
            onPress={() => {
              const used = new Set(Object.keys(table.styles ?? {}));
              let n = 1;
              while (used.has(`style${n}`)) n++;
              const own = lookFor(table, cells);
              const next: Table = {
                ...table,
                styles: { ...table.styles, [`style${n}`]: { name: `Style ${n}`, look: own } },
              };
              set(
                mapCells(next, range, (cell) => ({
                  ...setCellLook(cell, undefined),
                  style: `style${n}`,
                })),
                "New cell style",
              );
            }}
          >
            New style
          </Button>
        </div>
      </Row>
    </PanelSection>
  );
}

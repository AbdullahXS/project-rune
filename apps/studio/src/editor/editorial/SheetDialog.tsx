/** Which sheet of an Excel file: its first rows are shown before it is used. */
import type { TableText } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { Choice } from "./parts.tsx";
import type { OpenedTable } from "./table-file.ts";
import "./editorial.css";

const ROWS = 6;
const COLUMNS = 6;

export function SheetDialog({
  file,
  onUse,
  onClose,
}: {
  file: OpenedTable & { sheets: NonNullable<OpenedTable["sheets"]> };
  onUse: (table: TableText, name: string) => void;
  onClose: () => void;
}) {
  const { names, at: first, read } = file.sheets;
  const [at, setAt] = useState(first);
  const [table, setTable] = useState<TableText | null>(file.table);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(first);
  useEffect(
    () => () => {
      asked.current = -1;
    },
    [],
  );
  const choose = async (next: number) => {
    asked.current = next;
    setAt(next);
    setTable(null);
    setProblem(null);
    try {
      const got = await read(next);
      if (asked.current === next) setTable(got);
    } catch (error) {
      if (asked.current === next) {
        setProblem(error instanceof Error ? error.message : "This sheet cannot be read.");
      }
    }
  };
  const wide = table?.rows[0]?.length ?? 0;
  return (
    <Dialog title="Choose a sheet" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="ed-sheets">
        <Choice
          label="Sheet"
          value={String(at)}
          options={names.map((sheet, i) => ({
            id: String(i),
            label: sheet.hidden ? `${sheet.name} (hidden)` : sheet.name,
          }))}
          onChange={(id) => void choose(Number(id))}
        />
        <div className="ed-preview" aria-live="polite">
          {table?.rows.length ? (
            <table>
              <caption>
                {table.rows.length} {table.rows.length === 1 ? "row" : "rows"}, {wide}{" "}
                {wide === 1 ? "column" : "columns"}
              </caption>
              <tbody>
                {table.rows.slice(0, ROWS).map((row, r) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows of a file have no other name
                  <tr key={r}>
                    {row.slice(0, COLUMNS).map((cell, c) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: as above
                      <td key={c}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={problem ? "ct-error" : "ed-fact"} role={problem ? "alert" : undefined}>
              {problem ?? (table ? "This sheet is empty." : "Reading")}
            </p>
          )}
        </div>
        <div className="ed-buttons">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={!table?.rows.length}
            onPress={() => {
              if (table) onUse(table, `${file.name}, ${names[at]?.name ?? ""}`);
              onClose();
            }}
          >
            Use this sheet
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Opens a table from a file; asks for the sheet only where there are several. */
export function useTableFile(onTable: (table: TableText, name: string) => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [choice, setChoice] = useState<Parameters<typeof SheetDialog>[0]["file"] | null>(null);
  const open = async () => {
    setProblem(null);
    const { openTableFile } = await import("./table-file.ts");
    const { reportError } = await import("../../engine/errors.ts");
    try {
      const file = await openTableFile();
      if (typeof file === "string") setProblem(file);
      else if (file?.sheets) setChoice({ ...file, sheets: file.sheets });
      else if (file) onTable(file.table, file.name);
    } catch (error) {
      setProblem(reportError(error, "table").message);
    }
  };
  const dialog = choice ? (
    <SheetDialog file={choice} onUse={onTable} onClose={() => setChoice(null)} />
  ) : null;
  return { open, dialog, problem, setProblem };
}

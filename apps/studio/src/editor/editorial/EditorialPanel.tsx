/** Tables, contents and many designs from one table of data. */
import { getPreviewRecord, setPreviewRecord } from "@rune/compiler";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { PanelSection } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { BulkExport } from "./BulkExport.tsx";
import { dataFrom, insertContents, insertField, insertTable, setData } from "./commands.ts";
import { useTableFile } from "./SheetDialog.tsx";
import { useShown } from "./shown.ts";
import "./editorial.css";

const CUT = "The file is too large. The rest was left out.";

export default function EditorialPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const table = useTableFile((got) => {
    if (insertTable(store, got.rows) && got.cut) table.setProblem(CUT);
  });
  const records = useTableFile((got, name) => {
    const made = dataFrom(got, name);
    if (!made) return records.setProblem("The file needs a row of names and at least one record.");
    if (made.cut) records.setProblem(CUT);
    if (setData(store, made.data)) setPreviewRecord(0);
  });
  const problem = table.problem ?? records.problem;
  const insert = (make: () => unknown) => {
    if (make()) onClose();
  };
  return (
    <div className="ed-panel">
      <PanelSection id="ed-insert" title="Insert">
        <div className="ed-buttons">
          <Button onPress={() => insert(() => insertTable(store))}>Table</Button>
          <Button onPress={() => void table.open()}>Table from file</Button>
          <Button onPress={() => insert(() => insertContents(store))}>Contents</Button>
        </div>
      </PanelSection>
      <Data onImport={() => void records.open()} />
      {table.dialog ?? records.dialog}
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function Data({ onImport }: { onImport: () => void }) {
  const [exporting, setExporting] = useState(false);
  const store = useEditorStore();
  const data = useEditor((s) => s.doc.data);
  const record = useShown(getPreviewRecord);
  const image = useEditor((s) => s.doc.nodes[s.selection ?? ""]?.type === "image");
  if (!data) {
    return (
      <PanelSection id="ed-data" title="Data">
        <div className="ed-buttons">
          <Button onPress={onImport}>Import data</Button>
        </div>
      </PanelSection>
    );
  }
  const step = (by: number) => {
    const at = record === null ? (by > 0 ? 0 : data.rows.length - 1) : record + by;
    if (at >= 0 && at < data.rows.length) setPreviewRecord(at);
  };
  const row = record === null ? undefined : data.rows[record];
  return (
    <>
      <PanelSection id="ed-data" title="Data">
        <p className="ed-fact">{data.name}</p>
        <div className="ed-record">
          <IconButton
            icon={ChevronLeft}
            label="Previous record"
            isDisabled={record === 0 || data.rows.length === 0}
            onPress={() => step(-1)}
          />
          <span aria-live="polite">
            {record === null ? "No record" : `Record ${record + 1}`} of {data.rows.length}
          </span>
          <IconButton
            icon={ChevronRight}
            label="Next record"
            isDisabled={record !== null && record >= data.rows.length - 1}
            onPress={() => step(1)}
          />
          {record !== null ? (
            <Button variant="ghost" onPress={() => setPreviewRecord(null)}>
              Show names
            </Button>
          ) : null}
        </div>
        <ul className="ed-columns" aria-label="Columns">
          {data.columns.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => insertField(store, name)}
                title={image ? "Use for the picture" : "Insert"}
              >
                <span>{name}</span>
                <span className="muted">{row?.[i] ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="ed-buttons">
          <Button onPress={onImport}>Replace data</Button>
          <Button onPress={() => setData(store, null)}>Remove</Button>
        </div>
      </PanelSection>
      <PanelSection id="ed-export" title="Export all">
        <div className="ed-buttons">
          <Button variant="primary" onPress={() => setExporting(true)}>
            Export {data.rows.length} {data.rows.length === 1 ? "design" : "designs"}
          </Button>
        </div>
      </PanelSection>
      {exporting ? <BulkExport onClose={() => setExporting(false)} /> : null}
    </>
  );
}

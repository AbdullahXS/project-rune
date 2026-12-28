/** Tables, contents and many designs from one table of data. */
import { getPreviewRecord, mergeRecords, setPreviewRecord } from "@rune/compiler";
import { outputPages, parseTable, type TableText } from "@rune/document";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, IconButton, TextField } from "../../ui/primitives.tsx";
import { PanelSection, Row } from "../controls/index.tsx";
import { buildExport, defaultSettings, type ExportFormat } from "../export/formats.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { dataFrom, insertContents, insertField, insertTable, setData } from "./commands.ts";
import { Choice } from "./parts.tsx";
import { useShown } from "./shown.ts";
import "./editorial.css";

const CSV = [".csv", ".tsv", ".txt", "text/csv", "text/tab-separated-values", "text/plain"];
const MAX_BYTES = 10 * 1024 * 1024;

async function openTable(): Promise<{ table: TableText; name: string } | string | null> {
  const file = await getPlatform().files.open(CSV);
  if (!file) return null;
  if (file.size > MAX_BYTES) return "This file is larger than 10 MB.";
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.subarray(0, 4096).includes(0) && !(bytes[0] === 0xff && bytes[1] === 0xfe)) {
    return "This is not a CSV file.";
  }
  // Older spreadsheets save CSV in the Windows character set.
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("windows-1252").decode(bytes);
    }
  }
  const table = parseTable(text);
  return table.rows.length === 0 ? "This file is empty." : { table, name: file.name };
}

export default function EditorialPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const [problem, setProblem] = useState<string | null>(null);
  const opened = async (use: (table: TableText, name: string) => void) => {
    setProblem(null);
    try {
      const file = await openTable();
      if (typeof file === "string") setProblem(file);
      else if (file) use(file.table, file.name);
    } catch (error) {
      setProblem(reportError(error, "csv").message);
    }
  };
  const insert = (make: () => unknown) => {
    if (make()) onClose();
  };
  return (
    <div className="ed-panel">
      <PanelSection id="ed-insert" title="Insert">
        <div className="ed-buttons">
          <Button onPress={() => insert(() => insertTable(store))}>Table</Button>
          <Button
            onPress={() =>
              void opened((table) => {
                if (table.cut) setProblem("The file is too large. The rest was left out.");
                insertTable(store, table.rows);
              })
            }
          >
            Table from CSV
          </Button>
          <Button onPress={() => insert(() => insertContents(store))}>Contents</Button>
        </div>
      </PanelSection>
      <Data
        onImport={() =>
          void opened((table, name) => {
            const made = dataFrom(table, name);
            if (!made) return setProblem("The file needs a row of names and at least one record.");
            if (made.cut) setProblem("The file is too large. The rest was left out.");
            if (setData(store, made.data)) setPreviewRecord(0);
          })
        }
      />
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function Data({ onImport }: { onImport: () => void }) {
  const store = useEditorStore();
  const data = useEditor((s) => s.doc.data);
  const record = useShown(getPreviewRecord);
  const image = useEditor((s) => s.doc.nodes[s.selection ?? ""]?.type === "image");
  if (!data) {
    return (
      <PanelSection id="ed-data" title="Data">
        <div className="ed-buttons">
          <Button onPress={onImport}>Import CSV</Button>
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
          <Button onPress={onImport}>Replace CSV</Button>
          <Button onPress={() => setData(store, null)}>Remove</Button>
        </div>
      </PanelSection>
      <ExportAll count={data.rows.length} />
    </>
  );
}

type Run =
  | { state: "idle" }
  | { state: "working"; done: number; total: number }
  | { state: "done"; warnings: string[] }
  | { state: "failed"; message: string };

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: "pdf", label: "PDF, one file" },
  { id: "png", label: "PNG" },
  { id: "jpeg", label: "JPEG" },
  { id: "svg", label: "SVG" },
  { id: "website", label: "Website" },
];

function ExportAll({ count }: { count: number }) {
  const store = useEditorStore();
  const sheets = useEditor((s) => outputPages(s.doc).every((id) => s.doc.pages[id]?.artboard));
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [records, setRecords] = useState("");
  const [run, setRun] = useState<Run>({ state: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const chosen = parseRecords(records, count);

  const start = async () => {
    if (!chosen) return;
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setRun({ state: "working", done: 0, total: 1 });
    try {
      const { doc } = store.getState();
      const merged = mergeRecords(doc, chosen);
      const outcome = await buildExport(
        merged,
        {
          ...defaultSettings(merged, merged.pageOrder[0]!),
          format,
          pageIds: merged.pageOrder,
          scales: [1],
        },
        {
          selection: [],
          signal,
          onProgress: (done, total) => setRun({ state: "working", done, total }),
        },
      );
      signal.throwIfAborted();
      await getPlatform().files.save(outcome.blob, outcome.fileName);
      setRun({ state: "done", warnings: outcome.warnings });
    } catch (error) {
      if (signal.aborted) return setRun({ state: "idle" });
      setRun({ state: "failed", message: reportError(error, "export").message });
    }
  };
  return (
    <PanelSection id="ed-export" title="Export all">
      <Row>
        <Choice
          label="Format"
          value={format}
          options={sheets ? FORMATS : FORMATS.filter((f) => f.id !== "svg")}
          onChange={setFormat}
        />
        <TextField
          label="Records"
          value={records}
          placeholder={`1-${count}`}
          error={chosen ? null : `Use numbers from 1 to ${count}, such as 1-20, 25.`}
          onChange={setRecords}
        />
      </Row>
      {run.state === "working" ? (
        <div className="ed-record">
          <progress max={run.total} value={run.done} aria-label="Export" />
          <Button onPress={() => abort.current?.abort()}>Cancel</Button>
        </div>
      ) : (
        <div className="ed-buttons">
          <Button variant="primary" isDisabled={!chosen} onPress={() => void start()}>
            Export {chosen?.length ?? ""}
          </Button>
        </div>
      )}
      {run.state === "done" && run.warnings.length > 0 ? (
        <ul className="ed-fact">
          {run.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {run.state === "failed" ? (
        <p className="ct-error" role="alert">
          {run.message}
        </p>
      ) : null}
    </PanelSection>
  );
}

/** "1-3, 7" as positions, everything when empty, null when it makes no sense. */
export function parseRecords(text: string, count: number): number[] | null {
  if (!text.trim()) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (const part of text.split(",")) {
    const m = /^\s*(\d{1,6})\s*(?:[-–]\s*(\d{1,6}))?\s*$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to > count || to < from) return null;
    for (let i = from; i <= to; i++) out.add(i - 1);
  }
  return [...out].sort((a, b) => a - b);
}

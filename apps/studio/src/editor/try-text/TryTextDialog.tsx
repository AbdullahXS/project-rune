/** Try longer words, or the rows of a spreadsheet, and see what no longer fits. */
import { parseTable } from "@rune/document";
import { useEffect, useMemo, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { Button, Dialog, Segmented } from "../../ui/primitives.tsx";
import { showElements } from "../export/PreflightList.tsx";
import { Findings } from "../layout-check/Findings.tsx";
import type { LayoutFinding } from "../layout-check/measure.ts";
import { elementName } from "../layout-check/names.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import type { Shown } from "./preview.ts";
import {
  longer,
  longWords,
  matchColumns,
  newProblems,
  rowTexts,
  textOps,
  textSlots,
  withTexts,
} from "./variants.ts";
import "./try-text.css";

type Mode = "longer" | "words" | "rows";
/** Every row is laid out, so a long sheet is checked in part. */
const MOST_ROWS = 50;
const PREVIEW = 420;
const WIDTH = VIEWPORT_WIDTH.desktop;

export default function TryTextDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const slots = useMemo(() => textSlots(doc, pageId), [doc, pageId]);
  const [mode, setMode] = useState<Mode>("longer");
  const [table, setTable] = useState<string[][] | null>(null);
  const [columns, setColumns] = useState<Record<string, number>>({});
  const [row, setRow] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ view: Shown; findings: LayoutFinding[] } | null>(null);
  const [bad, setBad] = useState<number[] | null>(null);
  const [checking, setChecking] = useState(false);
  const header = table?.[0] ?? [];
  const rows = table ? table.slice(1) : [];

  const texts = useMemo((): Record<string, string> => {
    if (mode === "rows") return rowTexts(slots, columns, table?.[row + 1] ?? []);
    const change = mode === "longer" ? longer : longWords;
    return Object.fromEntries(slots.map((s) => [s.nodeId, change(s.value)]));
  }, [mode, slots, columns, table, row]);
  const ready = slots.length > 0 && (mode !== "rows" || Object.keys(texts).length > 0);

  useEffect(() => {
    setResult(null);
    if (!ready) return;
    const abort = new AbortController();
    const run = async () => {
      const { findings, picture } = await import("./preview.ts");
      const changed = withTexts(doc, slots, texts);
      const before = await findings(doc, pageId, WIDTH, abort.signal);
      const after = await findings(changed, pageId, WIDTH, abort.signal);
      const view = await picture(changed, pageId, WIDTH, abort.signal);
      if (abort.signal.aborted) return;
      setError(null);
      setResult({ view, findings: newProblems(before, after, doc, changed, pageId) });
    };
    run().catch((e: unknown) => {
      if (abort.signal.aborted) return;
      console.error("Preview failed", e);
      setError("This could not be previewed.");
    });
    return () => abort.abort();
  }, [doc, pageId, slots, texts, ready]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: what was checked no longer holds
  useEffect(() => setBad(null), [doc, table, columns]);

  const open = async () => {
    const file = await getPlatform().files.open([".csv", ".tsv", ".txt", "text/csv"]);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setError("The file is larger than 2 MB.");
    const read = parseTable(await file.text()).rows;
    if (read.length < 2) return setError("The file needs a row of names and a row of values.");
    setError(null);
    setTable(read);
    setRow(0);
    setColumns(matchColumns(doc, slots, read[0]!));
  };

  const checkAll = async () => {
    setChecking(true);
    try {
      const { findings } = await import("./preview.ts");
      const abort = new AbortController();
      const before = await findings(doc, pageId, WIDTH, abort.signal);
      const found: number[] = [];
      for (const [i, values] of rows.slice(0, MOST_ROWS).entries()) {
        const changed = withTexts(doc, slots, rowTexts(slots, columns, values));
        const after = await findings(changed, pageId, WIDTH, abort.signal);
        if (newProblems(before, after, doc, changed, pageId).length) found.push(i);
      }
      setBad(found);
    } catch (e) {
      console.error("Checking rows failed", e);
      setError("The rows could not be checked.");
    } finally {
      setChecking(false);
    }
  };

  const apply = () => {
    const ops = textOps(slots, texts);
    if (ops.length) store.getState().dispatch(ops, { label: `Use row ${row + 1}` });
    onClose();
  };

  const scale = result ? Math.min(1, PREVIEW / result.view.width) : 1;
  return (
    <Dialog title="Longer text" isOpen wide onOpenChange={(o) => !o && onClose()}>
      <Segmented
        label="Text to try"
        value={mode}
        onChange={setMode}
        options={[
          { id: "longer", label: "30% longer" },
          { id: "words", label: "Long words" },
          { id: "rows", label: "Rows" },
        ]}
      />
      {slots.length === 0 ? <p>This page has no text.</p> : null}
      {mode === "rows" && slots.length > 0 ? (
        <div className="tt-rows">
          <Button onPress={() => void open()}>Open CSV</Button>
          {table ? (
            <>
              {slots.map((slot) => (
                <label key={slot.nodeId} className="tt-column">
                  <span>{elementName(doc, slot.nodeId)}</span>
                  <select
                    value={columns[slot.nodeId] ?? ""}
                    onChange={(event) => {
                      const { [slot.nodeId]: _, ...rest } = columns;
                      const value = event.target.value;
                      setColumns(value === "" ? rest : { ...rest, [slot.nodeId]: Number(value) });
                    }}
                  >
                    <option value="">—</option>
                    {header.map((name, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a column is its position
                      <option key={i} value={i}>
                        {name || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="tt-step">
                <Button isDisabled={row === 0} onPress={() => setRow(row - 1)}>
                  Previous
                </Button>
                <span role="status">
                  Row {row + 1} of {rows.length}
                </span>
                <Button isDisabled={row >= rows.length - 1} onPress={() => setRow(row + 1)}>
                  Next
                </Button>
                <Button isDisabled={checking || !ready} onPress={() => void checkAll()}>
                  {checking ? "Checking…" : "Check all"}
                </Button>
              </div>
              {bad ? (
                <p role="status" className="tt-bad">
                  {bad.length ? "Rows that do not fit:" : "All rows fit"}
                  {bad.map((i) => (
                    <Button key={i} onPress={() => setRow(i)}>
                      {i + 1}
                    </Button>
                  ))}
                  {rows.length > MOST_ROWS ? ` (first ${MOST_ROWS} checked)` : ""}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {ready && !error ? (
        result ? (
          <div className="tt-result">
            <div
              className="tt-view"
              style={{ width: result.view.width * scale, height: result.view.height * scale }}
            >
              <iframe
                title="Preview"
                sandbox=""
                srcDoc={result.view.html}
                style={{
                  width: result.view.width,
                  height: result.view.height,
                  transform: `scale(${scale})`,
                }}
              />
            </div>
            {result.findings.length ? (
              <Findings
                doc={doc}
                findings={result.findings}
                onShow={(f) => {
                  showElements(store, doc, f.nodeIds);
                  onClose();
                }}
              />
            ) : (
              <p role="status">Everything fits</p>
            )}
          </div>
        ) : (
          <p role="status">Laying out…</p>
        )
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Close</Button>
        {mode === "rows" && table ? (
          <Button variant="primary" isDisabled={!ready} onPress={apply}>
            Apply row
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}

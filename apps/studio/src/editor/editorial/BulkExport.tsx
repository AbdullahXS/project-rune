/** Many designs from one: every record is checked first, then all are made in one go. */
import { mergeRecords, setPreviewRecord } from "@rune/compiler";
import { outputPages } from "@rune/document";
import { PAPERS, pxToPt, toPt } from "@rune/print";
import { useEffect, useMemo, useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { addFiles } from "../assets/asset-commands.ts";
import { Choice } from "../export/fields.tsx";
import { buildExport, defaultSettings, type ExportFormat } from "../export/formats.ts";
import { showElements } from "../export/PreflightList.tsx";
import { PrintPanel } from "../export/PrintPanel.tsx";
import { DEFAULT_PRINT, type PrintSettings } from "../export/print-settings.ts";
import { ownInks } from "../export/spots.ts";
import { useProfile } from "../export/use-profile.ts";
import { elementName } from "../layout-check/names.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { checkCells, checkFit, type Problem, parseRecords, rowsText } from "./records.ts";
import "../export/export.css";
import "./editorial.css";

type Run =
  | { state: "idle" }
  | { state: "checking" | "working"; done: number; total: number }
  | { state: "done"; warnings: string[]; name: string }
  | { state: "failed"; message: string };

const FORMATS: [ExportFormat, string][] = [
  ["pdf", "PDF, one file"],
  ["print", "Print PDF, with cutting marks"],
  ["png", "PNG"],
  ["jpeg", "JPEG"],
  ["svg", "SVG"],
  ["website", "Website"],
];

const LABEL: Record<Problem["kind"], (field: string) => string> = {
  unknown: (field) => `No column is called ${field}`,
  empty: (field) => `${field} is empty`,
  picture: (field) => `${field}: picture not in the project`,
  long: (field) => `${field} is too long`,
};

/** Small pieces go side by side on a sheet from the start. */
function printFor(page: { width: number; height: number } | undefined): PrintSettings {
  const paper = PAPERS[DEFAULT_PRINT.paper];
  const small =
    page &&
    pxToPt(page.width, DEFAULT_PRINT.ppi) * pxToPt(page.height, DEFAULT_PRINT.ppi) <
      (toPt(paper.width, "mm") * toPt(paper.height, "mm")) / 3;
  return { ...DEFAULT_PRINT, repeat: false, ...(small && { layout: "nup" as const }) };
}

export function BulkExport({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const data = doc.data;
  const count = data?.rows.length ?? 0;
  const pages = outputPages(doc);
  const first = doc.pages[pages[0] ?? ""]?.artboard;
  const framed = pages.every((id) => doc.pages[id]?.artboard);
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [range, setRange] = useState("");
  const [nameBy, setNameBy] = useState("");
  const [print, setPrint] = useState(() => printFor(first));
  const { profile, error: profileError, load } = useProfile();
  const [without, setWithout] = useState<ReadonlySet<number>>(new Set());
  const [long, setLong] = useState<Problem[] | null>(null);
  const [run, setRun] = useState<Run>({ state: "idle" });
  const [refused, setRefused] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  const asked = useMemo(() => parseRecords(range, count), [range, count]);
  const chosen = useMemo(() => (asked ?? []).filter((r) => !without.has(r)), [asked, without]);
  const cells = useMemo(() => checkCells(doc, asked ?? []), [doc, asked]);
  const viewportWidth = defaultSettings(doc, pages[0] ?? "").viewportWidth;

  // Every record is laid out once before anything is made of it.
  useEffect(() => {
    setLong(null);
    setRun({ state: "idle" });
    if (!asked?.length) return;
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const found = await checkFit(doc, asked, {
          viewportWidth,
          signal,
          onProgress: (done, total) =>
            !signal.aborted && setRun({ state: "checking", done, total }),
        });
        if (!signal.aborted) setLong(found);
      } catch (error) {
        // A page that cannot be laid out is reported by the export itself.
        if (!signal.aborted) reportError(error, "export");
      }
      if (!signal.aborted) setRun({ state: "idle" });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [doc, asked, viewportWidth]);
  useEffect(() => () => abort.current?.abort(), []);

  const problems = [...cells, ...(long ?? [])].flatMap((p) => {
    const records = p.records.filter((r) => !without.has(r));
    return records.length ? [{ ...p, records }] : [];
  });
  const concerned = new Set(problems.filter((p) => p.kind !== "unknown").flatMap((p) => p.records));
  const leave = (records: readonly number[]) => setWithout((s) => new Set([...s, ...records]));

  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setRun({ state: "working", done: 0, total: 1 });
    try {
      const merged = mergeRecords(doc, chosen, nameBy || undefined);
      const outcome = await buildExport(
        merged,
        {
          ...defaultSettings(merged, merged.pageOrder[0]!),
          format,
          pageIds: merged.pageOrder,
          scales: [1],
          print,
        },
        {
          selection: [],
          signal,
          profile: profile?.bytes,
          onProgress: (done, total) => setRun({ state: "working", done, total }),
        },
      );
      signal.throwIfAborted();
      // Its pages were made from the rows; the project has only these.
      const from = { ...outcome.from, doc, parts: pages };
      await saveExport(outcome.blob, outcome.fileName, from);
      setRun({ state: "done", warnings: outcome.warnings, name: outcome.fileName });
    } catch (error) {
      if (signal.aborted) return setRun({ state: "idle" });
      setRun({ state: "failed", message: reportError(error, "export").message });
    }
  };

  const show = (problem: Problem) => {
    const [record] = problem.records;
    if (problem.kind !== "unknown" && record !== undefined) setPreviewRecord(record);
    showElements(store, doc, problem.nodeIds);
    onClose();
  };
  const named = framed && !["pdf", "print", "website"].includes(format);
  const busy = run.state === "checking" || run.state === "working";
  const wrong = asked ? null : `Use numbers from 1 to ${count}, such as 1-20, 25.`;

  return (
    <Dialog title="Export all designs" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="xp">
        <div className="xp-body">
          <fieldset className="xp-group" disabled={run.state === "working"}>
            <legend className="sr-only">Settings</legend>
            <Choice
              label="Format"
              value={format}
              options={framed ? FORMATS : FORMATS.filter(([id]) => id !== "svg")}
              onChange={(next) => {
                setFormat(next);
                setRun((r) => (r.state === "checking" ? r : { state: "idle" }));
              }}
            />
            <label>
              <span>Records</span>
              <input
                className="input"
                aria-label="Records"
                aria-invalid={Boolean(wrong)}
                placeholder={`1-${count}`}
                value={range}
                onChange={(e) => setRange(e.target.value)}
              />
            </label>
            {named ? (
              <Choice
                label="File names"
                value={nameBy}
                options={[
                  ["", "Page and number"],
                  ...(data?.columns ?? []).map((c): [string, string] => [c, c]),
                ]}
                onChange={setNameBy}
              />
            ) : null}
          </fieldset>
          {wrong ? (
            <p className="field-error" role="alert">
              {wrong}
            </p>
          ) : null}
          {format === "print" ? (
            <PrintPanel
              print={print}
              page={first}
              profileName={profile?.name ?? null}
              profileError={profileError}
              inks={ownInks(doc, pages).map((ink) => ink.name)}
              onChange={(patch) => setPrint((p) => ({ ...p, ...patch }))}
              onProfile={(file) => void load(file)}
            />
          ) : null}

          <section className="xp-check" aria-label="Check of the records">
            <h3>Records</h3>
            {problems.length ? (
              <ul>
                {problems.map((p) => (
                  <li key={`${p.kind} ${p.field} ${p.nodeIds.join()}`}>
                    <span>
                      {LABEL[p.kind](p.field || elementName(doc, p.nodeIds[0] ?? ""))}{" "}
                      {p.kind === "unknown" ? null : (
                        <small>
                          {p.records.length === count && count > 1
                            ? "every record"
                            : `${p.records.length === 1 ? "record" : "records"} ${rowsText(p.records)}`}
                        </small>
                      )}
                    </span>
                    <Button aria-label={`Show ${LABEL[p.kind](p.field)}`} onPress={() => show(p)}>
                      Show
                    </Button>
                    {p.kind === "picture" ? (
                      <Button onPress={() => pick.current?.click()}>Add pictures</Button>
                    ) : null}
                    {p.kind !== "unknown" && p.records.length < chosen.length ? (
                      <Button
                        aria-label={`Leave out records ${rowsText(p.records)}`}
                        onPress={() => leave(p.records)}
                      >
                        Leave out
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : long && asked?.length ? (
              <p className="xp-note">Every record has its values, and all words fit.</p>
            ) : null}
            {refused.map((message) => (
              <p key={message} className="field-error" role="alert">
                {message}
              </p>
            ))}
            {without.size ? (
              <div className="xp-row">
                <span className="xp-note">
                  {without.size} left out: {rowsText([...without].sort((a, b) => a - b))}
                </span>
                <Button onPress={() => setWithout(new Set())}>Take back in</Button>
              </div>
            ) : null}
            <input
              ref={pick}
              type="file"
              hidden
              multiple
              accept="image/*"
              aria-label="Pictures for the records"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void addFiles(store, files).then(setRefused);
              }}
            />
          </section>

          {busy ? (
            <div className="xp-status" role="status">
              <progress max={run.total} value={run.done} />
              <span>
                {run.state === "checking" ? "Checking" : "Making"}{" "}
                {Math.min(run.done + 1, run.total)} of {run.total}
              </span>
            </div>
          ) : null}
          {run.state === "failed" ? (
            <p className="field-error" role="alert">
              {run.message}
            </p>
          ) : null}
          {run.state === "done" ? (
            <div className="xp-status" role="status">
              <p>
                <strong>{run.name}</strong> is ready.
              </p>
              {run.warnings.length ? (
                <ul>
                  {run.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="xp-footer">
          <output className="xp-summary">
            {concerned.size
              ? `${concerned.size} of ${chosen.length} ${chosen.length === 1 ? "record needs" : "records need"} a look`
              : ""}
          </output>
          {busy ? (
            <Button
              onPress={() => {
                abort.current?.abort();
                setRun({ state: "idle" });
              }}
            >
              {run.state === "checking" ? "Skip the check" : "Cancel"}
            </Button>
          ) : (
            <Button onPress={onClose}>Close</Button>
          )}
          <Button
            variant="primary"
            isDisabled={busy || !chosen.length}
            onPress={() => void start()}
          >
            Export {chosen.length}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

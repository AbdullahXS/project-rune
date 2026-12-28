/** In the export dialog: overlaps, safe areas, small pictures and flattening of what will be sent. */
import type { RuneDocument } from "@rune/document";
import { useEffect, useMemo, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { type ExportSettings, usesPages } from "../export/settings.ts";
import { useEditor } from "../store-context.tsx";
import { exportNotes } from "./export-findings.ts";
import { Findings } from "./Findings.tsx";
import type { MeasuredPage } from "./measure.ts";

export function LayoutExport({
  settings,
  onShow,
}: {
  /** With only the pages that will be exported. */
  settings: ExportSettings;
  onShow: (nodeIds: string[], doc: RuneDocument) => void;
}) {
  const doc = useEditor((s) => s.doc);
  // A website adapts to its screen, and a project file is not a picture of anything.
  const applies =
    usesPages(settings.format) && settings.format !== "website" && !settings.selectionOnly;
  const pages = applies ? settings.pageIds.join() : "";
  const { viewportWidth } = settings;
  const [measured, setMeasured] = useState<MeasuredPage[]>([]);
  const [findings, setFindings] = useState<
    ReturnType<typeof import("./measure.ts").layoutFindings>
  >([]);

  useEffect(() => {
    setMeasured([]);
    setFindings([]);
    if (!pages) return;
    const abort = new AbortController();
    // Waits for the choices to settle before laying pages out.
    const timer = setTimeout(async () => {
      try {
        const { layoutFindings, measurePages } = await import("./measure.ts");
        const found = await measurePages(doc, pages.split(","), viewportWidth, abort.signal);
        if (abort.signal.aborted) return;
        setMeasured(found);
        setFindings(layoutFindings(found));
      } catch {
        // A page that cannot be laid out is reported by the export itself.
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [doc, pages, viewportWidth]);

  const notes = useMemo(() => exportNotes(measured, settings), [measured, settings]);
  if (!applies || (!findings.length && !notes.length)) return null;
  return (
    <section className="xp-check" aria-label="Layout check">
      <h3>Layout</h3>
      {notes.length ? (
        <ul>
          {notes.map((note) => (
            <li key={note.id} title={note.detail}>
              <RacButton
                className="xp-lost"
                aria-label={`Show ${note.label}, ${note.nodeIds.length}`}
                onPress={() => onShow(note.nodeIds, doc)}
              >
                {note.label} <small>{note.nodeIds.length}</small>
              </RacButton>
            </li>
          ))}
        </ul>
      ) : null}
      {findings.length ? (
        <Findings doc={doc} findings={findings} onShow={(f) => onShow(f.nodeIds, doc)} />
      ) : null}
    </section>
  );
}

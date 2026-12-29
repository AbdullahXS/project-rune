/** "Collect for hand-over": one zip with all that belongs to a job. */
import { outputPages } from "@rune/document";
import { Plus, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { reportError } from "../engine/errors.ts";
import { dayOf, licenceFindings } from "../licences/check.ts";
import { getPlatform } from "../platform/index.ts";
import { chooseFiles } from "../platform/web.ts";
import { Button, Dialog, IconButton } from "../ui/primitives.tsx";
import { type HandOver, handOver } from "./hand-over.ts";
import { dayText, sizeText } from "./kinds.ts";
import "./assets.css";

const WHOLE = "Whole pictures, also what was cropped off, and where photos were taken.";

type Part = "finals" | "project" | "originals" | "fonts";

export default function HandOverDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pages = outputPages(doc).length;
  const film = Object.keys(doc.compositions ?? {}).length > 0;
  const [parts, setParts] = useState<Record<Part, boolean>>({
    finals: pages > 0,
    // These hold more than what was made to be seen, so they go only when somebody says so.
    project: false,
    originals: false,
    fonts: false,
  });
  const [added, setAdded] = useState<readonly File[]>([]);
  const [working, setWorking] = useState<{ done: number; label: string } | null>(null);
  const [notes, setNotes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const control = useRef<AbortController | null>(null);
  const findings = useMemo(() => licenceFindings(doc, dayOf(new Date())), [doc]);
  const unclear = findings.filter((f) => f.kind !== "ending");
  const fonts = Object.values(doc.assets).some((a) => a.kind === "font");
  const choices: { id: Part; label: string; note?: string; shown: boolean }[] = [
    {
      id: "finals",
      label: pages === 1 ? "Final files of the page" : `Final files of ${pages} pages`,
      shown: pages > 0,
    },
    { id: "project", label: "Project file", note: WHOLE, shown: true },
    {
      id: "originals",
      label: "Original pictures, films, sounds and drawings",
      note: WHOLE,
      shown: true,
    },
    { id: "fonts", label: "Font files", shown: fonts },
  ];

  const start = async () => {
    const abort = new AbortController();
    control.current = abort;
    setError(null);
    setWorking({ done: 0, label: "" });
    try {
      await store.getState().flush();
      const { doc: now, activePageId } = store.getState();
      const wanted: HandOver = { ...parts, finals: parts.finals && pages > 0, added };
      const result = await handOver(now, wanted, {
        activePageId,
        signal: abort.signal,
        onProgress: (done, label) => setWorking({ done, label }),
      });
      await getPlatform().files.save(result.file, result.name);
      setNotes(result.notes);
    } catch (e) {
      if (!abort.signal.aborted) {
        reportError(e, "hand-over");
        setError(e instanceof Error ? e.message : "The files could not be collected.");
      }
    } finally {
      setWorking(null);
    }
  };
  const close = () => {
    control.current?.abort();
    onClose();
  };

  if (notes) {
    return (
      <Dialog title="Collected" isOpen onOpenChange={(open) => !open && close()}>
        <p role="status">
          {notes.length === 0 ? "Everything is in the zip." : "The zip is saved, but:"}
        </p>
        {notes.length > 0 ? (
          <ul className="as-note ho-notes">
            {notes.slice(0, 12).map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        <div className="dialog-actions">
          <Button variant="primary" autoFocus onPress={close}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Collect for hand-over" isOpen onOpenChange={(open) => !open && close()}>
      <div className="ho">
        {choices
          .filter((c) => c.shown)
          .map(({ id, label, note }) => (
            <label key={id} className="ho-choice">
              <input
                type="checkbox"
                checked={parts[id]}
                disabled={working !== null}
                onChange={(e) => setParts({ ...parts, [id]: e.target.checked })}
              />
              <span>
                {label}
                {note ? <small>{note}</small> : null}
              </span>
            </label>
          ))}
        {added.map((file, i) => (
          <div key={`${file.name}-${file.size}`} className="ho-file">
            <span>{file.name}</span>
            <small>{sizeText(file.size)}</small>
            <IconButton
              icon={X}
              label={`Take out ${file.name}`}
              onPress={() => setAdded(added.filter((_, n) => n !== i))}
            />
          </div>
        ))}
        <Button
          variant="ghost"
          isDisabled={working !== null}
          onPress={async () => {
            const files = await chooseFiles([], true);
            setAdded([...added, ...files]);
          }}
        >
          <Plus size={14} aria-hidden /> {film ? "Add the finished film" : "Add finished files"}
        </Button>
      </div>
      {unclear.length > 0 ? (
        <details className="cu-kept">
          <summary>
            {unclear.length === 1
              ? "1 asset has no valid licence"
              : `${unclear.length} assets have no valid licence`}
          </summary>
          <ul>
            {unclear.slice(0, 100).map((f) => (
              <li key={f.assetId}>
                {f.name}{" "}
                <small>{f.kind === "ended" ? `ended ${dayText(f.until ?? "")}` : "unknown"}</small>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {working ? (
        <div className="ho-work" role="status">
          <progress max={1} value={working.done} aria-label="Collecting" />
          <small>{working.label || "Collecting"}</small>
        </div>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={working ? () => control.current?.abort() : close}>
          {working ? "Stop" : "Cancel"}
        </Button>
        <Button
          variant="primary"
          isDisabled={working !== null || !(Object.values(parts).some(Boolean) || added.length)}
          onPress={() => void start()}
        >
          Save zip
        </Button>
      </div>
    </Dialog>
  );
}

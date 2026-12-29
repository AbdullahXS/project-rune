/**
 * Files from this computer: a film from another program, a contract, a font. They arrive as they
 * are, except for what a camera noted in photos and films, which goes unless the sender keeps it.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail } from "../../api/production.ts";
import { Button } from "../../ui/primitives.tsx";
import { keys } from "../query.ts";
import { Check, formatBytes, Notice } from "../ui.tsx";
import { withoutNotes } from "./notes.ts";
import { previewOf } from "./preview.ts";
import { sendFile } from "./send.ts";

const stem = (name: string) => name.replace(/\.[^.]+$/, "").slice(0, 120) || "File";

export function OwnFiles({ org, delivery }: { org: Org; delivery: DeliveryDetail }) {
  const client = useQueryClient();
  const [now, setNow] = useState<{ name: string; nth: string; done: number } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [keep, setKeep] = useState(false);
  /** Files whose notes cannot be taken out for certain. The sender decides. */
  const [unsure, setUnsure] = useState<File[]>([]);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);

  /** `asIs`: the sender knows what is in them. */
  const add = async (files: File[], asIs = keep) => {
    if (!files.length || control.current) return;
    const running = new AbortController();
    control.current = running;
    const { signal } = running;
    const problems: string[] = [];
    const ask: File[] = [];
    for (const [index, file] of files.entries()) {
      if (signal.aborted) break;
      const nth = files.length > 1 ? `${index + 1} of ${files.length}: ` : "";
      const progress = (done: number) =>
        signal.aborted || setNow({ name: `${file.name}, ${formatBytes(file.size)}`, nth, done });
      progress(0);
      try {
        const clean = asIs ? { file, unsure: false } : await withoutNotes(file);
        if (clean.unsure) {
          ask.push(file);
          continue;
        }
        const preview = await previewOf(clean.file);
        const added = await sendFile(
          org.id,
          delivery.id,
          clean.file,
          { name: stem(file.name) },
          preview,
          { signal, onProgress: progress },
        );
        if (!added.ok) problems.push(`${file.name}: ${errorMessage(added.error)}`);
      } catch {
        if (!signal.aborted) problems.push(`${file.name} couldn't be read.`);
      }
    }
    control.current = null;
    setNow(null);
    setFailed(problems);
    setUnsure(ask);
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
  };

  if (now)
    return (
      <div className="bz-progress">
        <span>
          {now.nth}
          {now.name}
        </span>
        <progress aria-label={`Uploading ${now.name}`} value={now.done} max={1} />
        <div className="bz-row">
          <Button onPress={() => control.current?.abort()}>Stop</Button>
        </div>
      </div>
    );
  return (
    <>
      {failed.map((line) => (
        <Notice key={line} tone="error">
          {line}
        </Notice>
      ))}
      {unsure.length ? (
        <section className="bz-ask" aria-label="Camera notes">
          <p>
            Rune can't take the camera's notes out of{" "}
            {unsure.length === 1 ? "this file" : "these files"}. They can say where and when a photo
            was taken, and by whom.
          </p>
          <ul className="bz-made">
            {unsure.map((file) => (
              <li key={`${file.name} ${file.size}`}>
                {file.name} <small>{formatBytes(file.size)}</small>
              </li>
            ))}
          </ul>
          <div className="bz-row">
            <Button onPress={() => setUnsure([])}>Leave out</Button>
            <Button onPress={() => void add(unsure, true)}>Add with notes</Button>
          </div>
        </section>
      ) : null}
      <label
        className="bz-dropzone"
        data-over={over || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add([...e.dataTransfer.files]);
        }}
      >
        Drop files here, or choose
        <input
          type="file"
          multiple
          aria-label="Files from this computer"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void add(files);
          }}
        />
      </label>
      <Check
        label="Keep camera notes in photos and films"
        hint="They can say where and when something was taken, with what device, and by whom."
        checked={keep}
        onChange={setKeep}
      />
    </>
  );
}

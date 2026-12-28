/**
 * Speech of a film or recording as subtitles. Results can be corrected here, saved as SRT or VTT,
 * or handed to whoever opened the dialog as plain { start, end, text } in seconds of the file.
 */
import type { MediaAsset } from "@rune/document";
import { type Cue, LANGUAGES, LocalAiError } from "@rune/local-ai";
import { useState } from "react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { MEDIA_ACCEPT, storedMedia } from "../features/assets/media-import.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { useJob } from "./ai.ts";
import { toSrt, toVtt } from "./cues-file.ts";
import { ModelsDialog } from "./ModelsDialog.tsx";
import { Progress } from "./Progress.tsx";
import "./local-ai.css";

const minutes = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

export default function SubtitlesDialog({
  asset,
  onCues,
  onClose,
}: {
  /** The sound to begin with; without it the person chooses. */
  asset?: MediaAsset | undefined;
  /** Shows "Add to film" and gets the subtitles. */
  onCues?: (cues: Cue[]) => void;
  onClose: () => void;
}) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const media = Object.values(assets).filter((a) => a.kind === "video" || a.kind === "audio");
  const [chosen, setChosen] = useState<string>(asset?.id ?? media[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("");
  const [translate, setTranslate] = useState(false);
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [heard, setHeard] = useState("");
  const job = useJob();

  const open = async () => {
    const next = await getPlatform().files.open(MEDIA_ACCEPT);
    if (!next) return;
    setFile(next);
    setChosen("");
  };
  const sound = async (): Promise<{ blob: Blob; duration: number }> => {
    if (file) {
      const { probeMedia } = await import("@rune/render/media");
      const probe = await probeMedia(file);
      return { blob: file, duration: probe.duration };
    }
    const wanted = media.find((m) => m.id === chosen);
    const blob = wanted && (await storedMedia(() => store.getState().doc)(wanted.id));
    if (!blob) throw new LocalAiError("failed", "The file is missing.");
    return { blob, duration: wanted.storage.duration };
  };
  const go = async () => {
    const samples = await job.step("Reading the sound", async (signal, tell) => {
      const { blob, duration } = await sound();
      const { SPEECH_LONGEST, speechSamples } = await import("@rune/render/speech");
      if (duration > SPEECH_LONGEST) {
        throw new LocalAiError("memory", "Sound longer than two hours cannot be read at once.");
      }
      const found = await speechSamples(blob, duration, { signal, onProgress: (s) => tell(s) });
      if (!found) throw new LocalAiError("nothing", "This file has no sound.");
      return found;
    });
    if (!samples) return;
    const out = await job.run(
      "speech",
      { samples, ...(language && { language }), translate },
      "Writing down",
    );
    if (!out) return;
    setCues(out.cues);
    setHeard(LANGUAGES.find((l) => l.code === out.language)?.name ?? out.language);
  };
  const save = (kind: "srt" | "vtt") => {
    if (!cues) return;
    const text = kind === "srt" ? toSrt(cues) : toVtt(cues);
    const name = (file?.name ?? media.find((m) => m.id === chosen)?.name ?? "Subtitles").replace(
      /\.[^.]+$/,
      "",
    );
    void getPlatform().files.save(
      new Blob([text], { type: kind === "srt" ? "application/x-subrip" : "text/vtt" }),
      `${name}.${kind}`,
    );
  };

  return (
    <>
      <Dialog
        title="Subtitles from speech"
        isOpen
        wide={cues !== null}
        onOpenChange={(o) => !o && onClose()}
      >
        {cues ? (
          <>
            <p className="lai-small">
              {heard}
              {translate ? ", in English" : ""}
            </p>
            <ol className="lai-cues">
              {cues.map((cue, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows neither move nor go
                <li key={i}>
                  <span className="lai-small">
                    {minutes(cue.start)} – {minutes(cue.end)}
                  </span>
                  <textarea
                    rows={cue.text.includes("\n") ? 2 : 1}
                    aria-label={`Subtitle ${i + 1}`}
                    value={cue.text}
                    onChange={(e) =>
                      setCues(cues.map((c, k) => (k === i ? { ...c, text: e.target.value } : c)))
                    }
                  />
                </li>
              ))}
            </ol>
          </>
        ) : (
          <div className="lai-form">
            <label className="field">
              <span>Sound</span>
              <select
                className="input"
                value={file ? "file" : chosen}
                onChange={(e) => {
                  if (e.target.value === "file") return;
                  setFile(null);
                  setChosen(e.target.value);
                }}
              >
                {!file && !media.length ? <option value="">None yet</option> : null}
                {file ? <option value="file">{file.name}</option> : null}
                {media.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <Button onPress={() => void open()}>Open a file…</Button>
            <label className="field">
              <span>Spoken language</span>
              <select
                className="input"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                <option value="">Recognise</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sf-check">
              <input
                type="checkbox"
                checked={translate}
                onChange={(e) => setTranslate(e.target.checked)}
              />
              Translate to English
            </label>
            {job.working ? <Progress working={job.working} onCancel={job.cancel} /> : null}
            {job.problem ? (
              <p role="alert" className="field-error">
                {job.problem}
              </p>
            ) : null}
          </div>
        )}
        <div className="dialog-actions">
          {cues ? (
            <>
              <Button onPress={() => setCues(null)}>Back</Button>
              <Button onPress={() => save("vtt")}>Save VTT</Button>
              <Button variant={onCues ? "default" : "primary"} onPress={() => save("srt")}>
                Save SRT
              </Button>
              {onCues ? (
                <Button variant="primary" onPress={() => onCues(cues)}>
                  Add to film
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Button onPress={onClose}>Cancel</Button>
              <Button
                variant="primary"
                isDisabled={job.working !== null || (!file && !chosen)}
                onPress={() => void go()}
              >
                Write subtitles
              </Button>
            </>
          )}
        </div>
      </Dialog>
      {job.needs ? <ModelsDialog wanted={job.needs} onClose={job.settled} /> : null}
    </>
  );
}

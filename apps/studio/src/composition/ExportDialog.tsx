import { audioClips } from "@rune/motion";
import type { ExportQuality, VideoFormat } from "@rune/render";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";
import { renderAssets } from "./assets.ts";
import { useSession } from "./context.tsx";
import { loadEngine } from "./engine.ts";

const FORMATS: Record<VideoFormat, { label: string; extension: string }> = {
  "mp4-h264": { label: "MP4 · H.264", extension: "mp4" },
  "mp4-hevc": { label: "MP4 · HEVC", extension: "mp4" },
  "mp4-av1": { label: "MP4 · AV1", extension: "mp4" },
  "webm-vp9": { label: "WebM · VP9", extension: "webm" },
  "webm-av1": { label: "WebM · AV1", extension: "webm" },
};
const QUALITY: Record<ExportQuality, string> = {
  standard: "Standard",
  high: "High",
  master: "Master",
};

type Kind = "video" | "picture" | "sequence" | "sound";
type Run =
  | { state: "idle" }
  | { state: "working"; done: number; total: number }
  | { state: "done" }
  | { state: "failed"; message: string };

export const fileName = (name: string, extension: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "composition"}.${extension}`;

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const comp = session.comp();
  const work = session.view.getState().work;
  const [kind, setKind] = useState<Kind>("video");
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState<ExportQuality>("high");
  const [formats, setFormats] = useState<VideoFormat[] | null>(null);
  const [format, setFormat] = useState<VideoFormat | null>(null);
  const [transparent, setTransparent] = useState(false);
  const [range, setRange] = useState<"all" | "work">(work ? "work" : "all");
  const [run, setRun] = useState<Run>({ state: "idle" });
  const control = useRef<AbortController | null>(null);
  const width = Math.round(comp.width * scale);
  const height = Math.round(comp.height * scale);
  const working = run.state === "working";
  const sound = audioClips(session.editor.getState().doc, comp).length > 0;

  useEffect(() => () => control.current?.abort(), []);

  // Leaving now would lose the export; the browser asks first.
  useEffect(() => {
    if (!working) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);

  useEffect(() => {
    let gone = false;
    setFormats(null);
    loadEngine()
      .then((engine) => engine.videoFormats(width, height, comp.fps))
      .catch((): VideoFormat[] => [])
      .then((found) => {
        if (gone) return;
        setFormats(found);
        setFormat((old) => (old && found.includes(old) ? old : (found[0] ?? null)));
      });
    return () => {
      gone = true;
    };
  }, [width, height, comp.fps]);

  const start = async () => {
    const controller = new AbortController();
    control.current = controller;
    setRun({ state: "working", done: 0, total: 1 });
    session.view.getState().play(false);
    try {
      const engine = await loadEngine();
      const { doc } = session.editor.getState();
      const request = {
        doc,
        compositionId: comp.id,
        assets: renderAssets(() => doc),
        scale,
        signal: controller.signal,
        ...(range === "work" && work && { range: { start: work[0], end: work[1] } }),
        onProgress: (done: number, total: number) => {
          if (!controller.signal.aborted) setRun({ state: "working", done, total });
        },
      };
      let blob: Blob;
      let extension: string;
      if (kind === "video") {
        if (!format) return;
        blob = await engine.exportVideo({ ...request, format, quality });
        extension = FORMATS[format].extension;
      } else if (kind === "picture") {
        const time = session.view.getState().time;
        blob = await engine.exportPicture({ ...request, time, transparent });
        extension = "png";
      } else if (kind === "sound") {
        blob = await engine.exportSound(request);
        extension = "wav";
      } else {
        blob = await engine.exportSequence({ ...request, transparent });
        extension = "zip";
      }
      controller.signal.throwIfAborted();
      await getPlatform().files.save(blob, fileName(comp.name, extension));
      setRun({ state: "done" });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
        return setRun({ state: "idle" });
      }
      // The renderer's own refusals are already written for people.
      const message =
        error instanceof Error && error.name === "ExportError"
          ? error.message
          : reportError(error, "composition export").message;
      setRun({ state: "failed", message });
    }
  };

  const blocked = kind === "video" && formats !== null && formats.length === 0;

  return (
    <Dialog
      title="Export"
      isOpen
      isDismissable={!working}
      onOpenChange={(o) => {
        if (!o) {
          control.current?.abort();
          onClose();
        }
      }}
    >
      <div className="stack">
        <Segmented<Kind>
          label="Export as"
          value={kind}
          onChange={(k) => {
            // A click during an export must not make the dialog look free for a second one.
            if (working) return;
            setKind(k);
            setRun({ state: "idle" });
          }}
          options={[
            { id: "video", label: "Video" },
            { id: "picture", label: "PNG" },
            { id: "sequence", label: "PNG sequence" },
            ...(sound ? [{ id: "sound" as const, label: "Sound" }] : []),
          ]}
        />
        {kind === "sound" ? null : (
          <label className="comp-line">
            <span>Size</span>
            <select
              className="input"
              aria-label="Size"
              value={scale}
              disabled={working}
              onChange={(e) => setScale(Number(e.target.value))}
            >
              {[0.5, 1, 2, 4].map((s) => (
                <option key={s} value={s}>
                  {`${Math.round(comp.width * s)} × ${Math.round(comp.height * s)}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === "sound" ? null : kind === "video" ? (
          <>
            <label className="comp-line">
              <span>Format</span>
              <select
                className="input"
                aria-label="Format"
                value={format ?? ""}
                disabled={working || !formats?.length}
                onChange={(e) => setFormat(e.target.value as VideoFormat)}
              >
                {formats === null ? <option>Checking…</option> : null}
                {(formats ?? []).map((f) => (
                  <option key={f} value={f}>
                    {FORMATS[f].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="comp-line">
              <span>Quality</span>
              <select
                className="input"
                aria-label="Quality"
                value={quality}
                disabled={working}
                onChange={(e) => setQuality(e.target.value as ExportQuality)}
              >
                {(Object.keys(QUALITY) as ExportQuality[]).map((q) => (
                  <option key={q} value={q}>
                    {QUALITY[q]}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label className="comp-line">
            <span>Transparent</span>
            <input
              type="checkbox"
              checked={transparent}
              disabled={working}
              onChange={(e) => setTransparent(e.target.checked)}
            />
          </label>
        )}
        {kind === "video" ? (
          <p className="comp-loses">
            <span>No transparency.</span>
            <button
              type="button"
              disabled={working}
              onClick={() => {
                setKind("sequence");
                setTransparent(true);
                setRun({ state: "idle" });
              }}
            >
              Keeps transparency: PNG sequence
            </button>
          </p>
        ) : kind === "picture" ? (
          <p className="comp-loses">Only the frame at the playhead.</p>
        ) : null}
        {kind === "sound" ? <p className="comp-loses">WAV · 48 kHz stereo</p> : null}
        {sound && kind === "sequence" ? <p className="comp-loses">No sound.</p> : null}
        {work && kind !== "picture" ? (
          <label className="comp-line">
            <span>Range</span>
            <select
              className="input"
              aria-label="Range"
              value={range}
              disabled={working}
              onChange={(e) => setRange(e.target.value as "all" | "work")}
            >
              <option value="all">Whole composition</option>
              <option value="work">Work area</option>
            </select>
          </label>
        ) : null}
        {blocked ? (
          <p className="field-error" role="alert">
            This device cannot encode video at this size.
          </p>
        ) : null}
        {run.state === "working" ? (
          <div className="comp-progress">
            <progress aria-label="Export progress" value={run.done} max={run.total} />
            <span>
              {kind === "sound"
                ? `${Math.round((run.done / run.total) * 100)} %`
                : `${run.done} / ${run.total}`}
            </span>
          </div>
        ) : null}
        {run.state === "failed" ? (
          <p className="field-error" role="alert">
            {run.message}
          </p>
        ) : null}
        {run.state === "done" ? <p role="status">Saved</p> : null}
        <div className="dialog-actions">
          <Button
            onPress={() => {
              if (working) control.current?.abort();
              else onClose();
            }}
          >
            {working ? "Cancel" : "Close"}
          </Button>
          <Button
            variant="primary"
            isDisabled={working || (kind === "video" && !format)}
            onPress={() => void start()}
          >
            Export
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

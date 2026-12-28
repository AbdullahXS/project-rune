import { audioClips } from "@rune/motion";
import type {
  AnimationType,
  ExportQuality,
  LottieExport,
  StillType,
  VideoFormat,
  WavDepth,
} from "@rune/render";
import { useEffect, useRef, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { renderAssets } from "./assets.ts";
import { useSession } from "./context.tsx";
import { loadEngine } from "./engine.ts";
import { SubtitlesApart } from "./film/SubtitlesApart.tsx";
import { RayTracingFields, useRayTracing } from "./scene/RayTracing.tsx";

const FORMATS: Record<VideoFormat, { label: string; extension: string }> = {
  "mp4-h264": { label: "MP4 · H.264", extension: "mp4" },
  "mp4-hevc": { label: "MP4 · HEVC", extension: "mp4" },
  "mp4-av1": { label: "MP4 · AV1", extension: "mp4" },
  "webm-vp9": { label: "WebM · VP9", extension: "webm" },
  "webm-av1": { label: "WebM · AV1", extension: "webm" },
};

type Kind = "video" | "animation" | "picture" | "sequence" | "sound" | "lottie";
type Range = "all" | "work" | "custom";
type Run =
  | { state: "idle" }
  | { state: "working"; done: number; total: number }
  | { state: "done" }
  | { state: "failed"; message: string };

export const fileName = (name: string, extension: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "composition"}.${extension}`;

const megabytes = (bytes: number) =>
  bytes < 1024 ** 2
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

function Line<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <label className="comp-line">
      <span>{label}</span>
      <select
        className="input"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) =>
          onChange((typeof value === "number" ? Number(e.target.value) : e.target.value) as T)
        }
      >
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function NumberLine({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="comp-line">
      <span>{label}</span>
      <input
        type="number"
        className="input"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        defaultValue={value}
        key={value}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (e.target.value && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </label>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const comp = session.comp();
  const work = session.view.getState().work;
  const [kind, setKind] = useState<Kind>("video");
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState<ExportQuality | "custom">("high");
  const [mbps, setMbps] = useState(12);
  const [formats, setFormats] = useState<VideoFormat[] | null>(null);
  const [format, setFormat] = useState<VideoFormat | null>(null);
  const [animation, setAnimation] = useState<AnimationType>("gif");
  const [still, setStill] = useState<StillType>("png");
  const [imageQuality, setImageQuality] = useState(90);
  const [colours, setColours] = useState(256);
  const [dither, setDither] = useState<"ordered" | "diffusion" | "none">("ordered");
  const [transparent, setTransparent] = useState(false);
  /** 0 keeps the composition's own rate. */
  const [rate, setRate] = useState(0);
  const [range, setRange] = useState<Range>(work ? "work" : "all");
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(comp.duration);
  const [sampleRate, setSampleRate] = useState<44100 | 48000 | 96000>(48000);
  const [depth, setDepth] = useState<WavDepth>(16);
  const [lottie, setLottie] = useState<LottieExport | null>(null);
  const [run, setRun] = useState<Run>({ state: "idle" });
  const rays = useRayTracing(session.editor.getState().doc, comp.id);
  const control = useRef<AbortController | null>(null);
  /** The export before this one, which may still be winding down after it was cancelled. */
  const before = useRef<Promise<void>>(Promise.resolve());
  const width = Math.round(comp.width * scale);
  const height = Math.round(comp.height * scale);
  const working = run.state === "working";
  const sound = audioClips(session.editor.getState().doc, comp).length > 0;
  // An animated picture at full frame rate is enormous, so it starts lower.
  const fps = rate || (kind === "animation" ? Math.min(15, comp.fps) : comp.fps);
  const [start, end] =
    range === "custom"
      ? [Math.min(from, to), Math.max(from, to)]
      : range === "work" && work
        ? work
        : [0, comp.duration];
  const length = Math.max(0, end - start);
  const moving = kind === "video" || kind === "animation" || kind === "sequence";
  const picture = kind === "picture" || kind === "sequence";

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
      .then((engine) => engine.videoFormats(width, height, fps))
      .catch((): VideoFormat[] => [])
      .then((found) => {
        if (gone) return;
        setFormats(found);
        setFormat((old) => (old && found.includes(old) ? old : (found[0] ?? null)));
      });
    return () => {
      gone = true;
    };
  }, [width, height, fps]);

  // A Lottie file is quick to make, so what it loses is known before it is saved.
  useEffect(() => {
    if (kind !== "lottie") return;
    let gone = false;
    setLottie(null);
    const { doc } = session.editor.getState();
    loadEngine()
      .then((engine) =>
        engine.exportLottie({ doc, compositionId: comp.id, assets: renderAssets(() => doc) }),
      )
      .then((made) => !gone && setLottie(made))
      .catch((error: unknown) => {
        if (gone) return;
        setRun({ state: "failed", message: reportError(error, "Lottie export").message });
      });
    return () => {
      gone = true;
    };
  }, [kind, comp.id, session]);

  const begin = () => {
    const controller = new AbortController();
    control.current = controller;
    before.current = make(controller, before.current);
  };
  const make = async (controller: AbortController, ended: Promise<void>) => {
    setRun({ state: "working", done: 0, total: 1 });
    session.view.getState().play(false);
    try {
      // Two at once would hold up the whole page while the graphics chip is busy.
      await ended;
      controller.signal.throwIfAborted();
      const engine = await loadEngine();
      const { doc } = session.editor.getState();
      const request = {
        doc,
        compositionId: comp.id,
        assets: renderAssets(() => doc),
        scale,
        fps,
        signal: controller.signal,
        ...(range !== "all" && { range: { start, end } }),
        onProgress: (done: number, total: number) => {
          if (!controller.signal.aborted) setRun({ state: "working", done, total });
        },
      };
      let blob: Blob;
      let extension: string;
      if (kind === "video") {
        if (!format) return;
        blob = await engine.exportVideo({
          ...request,
          format,
          quality: quality === "custom" ? "high" : quality,
          ...(quality === "custom" && { bitrate: mbps * 1_000_000 }),
        });
        extension = FORMATS[format].extension;
      } else if (kind === "animation") {
        blob = await engine.exportAnimation({
          ...request,
          type: animation,
          transparent,
          colours,
          dither,
          imageQuality,
        });
        extension = animation === "apng" ? "png" : animation;
      } else if (kind === "picture") {
        blob = await engine.exportPicture({
          ...request,
          ...rays.request(),
          // The playhead is in the composition's own frames.
          fps: comp.fps,
          time: session.view.getState().time,
          transparent,
          image: still,
          imageQuality,
        });
        extension = still === "jpeg" ? "jpg" : still;
      } else if (kind === "sound") {
        blob = await engine.exportSound({ ...request, rate: sampleRate, depth });
        extension = "wav";
      } else if (kind === "lottie") {
        if (!lottie) return;
        blob = new Blob([lottie.json], { type: "application/json" });
        extension = "json";
      } else {
        blob = await engine.exportSequence({
          ...request,
          ...rays.request(),
          transparent,
          image: still,
          imageQuality,
        });
        extension = "zip";
      }
      controller.signal.throwIfAborted();
      await getPlatform().files.save(blob, fileName(comp.name, extension));
      if (!controller.signal.aborted) setRun({ state: "done" });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && error.name === "AbortError") {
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
  const opaque = kind === "video" || still === "jpeg";
  const lossy = (picture && still !== "png") || (kind === "animation" && animation === "webp");

  // Only what can be worked out honestly: video by its bitrate, sound and Lottie exactly.
  const estimate =
    kind === "video" && quality === "custom"
      ? `About ${megabytes(((mbps * 1_000_000 + (sound ? 192_000 : 0)) * length) / 8)}`
      : kind === "sound"
        ? megabytes(44 + (length * sampleRate * depth) / 4)
        : kind === "lottie" && lottie
          ? megabytes(lottie.json.length)
          : null;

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
        <Line<Kind>
          label="Export as"
          value={kind}
          disabled={working}
          onChange={(k) => {
            setKind(k);
            setRun({ state: "idle" });
          }}
          options={[
            ["video", "Video"],
            ["animation", "Animated picture"],
            ["picture", "Still frame"],
            ["sequence", "Picture sequence"],
            ...(sound ? [["sound", "Sound"] as const] : []),
            ["lottie", "Lottie"],
          ]}
        />
        {kind === "video" ? (
          <>
            <Line<VideoFormat | "">
              label="Format"
              value={format ?? ""}
              disabled={working || !formats?.length}
              onChange={(f) => setFormat(f || null)}
              options={
                formats === null
                  ? [["", "Checking…"]]
                  : formats.map((f) => [f, FORMATS[f].label] as const)
              }
            />
            <Line
              label="Quality"
              value={quality}
              disabled={working}
              onChange={setQuality}
              options={[
                ["standard", "Standard"],
                ["high", "High"],
                ["master", "Master"],
                ["custom", "Own bitrate"],
              ]}
            />
            {quality === "custom" ? (
              <NumberLine
                label="Megabits a second"
                value={mbps}
                min={0.5}
                max={200}
                step={0.5}
                disabled={working}
                onChange={setMbps}
              />
            ) : null}
          </>
        ) : null}
        {kind === "animation" ? (
          <Line<AnimationType>
            label="Format"
            value={animation}
            disabled={working}
            onChange={setAnimation}
            options={[
              ["gif", "GIF"],
              ["apng", "Animated PNG"],
              ["webp", "Animated WebP"],
            ]}
          />
        ) : null}
        {kind === "animation" && animation === "gif" ? (
          <>
            <Line
              label="Colours"
              value={colours}
              disabled={working}
              onChange={setColours}
              options={[256, 128, 64, 32].map((n) => [n, String(n)] as const)}
            />
            <Line
              label="Dithering"
              value={dither}
              disabled={working}
              onChange={setDither}
              options={[
                ["ordered", "Pattern (steady)"],
                ["diffusion", "Diffusion (finer)"],
                ["none", "None"],
              ]}
            />
          </>
        ) : null}
        {picture ? (
          <Line<StillType>
            label="Format"
            value={still}
            disabled={working}
            onChange={setStill}
            options={[
              ["png", "PNG"],
              ["jpeg", "JPEG"],
              ["webp", "WebP"],
            ]}
          />
        ) : null}
        {lossy ? (
          <NumberLine
            label="Picture quality"
            value={imageQuality}
            min={10}
            max={100}
            disabled={working}
            onChange={setImageQuality}
          />
        ) : null}
        {kind === "sound" || kind === "lottie" ? null : (
          <>
            <Line
              label="Size"
              value={scale}
              disabled={working}
              onChange={setScale}
              options={[...new Set([0.25, 0.5, 1, 2, 4, scale])]
                .sort((a, b) => a - b)
                .map(
                  (s) =>
                    [s, `${Math.round(comp.width * s)} × ${Math.round(comp.height * s)}`] as const,
                )}
            />
            <NumberLine
              label="Width in pixels"
              value={width}
              min={16}
              max={8192}
              disabled={working}
              onChange={(w) => setScale(w / comp.width)}
            />
          </>
        )}
        {moving ? (
          <Line
            label="Frames a second"
            value={rate}
            disabled={working}
            onChange={setRate}
            options={[
              [
                0,
                kind === "animation" ? `${Math.min(15, comp.fps)}` : `As composition (${comp.fps})`,
              ],
              ...[10, 12, 24, 25, 30, 50, 60].map((n) => [n, String(n)] as const),
            ]}
          />
        ) : null}
        {kind === "sound" ? (
          <>
            <Line
              label="Sample rate"
              value={sampleRate}
              disabled={working}
              onChange={setSampleRate}
              options={[
                [44100, "44.1 kHz"],
                [48000, "48 kHz"],
                [96000, "96 kHz"],
              ]}
            />
            <Line
              label="Bit depth"
              value={depth}
              disabled={working}
              onChange={setDepth}
              options={[
                [16, "16-bit"],
                [24, "24-bit"],
                [32, "32-bit float"],
              ]}
            />
          </>
        ) : null}
        {picture || kind === "animation" ? (
          <label className="comp-line">
            <span>Transparent</span>
            <input
              type="checkbox"
              checked={transparent && !opaque}
              disabled={working || (picture && opaque)}
              onChange={(e) => setTransparent(e.target.checked)}
            />
          </label>
        ) : null}
        {kind !== "picture" && kind !== "lottie" ? (
          <Line<Range>
            label="Range"
            value={range}
            disabled={working}
            onChange={setRange}
            options={[
              ["all", "Whole composition"],
              ...(work ? [["work", "Work area"] as const] : []),
              ["custom", "Between two times"],
            ]}
          />
        ) : null}
        {range === "custom" && kind !== "picture" && kind !== "lottie" ? (
          <>
            <NumberLine
              label="From second"
              value={from}
              min={0}
              max={comp.duration}
              step={0.1}
              disabled={working}
              onChange={setFrom}
            />
            <NumberLine
              label="To second"
              value={to}
              min={0}
              max={comp.duration}
              step={0.1}
              disabled={working}
              onChange={setTo}
            />
          </>
        ) : null}
        {kind === "picture" || kind === "sequence" ? (
          <RayTracingFields rays={rays} working={working} />
        ) : null}
        {kind === "video" ? (
          <p className="comp-loses">
            <span>No transparency.</span>
            <button
              type="button"
              disabled={working}
              onClick={() => {
                setKind("sequence");
                setStill("png");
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
        {kind === "sound" ? null : <SubtitlesApart comp={comp} disabled={working} />}
        {sound && (kind === "sequence" || kind === "animation" || kind === "lottie") ? (
          <p className="comp-loses">No sound.</p>
        ) : null}
        {kind === "lottie" ? (
          lottie ? (
            lottie.lost.length ? (
              <div className="comp-lost">
                <p>Not in the Lottie file:</p>
                <ul>
                  {lottie.lost.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="comp-loses">Everything in this composition is in the file.</p>
            )
          ) : (
            <p className="comp-loses">Checking…</p>
          )
        ) : null}
        {estimate ? <p className="comp-loses">{estimate}</p> : null}
        {blocked ? (
          <p className="field-error" role="alert">
            This device cannot encode video at this size.
          </p>
        ) : null}
        {run.state === "working" ? (
          <div className="comp-progress">
            <progress aria-label="Export progress" value={run.done} max={run.total} />
            <span>
              {kind === "sound" || (kind === "picture" && rays.on)
                ? `${Math.round((run.done / run.total) * 100)} %`
                : `${Math.floor(run.done)} / ${run.total}`}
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
              if (!working) return onClose();
              // The graphics chip may need a while to end what it was given; nobody waits for that.
              control.current?.abort();
              setRun({ state: "idle" });
            }}
          >
            {working ? "Cancel" : "Close"}
          </Button>
          <Button
            variant="primary"
            isDisabled={
              working ||
              (kind === "video" && !format) ||
              (kind === "lottie" && !lottie) ||
              (kind !== "picture" && kind !== "lottie" && length <= 0)
            }
            onPress={begin}
          >
            Export
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

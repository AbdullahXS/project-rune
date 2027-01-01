import { audioClips } from "@rune/motion";
import type {
  AnimationType,
  ExportQuality,
  FilmSound,
  LottieExport,
  StillType,
  VideoFormat,
  WavDepth,
} from "@rune/render";
import { useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { canWrite } from "../../platform/web-canvas.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { exportedAssets } from "../assets.ts";
import { useSession } from "../context.tsx";
import { loadEngine } from "../engine.ts";
import { SubtitlesApart } from "../film/SubtitlesApart.tsx";
import { RayTracingFields, useRayTracing } from "../scene/RayTracing.tsx";
import { showExports } from "./ExportsButton.tsx";
import { canStream, chooseFile, roomLeft } from "./file.ts";
import type { Order, What } from "./order.ts";
import { enqueue } from "./queue.ts";

const FORMATS: Record<VideoFormat, { label: string; extension: string }> = {
  "mp4-h264": { label: "MP4 · H.264", extension: "mp4" },
  "mp4-hevc": { label: "MP4 · HEVC", extension: "mp4" },
  "mp4-av1": { label: "MP4 · AV1", extension: "mp4" },
  "webm-vp9": { label: "WebM · VP9", extension: "webm" },
  "webm-av1": { label: "WebM · AV1", extension: "webm" },
};

/** The one kind of film with a see-through background; the engine has the same. */
const CLEAR: VideoFormat = "webm-vp9";

type Kind = "video" | "animation" | "picture" | "sequence" | "sound" | "lottie";
type Range = "all" | "work" | "custom";
export const fileName = (name: string, extension: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "composition"}.${extension}`;

/** What the file will be, when its sound cannot go into an MP4 here. */
const inMov = (format: VideoFormat, sound: FilmSound | null | undefined) =>
  sound === "pcm-s16" ? FORMATS[format].label.replace("MP4", "MOV") : FORMATS[format].label;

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

/** The dialog comes back as it was when something was last exported, until Rune is closed. */
let last = {
  kind: "video" as Kind,
  scale: 1,
  quality: "high" as ExportQuality | "custom",
  mbps: 12,
  format: null as VideoFormat | null,
  animation: "gif" as AnimationType,
  still: "png" as StillType,
  imageQuality: 90,
  colours: 256,
  dither: "ordered" as "ordered" | "diffusion" | "none",
  transparent: false,
  /** Of a film: asked for apart, because it decides about the format. */
  clear: false,
  /** 0 keeps the composition's own rate. */
  rate: 0,
  sampleRate: 48000 as 44100 | 48000 | 96000,
  depth: 16 as WavDepth,
};

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const comp = session.comp();
  const work = session.view.getState().work;
  const sound = audioClips(session.editor.getState().doc, comp).length > 0;
  const [kind, setKind] = useState(last.kind === "sound" && !sound ? "video" : last.kind);
  const [scale, setScale] = useState(last.scale);
  const [quality, setQuality] = useState(last.quality);
  const [mbps, setMbps] = useState(last.mbps);
  const [formats, setFormats] = useState<VideoFormat[] | null>(null);
  const [picked, setPicked] = useState(last.format);
  const [wantsClear, setWantsClear] = useState(last.clear);
  const canClear = formats?.includes(CLEAR) ?? false;
  const clear = kind === "video" && wantsClear && canClear;
  const format = clear ? CLEAR : picked;
  const [animation, setAnimation] = useState(last.animation);
  const [still, setStill] = useState(last.still);
  const [imageQuality, setImageQuality] = useState(last.imageQuality);
  const [colours, setColours] = useState(last.colours);
  const [dither, setDither] = useState(last.dither);
  const [transparent, setTransparent] = useState(last.transparent);
  const [rate, setRate] = useState(last.rate);
  const [range, setRange] = useState<Range>(work ? "work" : "all");
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(comp.duration);
  const [sampleRate, setSampleRate] = useState(last.sampleRate);
  const [depth, setDepth] = useState(last.depth);
  /** What the sound becomes in this format; undefined until that is known. */
  const [soundAs, setSoundAs] = useState<FilmSound | null | undefined>(null);
  const [lottie, setLottie] = useState<LottieExport | null>(null);
  /** Why nothing can be exported as it is. */
  const [problem, setProblem] = useState<string | null>(null);
  /** The window that asks where to save is open. */
  const [asking, setAsking] = useState(false);
  /** False where a film has to stay in memory until it is done. */
  const [streams, setStreams] = useState(true);
  /** The film as it was chosen needs more room than the browser gives. */
  const [tight, setTight] = useState(false);
  const rays = useRayTracing(session.editor.getState().doc, comp.id);
  const width = Math.round(comp.width * scale);
  const height = Math.round(comp.height * scale);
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

  useEffect(() => void canStream().then(setStreams), []);

  useEffect(() => {
    let gone = false;
    setFormats(null);
    loadEngine()
      .then((engine) => engine.videoFormats(width, height, fps, sound))
      .catch((): VideoFormat[] => [])
      .then((found) => {
        if (gone) return;
        setFormats(found);
        setPicked((old) => (old && found.includes(old) ? old : (found[0] ?? null)));
      });
    return () => {
      gone = true;
    };
  }, [width, height, fps, sound]);

  // Not every browser has the usual encoder for sound; what the film gets instead is said below.
  useEffect(() => {
    setSoundAs(sound && format ? undefined : null);
    if (!sound || !format) return;
    let gone = false;
    loadEngine()
      .then((engine) => engine.soundIn(format))
      .then((found) => !gone && setSoundAs(found))
      .catch((error: unknown) => {
        reportError(error, "sound formats");
        // The export itself says what is wrong.
        if (!gone) setSoundAs(null);
      });
    return () => {
      gone = true;
    };
  }, [sound, format]);

  // A Lottie file is quick to make, so what it loses is known before it is saved.
  useEffect(() => {
    if (kind !== "lottie") return;
    let gone = false;
    setLottie(null);
    const { doc } = session.editor.getState();
    loadEngine()
      .then((engine) =>
        engine.exportLottie({ doc, compositionId: comp.id, assets: exportedAssets(() => doc) }),
      )
      .then((made) => !gone && setLottie(made))
      .catch((error: unknown) => {
        if (gone) return;
        setProblem(reportError(error, "Lottie export").message);
      });
    return () => {
      gone = true;
    };
  }, [kind, comp.id, session]);

  // Said before the work begins: a long film would otherwise stop near its end.
  useEffect(() => {
    setTight(false);
    if (kind !== "video" || !format) return;
    let gone = false;
    void (async () => {
      const [engine, left] = await Promise.all([loadEngine(), roomLeft()]);
      if (gone || left === null) return;
      const bits =
        quality === "custom"
          ? mbps * 1_000_000
          : engine.bitrate(format, quality, width, height, fps);
      setTight(((bits + (sound ? 192_000 : 0)) * length) / 8 > left);
    })().catch((error: unknown) => reportError(error, "room for a film"));
    return () => {
      gone = true;
    };
  }, [kind, format, quality, mbps, width, height, fps, length, sound]);

  /** What was chosen, with the file ending it leads to; null while it is still being worked out. */
  const chosen = (): { what: What; extension: string } | null => {
    const image = still === "jpeg" ? "jpg" : still;
    const pictures = {
      image: still,
      imageQuality,
      transparent,
      ...rays.request(),
    };
    switch (kind) {
      case "video":
        if (!format) return null;
        return {
          what: {
            kind,
            format,
            quality: quality === "custom" ? "high" : quality,
            ...(quality === "custom" && { bitrate: mbps * 1_000_000 }),
            ...(clear && { transparent: true }),
          },
          // Sound without an encoder comes in a MOV.
          extension:
            soundAs === "pcm-s16" && format.startsWith("mp4") ? "mov" : FORMATS[format].extension,
        };
      case "animation":
        return {
          what: { kind, type: animation, transparent, colours, dither, imageQuality },
          extension: animation === "apng" ? "png" : animation,
        };
      case "picture":
        return {
          what: { kind, time: session.view.getState().time, ...pictures },
          extension: image,
        };
      case "sequence":
        return { what: { kind, ...pictures }, extension: "zip" };
      case "sound":
        return { what: { kind, rate: sampleRate, depth }, extension: "wav" };
      case "lottie":
        return lottie && { what: { kind, json: lottie.json }, extension: "json" };
    }
  };

  const begin = async () => {
    const choice = chosen();
    if (!choice) return;
    const order: Order = {
      doc: session.editor.getState().doc,
      compositionId: comp.id,
      name: fileName(comp.name, choice.extension),
      scale,
      // The playhead is in the composition's own frames.
      fps: kind === "picture" ? comp.fps : fps,
      ...(range !== "all" && { range: { start, end } }),
      what: choice.what,
    };
    setAsking(true);
    try {
      const file = await chooseFile(order.name, {
        doc: order.doc,
        parts: [order.compositionId],
      });
      if (!file) return;
      last = {
        kind,
        scale,
        quality,
        mbps,
        format: picked,
        clear: wantsClear,
        animation,
        still,
        imageQuality,
        colours,
        dither,
        transparent,
        rate,
        sampleRate,
        depth,
      };
      showExports();
      enqueue(order, file);
      onClose();
    } catch (error) {
      setProblem(reportError(error, "composition export").message);
    } finally {
      setAsking(false);
    }
  };

  const blocked = kind === "video" && formats !== null && formats.length === 0;
  const opaque = still === "jpeg";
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
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <div className="stack">
        <Line<Kind>
          label="Export as"
          value={kind}
          disabled={asking}
          onChange={(k) => {
            setKind(k);
            setProblem(null);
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
              disabled={asking || !formats?.length || clear}
              onChange={(f) => setPicked(f || null)}
              options={
                formats === null
                  ? [["", "Checking…"]]
                  : formats.map((f) => [f, inMov(f, soundAs)] as const)
              }
            />
            <Line
              label="Quality"
              value={quality}
              disabled={asking}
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
                disabled={asking}
                onChange={setMbps}
              />
            ) : null}
          </>
        ) : null}
        {kind === "animation" ? (
          <Line<AnimationType>
            label="Format"
            value={animation}
            disabled={asking}
            onChange={setAnimation}
            options={[
              ["gif", "GIF"],
              ["apng", "Animated PNG"],
              ...(canWrite("image/webp") ? [["webp", "Animated WebP"] as const] : []),
            ]}
          />
        ) : null}
        {kind === "animation" && animation === "gif" ? (
          <>
            <Line
              label="Colours"
              value={colours}
              disabled={asking}
              onChange={setColours}
              options={[256, 128, 64, 32].map((n) => [n, String(n)] as const)}
            />
            <Line
              label="Dithering"
              value={dither}
              disabled={asking}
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
            disabled={asking}
            onChange={setStill}
            options={[
              ["png", "PNG"],
              ["jpeg", "JPEG"],
              ...(canWrite("image/webp") ? [["webp", "WebP"] as const] : []),
            ]}
          />
        ) : null}
        {lossy ? (
          <NumberLine
            label="Picture quality"
            value={imageQuality}
            min={10}
            max={100}
            disabled={asking}
            onChange={setImageQuality}
          />
        ) : null}
        {kind === "sound" || kind === "lottie" ? null : (
          <>
            <Line
              label="Size"
              value={scale}
              disabled={asking}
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
              disabled={asking}
              onChange={(w) => setScale(w / comp.width)}
            />
          </>
        )}
        {moving ? (
          <Line
            label="Frames a second"
            value={rate}
            disabled={asking}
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
              disabled={asking}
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
              disabled={asking}
              onChange={setDepth}
              options={[
                [16, "16-bit"],
                [24, "24-bit"],
                [32, "32-bit float"],
              ]}
            />
          </>
        ) : null}
        {kind === "video" && canClear ? (
          <label className="comp-line">
            <span>Transparent</span>
            <input
              type="checkbox"
              checked={clear}
              disabled={asking}
              onChange={(e) => setWantsClear(e.target.checked)}
            />
          </label>
        ) : null}
        {picture || kind === "animation" ? (
          <label className="comp-line">
            <span>Transparent</span>
            <input
              type="checkbox"
              checked={transparent && !(picture && opaque)}
              disabled={asking || (picture && opaque)}
              onChange={(e) => setTransparent(e.target.checked)}
            />
          </label>
        ) : null}
        {kind !== "picture" && kind !== "lottie" ? (
          <Line<Range>
            label="Range"
            value={range}
            disabled={asking}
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
              disabled={asking}
              onChange={setFrom}
            />
            <NumberLine
              label="To second"
              value={to}
              min={0}
              max={comp.duration}
              step={0.1}
              disabled={asking}
              onChange={setTo}
            />
          </>
        ) : null}
        {kind === "picture" || kind === "sequence" ? <RayTracingFields rays={rays} /> : null}
        {kind === "video" && clear ? (
          <p className="comp-loses">
            Chrome, Edge and Firefox show it see-through; Safari does not.
          </p>
        ) : kind === "video" ? (
          <p className="comp-loses">
            <span>No transparency.</span>
            <button
              type="button"
              disabled={asking}
              onClick={() => {
                setKind("sequence");
                setStill("png");
                setTransparent(true);
                setProblem(null);
              }}
            >
              Keeps transparency: PNG sequence
            </button>
          </p>
        ) : kind === "picture" ? (
          <p className="comp-loses">Only the frame at the playhead.</p>
        ) : null}
        {kind === "sound" ? null : (
          <SubtitlesApart doc={session.editor.getState().doc} comp={comp} disabled={asking} />
        )}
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
        {kind === "video" && soundAs === "opus" && format?.startsWith("mp4") ? (
          <p className="comp-loses">Sound as Opus: some players stay silent.</p>
        ) : null}
        {blocked && typeof VideoEncoder === "undefined" ? (
          <p className="comp-loses" role="alert">
            <span>This browser cannot write video.</span>
            <button type="button" onClick={() => setKind("animation")}>
              Animated picture
            </button>
            <button type="button" onClick={() => setKind("sequence")}>
              Picture sequence
            </button>
          </p>
        ) : blocked ? (
          <p className="field-error" role="alert">
            This device cannot encode video at this size.
          </p>
        ) : null}
        {kind === "video" && !streams ? (
          <p className="comp-loses">
            This browser keeps the film in memory until it is done. A long one may not fit.
          </p>
        ) : null}
        {kind === "video" && tight ? (
          <p className="comp-loses" role="status">
            This browser may not have enough room for this film. A private window has less.
          </p>
        ) : null}
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={
              asking ||
              (kind === "video" && (!format || soundAs === undefined)) ||
              (kind === "lottie" && !lottie) ||
              (kind !== "picture" && kind !== "lottie" && length <= 0)
            }
            onPress={() => void begin()}
          >
            Export
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

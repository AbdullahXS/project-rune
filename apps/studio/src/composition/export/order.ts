import type { Composition, RuneDocument } from "@rune/document";
import type {
  AnimationType,
  ExportQuality,
  StillType,
  TraceOptions,
  VideoFormat,
  WavDepth,
} from "@rune/render";
import { renderAssets } from "../assets.ts";
import type { Engine } from "../engine.ts";
import type { TargetFile } from "./file.ts";

interface Pictures {
  image: StillType;
  imageQuality: number;
  transparent: boolean;
  traced?: TraceOptions;
}

/** What to make, as it was chosen. */
export type What =
  | {
      kind: "video";
      format: VideoFormat;
      quality: ExportQuality;
      bitrate?: number;
      transparent?: boolean;
    }
  | {
      kind: "animation";
      type: AnimationType;
      transparent: boolean;
      colours: number;
      dither: "ordered" | "diffusion" | "none";
      imageQuality: number;
    }
  | ({ kind: "picture"; time: number } & Pictures)
  | ({ kind: "sequence" } & Pictures)
  | { kind: "sound"; rate: 44100 | 48000 | 96000; depth: WavDepth }
  | { kind: "lottie"; json: string };

/** An export with the design as it was when it was asked for: work on it goes on meanwhile. */
export interface Order {
  doc: RuneDocument;
  compositionId: Composition["id"];
  /** Of the file, with its ending. */
  name: string;
  scale: number;
  fps: number;
  range?: { start: number; end: number };
  what: What;
}

export interface Hooks {
  signal: AbortSignal;
  onProgress(done: number, total: number): void;
  onPreview(picture: ImageBitmap): void;
  pause(): Promise<void>;
}

/** Makes it into `file` and returns its MIME type. */
export async function make(
  engine: Engine,
  order: Order,
  file: TargetFile,
  hooks: Hooks,
): Promise<string> {
  const { doc, compositionId, scale, fps, range, what } = order;
  const request = {
    doc,
    compositionId,
    assets: renderAssets(() => doc),
    scale,
    fps,
    ...(range && { range }),
    signal: hooks.signal,
    onProgress: hooks.onProgress,
    pause: hooks.pause,
  };
  const { onPreview } = hooks;
  const whole = async (blob: Blob) => {
    await file.write(new Uint8Array(await blob.arrayBuffer()), 0);
    return blob.type;
  };
  switch (what.kind) {
    case "video":
      return engine.writeVideo({ ...request, ...what }, file);
    case "sequence":
      return engine.writeSequence({ ...request, ...what, onPreview }, file);
    case "sound":
      return engine.writeSound({ ...request, ...what }, file);
    case "animation":
      return whole(await engine.exportAnimation({ ...request, ...what }));
    case "picture":
      return whole(await engine.exportPicture({ ...request, ...what, onPreview }));
    case "lottie":
      return whole(new Blob([what.json], { type: "application/json" }));
  }
}

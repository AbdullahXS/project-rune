/** One film of a project as a file, by the same export as in the Studio. */
import type { Composition, RuneDocument } from "@rune/document";
import { audioClips } from "@rune/motion";
import type { VideoFormat } from "@rune/render";
import { renderAssets } from "../composition/assets.ts";
import { loadEngine } from "../composition/engine.ts";

/** What every browser and phone plays comes first. */
const PLAYABLE: VideoFormat[] = ["mp4-h264", "webm-vp9", "webm-av1", "mp4-av1"];

export class NoEncoder extends Error {
  override name = "NoEncoder";
  constructor() {
    super("This device can't make films. Try another browser.");
  }
}

export interface FilmFile {
  blob: Blob;
  extension: "mp4" | "webm" | "mov";
  width: number;
  height: number;
}

export async function filmFile(
  doc: RuneDocument,
  comp: Composition,
  options: {
    scale: number;
    quality: "standard" | "high";
    signal?: AbortSignal | undefined;
    onProgress?: ((done: number) => void) | undefined;
  },
): Promise<FilmFile> {
  const engine = await loadEngine();
  const even = (side: number) => Math.max(2, 2 * Math.floor((side * options.scale) / 2));
  const [width, height] = [even(comp.width), even(comp.height)];
  const sound = audioClips(doc, comp).length > 0;
  const usable = await engine.videoFormats(width, height, comp.fps, sound);
  let format = PLAYABLE.find((f) => usable.includes(f));
  // Without an AAC encoder the sound would come in a MOV, which many browsers refuse.
  if (sound && format === "mp4-h264" && (await engine.soundIn(format)) === "pcm-s16")
    format = PLAYABLE.find((f) => f.startsWith("webm") && usable.includes(f)) ?? format;
  if (!format) throw new NoEncoder();
  const blob = await engine.exportVideo({
    doc,
    compositionId: comp.id,
    assets: renderAssets(() => doc),
    scale: options.scale,
    fps: comp.fps,
    format,
    quality: options.quality,
    ...(options.signal && { signal: options.signal }),
    onProgress: (done: number, total: number) => options.onProgress?.(done / total),
  });
  const extension =
    blob.type === "video/quicktime" ? "mov" : format.startsWith("webm") ? "webm" : "mp4";
  return { blob, extension, width, height };
}

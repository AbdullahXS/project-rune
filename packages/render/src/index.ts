import { CompositionRenderer } from "./renderer.ts";
import type { RenderAssets, Renderer } from "./types.ts";

export { PEAK_RATE, type Peaks, peakColumns, peaks } from "./audio/peaks.ts";
export { type AudioPlayer, createAudioPlayer, type PlayOptions } from "./audio/player.ts";
export { blendColor, composite } from "./blend.ts";
export { contentBounds, measureText } from "./bounds.ts";
export { exportPicture, exportSequence } from "./export/picture.ts";
export { exportSound } from "./export/sound.ts";
export { exportVideo, videoFormats } from "./export/video.ts";
export { MediaError, type MediaProbe, probeMedia } from "./media/probe.ts";
export * from "./types.ts";

export function createRenderer(options: {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  assets: RenderAssets;
}): Renderer {
  return new CompositionRenderer(options.canvas, options.assets);
}

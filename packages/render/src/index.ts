import { CompositionRenderer } from "./renderer.ts";
import type { RenderAssets, Renderer } from "./types.ts";

export { PEAK_RATE, type Peaks, peakColumns, peaks } from "./audio/peaks.ts";
export { type AudioPlayer, createAudioPlayer, type PlayOptions } from "./audio/player.ts";
export { type WavDepth, wavHeader, wavSamples } from "./audio/wav.ts";
export { blendColor, composite } from "./blend.ts";
export { contentBounds, measureText } from "./bounds.ts";
export {
  type AnimationType,
  exportAnimation,
  MAX_ANIMATION_FRAMES,
} from "./export/animation.ts";
export { exportLottie, type LottieExport } from "./export/lottie.ts";
export { type FileOut, MemoryOut } from "./export/out.ts";
export { exportPicture, exportSequence, type StillType, writeSequence } from "./export/picture.ts";
export { exportSound, type FilmSound, writeSound } from "./export/sound.ts";
export { bitrate, exportVideo, soundIn, videoFormats, writeVideo } from "./export/video.ts";
export { LookError, type Lut, lookAt, readCube } from "./look/cube.ts";
export { MediaError, type MediaProbe, probeMedia } from "./media/probe.ts";
export * from "./types.ts";

export function createRenderer(options: {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  assets: RenderAssets;
}): Renderer {
  return new CompositionRenderer(options.canvas, options.assets);
}

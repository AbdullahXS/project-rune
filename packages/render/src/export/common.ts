import { PRESENT } from "../gpu/passes.ts";
import { CompositionRenderer } from "../renderer.ts";
import {
  ExportError,
  type ExportRequest,
  type RenderOptions,
  type TraceOptions,
} from "../types.ts";

export interface Session {
  renderer: CompositionRenderer;
  width: number;
  height: number;
  fps: number;
  /** First frame of the range and how many there are. */
  first: number;
  frames: number;
  check(): void;
  close(): void;
}

export const abortReason = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException("The export was cancelled.", "AbortError");

let offPage: boolean | undefined;
/** Safari before 17 gives WebGL only to a canvas of the page, which then is in no document. */
function drawing(): HTMLCanvasElement | OffscreenCanvas {
  if (offPage === undefined) {
    const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
    offPage = gl !== null;
    // Browsers keep only a few of these at a time.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  if (offPage || typeof document === "undefined") return new OffscreenCanvas(1, 1);
  return document.createElement("canvas");
}

/**
 * A renderer of its own for an export, with the size checked and everything loaded. It never
 * touches the preview's canvas. `even` rounds the size down to even numbers for 4:2:0 video.
 */
export async function openSession(request: ExportRequest, even: boolean): Promise<Session> {
  const { doc, compositionId, scale, signal } = request;
  const check = () => {
    if (signal?.aborted) throw abortReason(signal);
  };
  check();
  const comp = doc.compositions?.[compositionId];
  if (!comp) throw new ExportError("missing", "This composition no longer exists.");
  if (!(scale > 0) || !Number.isFinite(scale)) {
    throw new ExportError("unsupported", "The export scale must be a positive number.");
  }
  let width = Math.max(1, Math.round(comp.width * scale));
  let height = Math.max(1, Math.round(comp.height * scale));
  // H.264 and other 4:2:0 video needs even sides: an odd side loses its last row or column.
  if (even) {
    width = Math.max(2, width - (width % 2));
    height = Math.max(2, height - (height % 2));
  }
  const start = Math.max(0, request.range?.start ?? 0);
  const end = Math.min(comp.duration, request.range?.end ?? comp.duration);
  const fps = request.fps ?? comp.fps;
  if (!(fps >= 1 && fps <= 240)) {
    throw new ExportError("unsupported", "The frame rate must be between 1 and 240.");
  }
  const first = Math.round(start * fps);
  const frames = Math.round(end * fps) - first;
  const canvas = drawing();
  const renderer = new CompositionRenderer(canvas, request.assets);
  const close = () => {
    renderer.release();
    canvas.width = canvas.height = 0;
  };
  try {
    const max = renderer.limits.maxSize;
    if (width > max || height > max) {
      throw new ExportError(
        "too-large",
        `${width} × ${height} is more than this graphics chip can draw (${max} px a side). Choose a smaller size.`,
      );
    }
    canvas.width = width;
    canvas.height = height;
    renderer.setDocument(doc);
    const { missing } = await renderer.prepare(compositionId);
    check();
    if (missing.length) {
      throw new ExportError(
        "missing",
        `Not on this device: ${missing.join(", ")}. Add it, then export again.`,
      );
    }
  } catch (error) {
    close();
    throw error;
  }
  return {
    renderer,
    width,
    height,
    fps,
    first,
    frames: Math.max(1, frames),
    check,
    close,
  };
}

/** Lets the page breathe between frames, without the throttling timers have in hidden tabs. */
export const yieldToPage = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

/** Between two frames: the page first, then whatever the host wants to wait for. */
export async function breathe({ pause }: ExportRequest): Promise<void> {
  await yieldToPage();
  await pause?.();
}

/** Times one frame is drawn before giving up, and how long the graphics chip may take to return. */
const TRIES = 4;
const PATIENCE = 20_000;

/** Ray tracing of an exported frame: how far it is, and what it looks like so far. */
export interface Tracing extends TraceOptions {
  onProgress?(share: number): void;
  onPreview?(picture: ImageBitmap): void;
}
/** Milliseconds of work between looks at a cancel button, and from one preview to the next. */
const TURN = 120;
const LOOK = 1500;

/** Follows light paths until the frame is finished. False when the graphics chip was reset. */
async function trace(
  { renderer, width, height, check }: Session,
  compositionId: string,
  time: number,
  options: RenderOptions,
  { onProgress, onPreview }: Tracing,
): Promise<boolean> {
  // Begins the work: until there is something to see, quick pictures will do.
  const quick = { ...options, sceneSamples: 4 };
  renderer.withFrame(compositionId, time, quick, width, height, () => {});
  let next = performance.now() + LOOK / 3;
  for (;;) {
    const share = await renderer.refine(TURN);
    check();
    if (renderer.lost) return false;
    onProgress?.(share);
    if (share >= 1) return true;
    if (!onPreview || performance.now() < next) continue;
    const began = performance.now();
    renderer.withFrame(compositionId, time, quick, width, height, (target, gpu) => {
      gpu.pass(PRESENT, { uTex: target.texture, uOpaque: 0, uDither: 1 }, null);
    });
    const shrink = Math.min(1, 720 / Math.max(width, height));
    const picture = await createImageBitmap(renderer.canvas, {
      resizeWidth: Math.max(1, Math.round(width * shrink)),
      resizeHeight: Math.max(1, Math.round(height * shrink)),
    });
    if (renderer.lost) return false;
    onPreview(picture);
    // Looking must not take longer than working, however large the picture.
    next = performance.now() + Math.max(LOOK, (performance.now() - began) * 10);
  }
}

/**
 * Draws one frame for export at full quality and reads it back as floats, rows from the top. When
 * the graphics chip is reset on the way, it waits for it and draws the frame again: nobody should
 * lose an hour of rendering to a driver.
 */
export async function readFrame(
  session: Session,
  compositionId: string,
  scale: number,
  time: number,
  transparent: boolean,
  sceneSamples: number,
  tracing?: Tracing,
): Promise<Float32Array> {
  const { renderer, width, height } = session;
  const options: RenderOptions = {
    scale,
    transparent,
    sceneSamples,
    ...(tracing && { traced: { samples: tracing.samples, clean: tracing.clean } }),
  };
  for (let attempt = 0; attempt < TRIES; attempt++) {
    if (!(await renderer.alive(PATIENCE))) break;
    session.check();
    try {
      await renderer.ready(compositionId, time);
    } catch (error) {
      // Decoders die with the graphics process, sometimes noticed before the chip itself.
      if (attempt < TRIES - 1) continue;
      const reason = error instanceof Error ? error.message : String(error);
      throw new ExportError("failed", `The footage could not be decoded: ${reason}`);
    }
    let pixels: Float32Array | null = null;
    try {
      if (tracing && !(await trace(session, compositionId, time, options, tracing))) continue;
      renderer.withFrame(compositionId, time, options, width, height, (target, gpu) => {
        pixels = gpu.read(target);
      });
    } catch (error) {
      // Creating programs or buffers fails in odd ways while the chip is gone.
      if (!renderer.lost) throw error;
    }
    if (pixels && !renderer.lost) return pixels;
  }
  throw new ExportError("failed", "The graphics chip stopped during the export. Try again.");
}

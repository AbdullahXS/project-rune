/** Reads the camera's movement out of a video file. Runs in a worker, one frame at a time. */
import { type CameraPath, MOST_CAMERA_STEPS, packCameraPath } from "@rune/document";
import { VideoSampleSink } from "mediabunny";
import { context2d, createCanvas } from "../canvas.ts";
import { openInput, startOf } from "../media/open.ts";
import { CameraTracker } from "./motion.ts";

/** Longest side of the pictures looked at: a twentieth of a pixel there is plenty. */
const SIDE = 640;

export interface CameraRequest {
  file: Blob;
  /** The stretch of the file that is used, in seconds. */
  from: number;
  to: number;
  signal?: AbortSignal;
  /** 0 to 1. */
  onStep?(share: number): void;
}

/**
 * Even steps on which every frame has a place of its own, from the moments the frames begin.
 * Phones write moments that wander and leave frames out, so the average alone will not do.
 */
export function evenSteps(begins: readonly number[]): { from: number; step: number; at: number[] } {
  const from = Math.max(0, begins[0] ?? 0);
  const span = Math.max(0, (begins.at(-1) ?? 0) - from);
  let step = span / Math.max(1, begins.length - 1);
  if (begins.some((t, i) => Math.abs(t - from - i * step) > step * 0.4)) {
    // All but a few odd gaps are at least this long.
    const gaps = begins.slice(1).map((t, i) => t - (begins[i] as number));
    gaps.sort((a, b) => a - b);
    step = Math.min(step, gaps[Math.floor(gaps.length / 100)] as number);
  }
  step = Math.min(2, Math.max(0.001, span / (MOST_CAMERA_STEPS - 2), step));
  return { from, step, at: begins.map((t) => Math.max(0, Math.round((t - from) / step))) };
}

/** The values of the frames on their steps, evenly between them where a step has no frame. */
function spread(values: readonly number[], at: readonly number[]): number[] {
  const out = [values[0] ?? 0];
  for (const [i, v] of values.entries()) {
    const [last, to] = [out.length - 1, at[i] as number];
    const before = out[last] as number;
    for (let k = last + 1; k < to; k++) {
      out[k] = before + ((v - before) * (k - last)) / (to - last);
    }
    out[to] = v;
  }
  if (out.length < 2) out.push(out[0] as number);
  return out;
}

/**
 * Movement added up since the first frame, in pixels of the footage, radians and log of size. The
 * entry nearest to the moment a frame begins is that frame's own.
 */
export async function cameraPath(request: CameraRequest): Promise<CameraPath> {
  const { file, signal } = request;
  const input = openInput(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("undecodable");
    const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()];
    const by = Math.min(1, SIDE / Math.max(w, h));
    const width = Math.max(2, Math.round(w * by));
    const height = Math.max(2, Math.round(h * by));
    const context = context2d(createCanvas(width, height));
    context.imageSmoothingQuality = "high";
    const origin = await startOf(input);
    const span = Math.max(1e-6, request.to - request.from);
    const begins: number[] = [];
    const sums = {
      x: [] as number[],
      y: [] as number[],
      angle: [] as number[],
      scale: [] as number[],
    };
    const tracker = new CameraTracker();
    const sum = { x: 0, y: 0, angle: 0, scale: 0 };
    const sink = new VideoSampleSink(track);
    // From the frame that shows at the start, each one once.
    for await (const sample of sink.samples(origin + request.from, origin + request.to)) {
      try {
        signal?.throwIfAborted();
        sample.draw(context, 0, 0, width, height);
        begins.push(sample.timestamp - origin);
      } finally {
        sample.close();
      }
      const { data } = context.getImageData(0, 0, width, height);
      const grey = new Float32Array(width * height);
      for (let i = 0; i < grey.length; i++) {
        const p = i * 4;
        grey[i] =
          ((data[p] as number) * 0.2126 +
            (data[p + 1] as number) * 0.7152 +
            (data[p + 2] as number) * 0.0722) /
          255;
      }
      const moved = tracker.next({ data: grey, width, height });
      sum.x += moved.x / by;
      sum.y += moved.y / by;
      sum.angle += moved.angle;
      sum.scale += moved.scale;
      for (const k of ["x", "y", "angle", "scale"] as const) sums[k].push(sum[k]);
      const share = ((begins.at(-1) as number) - request.from) / span;
      request.onStep?.(Math.min(1, Math.max(0, share)));
    }
    const { from, step, at } = evenSteps(begins);
    return packCameraPath({
      from: Math.round(from * 1e6) / 1e6,
      step,
      x: spread(sums.x, at),
      y: spread(sums.y, at),
      angle: spread(sums.angle, at),
      scale: spread(sums.scale, at),
    });
  } finally {
    input.dispose();
  }
}

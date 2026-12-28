/** Reads the camera's movement out of a video file. Runs in a worker, one frame at a time. */
import { VideoSampleSink } from "mediabunny";
import { context2d, createCanvas } from "../canvas.ts";
import { openInput, startOf } from "../media/open.ts";
import { CameraTracker } from "./motion.ts";

/** Longest side of the pictures looked at: a twentieth of a pixel there is plenty. */
const SIDE = 640;
/** Entries a path may have; longer footage is looked at less often. */
export const MOST_STEPS = 40000;

export interface CameraRequest {
  file: Blob;
  /** The stretch of the file that is used, in seconds. */
  from: number;
  to: number;
  signal?: AbortSignal;
  /** 0 to 1. */
  onStep?(share: number): void;
}

/** Movement added up since the first entry, in pixels of the footage, radians and log of size. */
export interface CameraPath {
  from: number;
  step: number;
  x: number[];
  y: number[];
  angle: number[];
  scale: number[];
}

const round = (v: number, by: number) => Math.round(v * by) / by;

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
    const rate = (await track.computePacketStats(120)).averagePacketRate || 30;
    let step = 1 / rate;
    const span = Math.max(0, request.to - request.from);
    while (span / step > MOST_STEPS - 2) step *= 2;
    const first = Math.floor(request.from / step + 1e-3);
    const count = Math.max(2, Math.ceil(request.to / step - 1e-3) - first);
    const origin = await startOf(input);
    // The middle of each frame's time, so that a rounded timestamp picks the same one.
    const times = Array.from({ length: count }, (_, i) => origin + (first + i + 0.5) * step);
    const path: CameraPath = {
      from: round(first * step, 1e6),
      step,
      x: [],
      y: [],
      angle: [],
      scale: [],
    };
    const tracker = new CameraTracker();
    const sum = { x: 0, y: 0, angle: 0, scale: 0 };
    let stamp = Number.NaN;
    const sink = new VideoSampleSink(track);
    for await (const sample of sink.samplesAtTimestamps(times)) {
      signal?.throwIfAborted();
      if (sample && sample.timestamp !== stamp) {
        stamp = sample.timestamp;
        sample.draw(context, 0, 0, width, height);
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
      }
      sample?.close();
      path.x.push(round(sum.x, 100));
      path.y.push(round(sum.y, 100));
      path.angle.push(round(sum.angle, 1e5));
      path.scale.push(round(sum.scale, 1e5));
      request.onStep?.(path.x.length / count);
    }
    return path;
  } finally {
    input.dispose();
  }
}

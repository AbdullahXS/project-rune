/** Follows a point through a video file. Runs in a worker; decodes a few frames at a time. */
import { VideoSampleSink } from "mediabunny";
import { context2d, createCanvas } from "../canvas.ts";
import { openInput, startOf } from "../media/open.ts";
import { type Grey, type Tracked, Tracker } from "./track.ts";

/** Longest side of the pictures looked at: enough for a tenth of a pixel, and quick. */
const SIDE = 1280;
const MOST_SIDE = 2560;
/** Pictures held at once when going backwards, where a file can only be read forwards. */
const HELD = 16;

export interface FollowRequest {
  file: Blob;
  /** Moments in the file, in seconds, from the one the point was picked at; rising or falling. */
  times: readonly number[];
  /** The point and half the side of the piece around it, in pixels of the footage. */
  x: number;
  y: number;
  radius: number;
  signal?: AbortSignal;
  onStep?(done: number): void;
}

/** What `tracked` holds is in pixels of the footage, one for each time until the point was lost. */
export type Followed = { tracked: Tracked[] } | { plain: true };

export async function followPoint(request: FollowRequest): Promise<Followed> {
  const { file, times, signal } = request;
  const input = openInput(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("undecodable");
    const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()];
    // A small piece of large footage is worth looking at closely.
    const wanted = Math.max(SIDE / Math.max(w, h), 8 / request.radius);
    const by = Math.min(1, wanted, MOST_SIDE / Math.max(w, h));
    const width = Math.max(2, Math.round(w * by));
    const height = Math.max(2, Math.round(h * by));
    const context = context2d(createCanvas(width, height));
    context.imageSmoothingQuality = "high";
    const origin =
      (await startOf(input)) + Math.min(0.001, 0.5 / (await track.getTimeResolution()));
    const sink = new VideoSampleSink(track);
    const falling = (times[1] ?? 0) < (times[0] ?? 0);
    let tracker: Tracker | null = null;
    const tracked: Tracked[] = [];
    for (let from = 0; from < times.length; from += HELD) {
      const part = times.slice(from, from + HELD).map((t) => t + origin);
      if (falling) part.reverse();
      const greys: (Grey | null)[] = [];
      const step = (grey: Grey | null): "on" | "end" | "plain" => {
        if (!tracker) {
          if (!grey) return "plain";
          const [x, y] = [(request.x + 0.5) * by - 0.5, (request.y + 0.5) * by - 0.5];
          tracker = Tracker.at(grey, x, y, { radius: request.radius * by, patience: 30 });
          if (!tracker) return "plain";
          tracked.push({ x: request.x, y: request.y, scale: 1, rotation: 0, match: 1, seen: true });
          return "on";
        }
        const got = grey && tracker.next(grey);
        if (!got) return "end";
        tracked.push({ ...got, x: (got.x + 0.5) / by - 0.5, y: (got.y + 0.5) / by - 0.5 });
        request.onStep?.(tracked.length);
        return "on";
      };
      let state: ReturnType<typeof step> = "on";
      for await (const sample of sink.samplesAtTimestamps(part)) {
        signal?.throwIfAborted();
        let grey: Grey | null = null;
        if (sample) {
          sample.draw(context, 0, 0, width, height);
          sample.close();
          const { data } = context.getImageData(0, 0, width, height);
          const out = new Float32Array(width * height);
          for (let i = 0; i < out.length; i++) {
            const p = i * 4;
            out[i] =
              ((data[p] as number) * 0.2126 +
                (data[p + 1] as number) * 0.7152 +
                (data[p + 2] as number) * 0.0722) /
              255;
          }
          grey = { data: out, width, height };
        }
        if (falling) greys.push(grey);
        else state = step(grey);
        if (state !== "on") break;
      }
      for (const grey of greys.reverse()) if (state === "on") state = step(grey);
      if (state === "plain") return { plain: true };
      if (state === "end") break;
    }
    // What was only guessed at the end is not kept.
    while (tracked.at(-1)?.seen === false) tracked.pop();
    return { tracked };
  } finally {
    input.dispose();
  }
}

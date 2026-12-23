/** Test footage and sound, made in the browser so that every frame and click is known. */
import {
  AdtsOutputFormat,
  type AudioCodec,
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  FlacOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  type OutputFormat,
  Quality,
  type Rotation,
  type VideoCodec,
  VideoSample,
  VideoSampleSource,
  WavOutputFormat,
  WebMOutputFormat,
} from "mediabunny";

export type Container = "mp4" | "mov" | "webm" | "wav" | "ogg" | "adts" | "flac";

export interface SoundSpec {
  codec: AudioCodec;
  seconds: number;
  /** A 10 ms burst of 2 kHz starting at each of these seconds. */
  clicks?: number[];
  /** A continuous sine. */
  tone?: number;
  rate?: number;
}

export interface FileSpec {
  container: Container;
  video?: {
    codec: VideoCodec;
    /** Frame start times; the last frame lasts as long as the one before it. */
    times: number[];
    width?: number;
    height?: number;
    rotation?: Rotation;
    /** Frames drawn all white, by index; they replace the number pattern. */
    flashes?: number[];
    /** Instead of the pattern: every pixel these video levels, tagged as said. */
    levels?: { y: number; u: number; v: number; matrix: "bt709" | "smpte170m"; fullRange: boolean };
  };
  sound?: SoundSpec;
}

export const RATE = 48000;
/** Bits of the frame number, drawn as columns: white is 1. */
export const BITS = 12;

function formatOf(container: Container): OutputFormat {
  const formats = {
    mp4: () => new Mp4OutputFormat({ fastStart: "in-memory" }),
    mov: () => new MovOutputFormat({ fastStart: "in-memory" }),
    webm: () => new WebMOutputFormat(),
    wav: () => new WavOutputFormat(),
    ogg: () => new OggOutputFormat(),
    adts: () => new AdtsOutputFormat(),
    flac: () => new FlacOutputFormat(),
  };
  return formats[container]();
}

/** The number of a frame as black and white columns over its top, a bar moving below. */
function drawFrame(ctx: OffscreenCanvasRenderingContext2D, n: number, flash: boolean) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = flash ? "#fff" : "#303040";
  ctx.fillRect(0, 0, width, height);
  if (flash) return;
  for (let bit = 0; bit < BITS; bit++) {
    ctx.fillStyle = n & (1 << bit) ? "#fff" : "#000";
    ctx.fillRect((bit * width) / BITS, 0, width / BITS, height / 2);
  }
  ctx.fillStyle = "#e04020";
  ctx.fillRect((n * 7) % width, height * 0.7, 20, height * 0.2);
}

export function samplesOf(spec: SoundSpec): Float32Array {
  const rate = spec.rate ?? RATE;
  const out = new Float32Array(Math.round(spec.seconds * rate));
  if (spec.tone) {
    for (let i = 0; i < out.length; i++) {
      out[i] = 0.5 * Math.sin((2 * Math.PI * spec.tone * i) / rate);
    }
  }
  for (const at of spec.clicks ?? []) {
    const start = Math.round(at * rate);
    for (let i = 0; i < rate * 0.01 && start + i < out.length; i++) {
      out[start + i] = 0.8 * Math.cos((2 * Math.PI * 2000 * i) / rate);
    }
  }
  return out;
}

/** A frame of one colour given as luma and chroma, so the decoder has to apply the tags. */
function flat(
  levels: NonNullable<NonNullable<FileSpec["video"]>["levels"]>,
  width: number,
  height: number,
  timestamp: number,
  duration: number,
) {
  const luma = width * height;
  const data = new Uint8Array(luma + luma / 2);
  data.fill(levels.y, 0, luma);
  data.fill(levels.u, luma, luma + luma / 4);
  data.fill(levels.v, luma + luma / 4);
  return new VideoSample(data, {
    format: "I420",
    codedWidth: width,
    codedHeight: height,
    timestamp,
    duration,
    colorSpace: {
      matrix: levels.matrix,
      primaries: levels.matrix === "bt709" ? "bt709" : "smpte170m",
      transfer: levels.matrix === "bt709" ? "bt709" : "smpte170m",
      fullRange: levels.fullRange,
    },
  });
}

export async function makeFile(spec: FileSpec): Promise<Blob> {
  const target = new BufferTarget();
  const output = new Output({ format: formatOf(spec.container), target });
  const { video, sound } = spec;
  let pictures: VideoSampleSource | undefined;
  let audio: AudioSampleSource | undefined;
  if (video) {
    pictures = new VideoSampleSource({
      codec: video.codec,
      quality: new Quality({ bitrate: 2_000_000 }),
      keyFrameInterval: 1,
    });
    output.addVideoTrack(pictures, { rotation: video.rotation ?? 0 });
  }
  if (sound) {
    audio = new AudioSampleSource({
      codec: sound.codec,
      ...(!sound.codec.startsWith("pcm") &&
        sound.codec !== "flac" && { quality: new Quality({ bitrate: 128_000 }) }),
    });
    output.addAudioTrack(audio);
  }
  await output.start();
  const data = sound ? samplesOf(sound) : new Float32Array();
  const rate = sound?.rate ?? RATE;
  let heard = 0;
  const feed = async (until: number) => {
    while (audio && heard < data.length && heard < until * rate) {
      const piece = data.subarray(heard, heard + rate / 10);
      const sample = new AudioSample({
        data: piece.slice(),
        format: "f32-planar",
        numberOfChannels: 1,
        sampleRate: rate,
        timestamp: heard / rate,
      });
      try {
        await audio.add(sample);
      } finally {
        sample.close();
      }
      heard += piece.length;
    }
  };
  if (video && pictures) {
    const canvas = new OffscreenCanvas(video.width ?? 320, video.height ?? 180);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    const { times } = video;
    for (let n = 0; n < times.length; n++) {
      const time = times[n] as number;
      await feed(time + 0.5);
      drawFrame(ctx, n, video.flashes?.includes(n) ?? false);
      const duration = (times[n + 1] ?? time + (time - (times[n - 1] ?? time - 1 / 30))) - time;
      const sample = video.levels
        ? flat(video.levels, canvas.width, canvas.height, time, duration)
        : new VideoSample(canvas, { timestamp: time, duration });
      await pictures.add(sample);
      sample.close();
    }
  }
  await feed(Number.POSITIVE_INFINITY);
  await output.finalize();
  return new Blob([target.buffer as ArrayBuffer]);
}

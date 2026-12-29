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
    /** Instead of the pattern: greys of these signals side by side, tagged as HDR. */
    hdr?: { transfer: "pq" | "hlg"; signals: number[]; bits: 8 | 10 };
    /** Seconds from one key frame to the next; 1 when not given. */
    group?: number;
    /** Instead of the pattern: a half see-through disc on nothing. */
    clear?: true;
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

/** Half see-through orange in a disc, nothing around it. As values: what a browser hands out of a
 * canvas is multiplied by its cover on some systems and not on others. */
function disc(width: number, height: number, timestamp: number, duration: number) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) < height / 3;
      if (inside) data.set([255, 80, 0, 128], (y * width + x) * 4);
    }
  }
  return new VideoSample(data, {
    format: "RGBA",
    codedWidth: width,
    codedHeight: height,
    timestamp,
    duration,
  });
}

/** Upright bars of grey in BT.2020, limited range, with the tags of HDR. */
function bars(
  { transfer, signals, bits }: NonNullable<NonNullable<FileSpec["video"]>["hdr"]>,
  width: number,
  height: number,
  timestamp: number,
  duration: number,
) {
  const luma = width * height;
  const steps = 2 ** (bits - 8);
  const data = bits === 8 ? new Uint8Array(luma * 1.5) : new Uint16Array(luma * 1.5);
  data.fill(128 * steps, luma);
  for (let i = 0; i < luma; i++) {
    const bar = Math.floor(((i % width) * signals.length) / width);
    data[i] = Math.round((16 + 219 * (signals[bar] as number)) * steps);
  }
  return new VideoSample(new Uint8Array(data.buffer), {
    format: bits === 8 ? "I420" : "I420P10",
    codedWidth: width,
    codedHeight: height,
    timestamp,
    duration,
    colorSpace: {
      primaries: "bt2020",
      transfer,
      matrix: "bt2020-ncl",
      fullRange: false,
    } as unknown as VideoColorSpaceInit,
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
      keyFrameInterval: video.group ?? 1,
      ...(video.clear && { alpha: "keep" as const }),
      ...(video.hdr?.bits === 10 && {
        fullCodecString: video.codec === "vp9" ? "vp09.02.10.10.01.09.16.09.00" : "av01.0.01M.10",
      }),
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
      if (!video.clear) drawFrame(ctx, n, video.flashes?.includes(n) ?? false);
      const duration = (times[n + 1] ?? time + (time - (times[n - 1] ?? time - 1 / 30))) - time;
      const sample = video.levels
        ? flat(video.levels, canvas.width, canvas.height, time, duration)
        : video.hdr
          ? bars(video.hdr, canvas.width, canvas.height, time, duration)
          : video.clear
            ? disc(canvas.width, canvas.height, time, duration)
            : new VideoSample(canvas, { timestamp: time, duration });
      await pictures.add(sample);
      sample.close();
    }
  }
  await feed(Number.POSITIVE_INFINITY);
  await output.finalize();
  return new Blob([target.buffer as ArrayBuffer]);
}

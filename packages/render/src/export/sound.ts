import { AudioSample, AudioSampleSource, canEncodeAudio, Quality } from "mediabunny";
import { clipsBetween, openSoundtrack, SAMPLE_RATE, type Soundtrack } from "../audio/offline.ts";
import { maxWavFrames, type WavDepth, wavHeader, wavSamples } from "../audio/wav.ts";
import { ExportError, type ExportQuality, type ExportRequest } from "../types.ts";
import { type FileOut, inMemory, Writer } from "./out.ts";

const BITRATE: Record<ExportQuality, number> = {
  standard: 128_000,
  high: 192_000,
  master: 192_000,
};

async function soundtrack(
  request: ExportRequest,
  start: number,
  duration: number,
  rate = SAMPLE_RATE,
): Promise<Soundtrack> {
  const sound = await openSoundtrack(
    request.doc,
    request.compositionId,
    request.assets,
    start,
    duration,
    request.signal,
    rate,
  );
  if (sound.missing.length) {
    sound.close();
    throw new ExportError(
      "missing",
      `Not on this device: ${sound.missing.join(", ")}. Add it, then export again.`,
    );
  }
  return sound;
}

/** Sound in a video. Uncompressed only where this browser has no encoder at all: then in a MOV. */
export type FilmSound = "aac" | "opus" | "pcm-s16";

/**
 * What the sound of a video becomes here, or null when it cannot have any. AAC plays everywhere an
 * MP4 does; Opus is the fallback where the browser has no AAC encoder. WebM holds only Opus.
 */
export async function filmSound(
  mp4: boolean,
  quality: ExportQuality = "high",
): Promise<FilmSound | null> {
  for (const codec of mp4 ? (["aac", "opus"] as const) : (["opus"] as const)) {
    if (await canEncodeAudio(codec, soundConfig(quality)).catch(() => false)) return codec;
  }
  return mp4 ? "pcm-s16" : null;
}

const soundConfig = (quality: ExportQuality) => ({
  numberOfChannels: 2,
  sampleRate: SAMPLE_RATE,
  quality: new Quality({ bitrate: BITRATE[quality] }),
});

/**
 * The audio track of a video export, or null when nothing is heard in the range, so that a film
 * without sound is exactly as before. `add` it to the output, then call `until` alongside the
 * pictures so the two are written interleaved.
 */
export async function videoSound(
  request: ExportRequest & { quality: ExportQuality },
  mp4: boolean,
  start: number,
  duration: number,
) {
  if (!clipsBetween(request.doc, request.compositionId, start, start + duration).length) {
    return null;
  }
  const codec = await filmSound(mp4, request.quality);
  if (!codec) {
    throw new ExportError("unsupported", "This browser cannot put sound in a WebM. Choose MP4.");
  }
  const sound = await soundtrack(request, start, duration);
  const source = new AudioSampleSource(
    codec === "pcm-s16" ? { codec } : { codec, quality: soundConfig(request.quality).quality },
  );
  const chunks = sound.chunks();
  let written = 0;
  return {
    source,
    codec,
    /** Feeds sound up to `seconds` into the film. */
    async until(seconds: number) {
      while (written < Math.min(sound.frames, seconds * SAMPLE_RATE)) {
        const { value } = await chunks.next();
        if (!value) return;
        const [left, right] = value.data;
        const data = new Float32Array(left.length * 2);
        data.set(left, 0);
        data.set(right, left.length);
        const sample = new AudioSample({
          data,
          format: "f32-planar",
          numberOfChannels: 2,
          sampleRate: SAMPLE_RATE,
          timestamp: value.at / SAMPLE_RATE,
        });
        try {
          await source.add(sample);
        } finally {
          sample.close();
        }
        written = value.at + left.length;
      }
    },
    close: () => sound.close(),
  };
}

type SoundRequest = ExportRequest & { rate?: 44100 | 48000 | 96000; depth?: WavDepth };

/** The sound of a composition alone, as a stereo WAV file: 16-bit at 48 kHz unless asked. */
export const exportSound = (request: SoundRequest): Promise<Blob> =>
  inMemory((out) => writeSound(request, out));

/** Writes it to `out` a second at a time and returns its MIME type. */
export async function writeSound(request: SoundRequest, out: FileOut): Promise<string> {
  const comp = request.doc.compositions?.[request.compositionId];
  if (!comp) throw new ExportError("missing", "This composition no longer exists.");
  const start = Math.max(0, request.range?.start ?? 0);
  const end = Math.min(comp.duration, request.range?.end ?? comp.duration);
  const rate = request.rate ?? SAMPLE_RATE;
  const depth = request.depth ?? 16;
  const sound = await soundtrack(request, start, Math.max(0, end - start), rate);
  try {
    if (sound.frames > maxWavFrames(depth)) {
      throw new ExportError(
        "too-large",
        "This is too long for one WAV file. Export a shorter part.",
      );
    }
    const file = new Writer(out);
    await file.write(wavHeader(sound.frames, rate, depth));
    for await (const { data, at } of sound.chunks()) {
      await file.write(wavSamples(data, depth));
      request.onProgress?.(at + data[0].length, sound.frames);
      await request.pause?.();
    }
    return "audio/wav";
  } finally {
    sound.close();
  }
}

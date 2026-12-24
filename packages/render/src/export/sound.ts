import { AudioSample, AudioSampleSource, canEncodeAudio, Quality } from "mediabunny";
import { clipsBetween, openSoundtrack, SAMPLE_RATE, type Soundtrack } from "../audio/offline.ts";
import { maxWavFrames, type WavDepth, wavHeader, wavSamples } from "../audio/wav.ts";
import { ExportError, type ExportQuality, type ExportRequest } from "../types.ts";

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
  const bitrate = BITRATE[request.quality];
  const config = {
    numberOfChannels: 2,
    sampleRate: SAMPLE_RATE,
    quality: new Quality({ bitrate }),
  };
  // AAC plays everywhere an MP4 does; Opus is the fallback where the device has no AAC encoder.
  const wanted = mp4 ? (["aac", "opus"] as const) : (["opus"] as const);
  let codec: "aac" | "opus" | undefined;
  for (const candidate of wanted) {
    if (await canEncodeAudio(candidate, config).catch(() => false)) {
      codec = candidate;
      break;
    }
  }
  if (!codec) throw new ExportError("unsupported", "This device cannot encode sound.");
  const sound = await soundtrack(request, start, duration);
  const source = new AudioSampleSource({ codec, quality: config.quality });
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

/** The sound of a composition alone, as a stereo WAV file: 16-bit at 48 kHz unless asked. */
export async function exportSound(
  request: ExportRequest & { rate?: 44100 | 48000 | 96000; depth?: WavDepth },
): Promise<Blob> {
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
    const parts: Blob[] = [new Blob([wavHeader(sound.frames, rate, depth) as BlobPart])];
    for await (const { data, at } of sound.chunks()) {
      // A Blob can live on disk; a list of arrays stays in memory.
      parts.push(new Blob([wavSamples(data, depth) as BlobPart]));
      request.onProgress?.(at + data[0].length, sound.frames);
    }
    return new Blob(parts, { type: "audio/wav" });
  } finally {
    sound.close();
  }
}

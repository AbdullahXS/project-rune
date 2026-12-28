/** The sound of a file as speech recognition takes it: one channel, 16 000 numbers a second. */
import { PcmReader } from "./reader.ts";

export const SPEECH_RATE = 16000;
/** Seconds. Longer sound would fill the memory of an ordinary computer. */
export const SPEECH_LONGEST = 2 * 3600;
const PHASES = 128;
const LOBES = 8;

/**
 * Low pass and reading between samples in one: a windowed sinc, ready for 128 positions between
 * two samples. Without it, sounds above 8 kHz would come back as noise in the middle of speech.
 */
export function speechFilter(rate: number) {
  const ratio = Math.max(1, rate / SPEECH_RATE);
  const half = Math.ceil(LOBES * ratio);
  const taps = half * 2;
  const table = new Float32Array((PHASES + 1) * taps);
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const x = (k - half + 1 - p / PHASES) / ratio;
      const s = x === 0 ? 1 : Math.sin(Math.PI * x * 0.92) / (Math.PI * x * 0.92);
      const w = Math.abs(x) >= LOBES ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / LOBES);
      table[p * taps + k] = s * w;
      sum += s * w;
    }
    for (let k = 0; k < taps; k++) table[p * taps + k]! /= sum;
  }
  return { half, taps, table };
}

/** Fills `out` from index `first`; `data` starts at frame `from` and reaches `half` beyond both ends. */
export function toSpeech(
  data: readonly [Float32Array, Float32Array],
  from: number,
  rate: number,
  filter: ReturnType<typeof speechFilter>,
  out: Float32Array,
  first: number,
  last: number,
): void {
  const { half, taps, table } = filter;
  const step = rate / SPEECH_RATE;
  const [left, right] = data;
  for (let n = first; n < last; n++) {
    const at = n * step - from;
    const whole = Math.floor(at);
    const row = Math.round((at - whole) * PHASES) * taps;
    const start = whole - half + 1;
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const i = start + k;
      if (i < 0 || i >= left.length) continue;
      sum += ((left[i] as number) + (right[i] as number)) * (table[row + k] as number);
    }
    out[n] = sum / 2;
  }
}

/** Null for a file without sound. */
export async function speechSamples(
  file: Blob,
  duration: number,
  options: { signal?: AbortSignal; onProgress?(share: number): void } = {},
): Promise<Float32Array<ArrayBuffer> | null> {
  if (duration > SPEECH_LONGEST) throw new RangeError("The sound is longer than two hours.");
  const reader = await PcmReader.open(file);
  if (!reader) return null;
  try {
    const filter = speechFilter(reader.rate);
    const out = new Float32Array(Math.ceil(duration * SPEECH_RATE));
    const PIECE = 10 * SPEECH_RATE;
    const step = reader.rate / SPEECH_RATE;
    for (let n = 0; n < out.length; n += PIECE) {
      options.signal?.throwIfAborted();
      const last = Math.min(out.length, n + PIECE);
      const from = Math.max(0, Math.floor(n * step) - filter.half);
      const { data } = await reader.read(from, Math.ceil(last * step) + filter.half + 1);
      toSpeech(data, from, reader.rate, filter, out, n, last);
      options.onProgress?.(last / out.length);
      // The page gets a turn.
      await new Promise((next) => setTimeout(next));
    }
    return out;
  } finally {
    await reader.dispose();
  }
}

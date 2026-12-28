/**
 * Where somebody speaks (Silero VAD). Silence and music are left out before anything is written
 * down: in silence, speech models invent sentences.
 */
import { floats, longs, type Net } from "../runtime.ts";
import { RATE } from "./mel.ts";

export interface Span {
  /** Seconds. */
  start: number;
  end: number;
}
const CHUNK = 512;
const BEFORE = 64;

/** How likely speech is in each 32 ms. */
export async function voiceIn(
  net: Net,
  samples: Float32Array,
  onProgress?: (share: number) => void,
): Promise<Float32Array> {
  const count = Math.ceil(samples.length / CHUNK);
  const out = new Float32Array(count);
  let state = floats(new Float32Array(2 * 128), [2, 1, 128]);
  const sr = longs([RATE], []);
  for (let i = 0; i < count; i++) {
    const input = new Float32Array(BEFORE + CHUNK);
    const from = i * CHUNK - BEFORE;
    const have = samples.subarray(Math.max(0, from), Math.min(samples.length, i * CHUNK + CHUNK));
    input.set(have, Math.max(0, -from));
    const r = await net.run({ input: floats(input, [1, input.length]), state, sr });
    out[i] = Number(r.output?.data[0] ?? 0);
    state = r.stateN as typeof state;
    if (i % 200 === 0) onProgress?.(i / count);
  }
  return out;
}

/** Spans of speech. Starts at a clear yes, ends only after a lasting no, so that no word is cut. */
export function spansOf(voice: Float32Array, length: number): Span[] {
  const step = CHUNK / RATE;
  const YES = 0.5;
  const NO = 0.35;
  const PAUSE = 0.3;
  const PAD = 0.12;
  const spans: Span[] = [];
  let start = -1;
  let quiet = -1;
  const close = (end: number) => {
    // A click is not a word.
    if (end - start >= 0.2) spans.push({ start, end });
    start = quiet = -1;
  };
  for (let i = 0; i < voice.length; i++) {
    const p = voice[i] as number;
    const t = i * step;
    if (start < 0) {
      if (p >= YES) start = t;
      continue;
    }
    if (p >= YES) quiet = -1;
    else if (p < NO && quiet < 0) quiet = t;
    if (quiet >= 0 && t + step - quiet >= PAUSE) close(quiet);
  }
  if (start >= 0) close(quiet >= 0 ? quiet : length);
  return spans.map((s, i) => ({
    start: Math.max(i ? ((spans[i - 1] as Span).end + s.start) / 2 : 0, s.start - PAD),
    end: Math.min(
      i < spans.length - 1 ? (s.end + (spans[i + 1] as Span).start) / 2 : length,
      s.end + PAD,
    ),
  }));
}

/** Speech put together for one pass of the model, and where each part came from. */
export interface Batch {
  samples: Float32Array;
  parts: { at: number; start: number; end: number }[];
}
const FULL = 28;
const GAP = 0.25;

/** Fills passes of up to 28 s, cutting only in pauses; a pause becomes a quarter of a second. */
export function batches(samples: Float32Array, spans: readonly Span[]): Batch[] {
  const pieces: Span[] = [];
  for (const s of spans) {
    // Somebody who speaks for longer without a breath is cut where it is quietest.
    let { start } = s;
    while (s.end - start > FULL) {
      const cut = quietest(samples, start + FULL - 6, start + FULL);
      pieces.push({ start, end: cut });
      start = cut;
    }
    pieces.push({ start, end: s.end });
  }
  const out: Batch["parts"][] = [];
  let used = 0;
  for (const { start, end } of pieces) {
    const last = out.at(-1);
    const gap = last ? Math.min(GAP, start - (last.at(-1) as Span).end) : 0;
    if (last && used + gap + end - start <= FULL) {
      last.push({ at: used + gap, start, end });
      used += gap + end - start;
    } else {
      out.push([{ at: 0, start, end }]);
      used = end - start;
    }
  }
  return out.map((parts) => {
    const { at, start, end } = parts.at(-1) as Batch["parts"][number];
    const joined = new Float32Array(Math.round((at + end - start) * RATE));
    for (const p of parts) {
      const to = Math.round(p.at * RATE);
      const from = Math.round(p.start * RATE);
      const till = Math.min(samples.length, Math.round(p.end * RATE), from + joined.length - to);
      joined.set(samples.subarray(from, till), to);
    }
    return { samples: joined, parts };
  });
}

function quietest(samples: Float32Array, from: number, to: number): number {
  const size = Math.round(0.05 * RATE);
  let best = to;
  let least = Number.POSITIVE_INFINITY;
  for (let t = from; t < to; t += 0.025) {
    const at = Math.round(t * RATE);
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += (samples[i] ?? 0) ** 2;
    if (sum < least) {
      least = sum;
      best = t + 0.025;
    }
  }
  return best;
}

/** A time within a batch, as a time of the whole sound; kept inside the part it falls into. */
export function back(parts: Batch["parts"], t: number): number {
  let part = parts[0] as Batch["parts"][number];
  for (const p of parts) if (p.at <= t) part = p;
  return Math.max(part.start, Math.min(part.end, part.start + t - part.at));
}

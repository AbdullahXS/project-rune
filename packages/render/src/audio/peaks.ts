/** The outline of a file's sound for timelines: computed once, in pieces, and kept. */
import type { RuneDocument } from "@rune/document";
import { yieldToPage } from "../export/common.ts";
import type { RenderAssets } from "../types.ts";
import { PcmReader } from "./reader.ts";

/** Buckets per second of file. */
export const PEAK_RATE = 200;

export interface Peaks {
  rate: number;
  /** Lowest and highest sample of each bucket, over both channels. */
  min: Float32Array;
  max: Float32Array;
  /** Buckets computed so far. */
  loaded: number;
}

/** Folds frames [from, from + length) of a file at `fileRate` into the buckets. */
export function addPeaks(
  peaks: Peaks,
  data: readonly [Float32Array, Float32Array],
  from: number,
  fileRate: number,
): void {
  const count = peaks.max.length;
  for (let i = 0; i < data[0].length; i++) {
    const bucket = Math.floor(((from + i) * peaks.rate) / fileRate);
    if (bucket >= count) break;
    for (const channel of data) {
      const v = channel[i] as number;
      if (v < (peaks.min[bucket] as number)) peaks.min[bucket] = v;
      if (v > (peaks.max[bucket] as number)) peaks.max[bucket] = v;
    }
  }
}

/** One [lowest, highest] pair for each of `columns` screen columns over [from, to) seconds. */
export function peakColumns(peaks: Peaks, from: number, to: number, columns: number): Float32Array {
  const out = new Float32Array(columns * 2);
  const width = ((to - from) * peaks.rate) / columns;
  for (let c = 0; c < columns; c++) {
    const a = Math.max(0, Math.floor(from * peaks.rate + c * width));
    const b = Math.min(
      peaks.loaded,
      Math.max(a + 1, Math.ceil(from * peaks.rate + (c + 1) * width)),
    );
    let low = 0;
    let high = 0;
    for (let i = a; i < b; i++) {
      low = Math.min(low, peaks.min[i] as number);
      high = Math.max(high, peaks.max[i] as number);
    }
    out[c * 2] = low;
    out[c * 2 + 1] = high;
  }
  return out;
}

interface Job {
  result: Promise<Peaks>;
  listeners: Set<(peaks: Peaks) => void>;
}

const jobs = new Map<string, Job>();

async function compute(file: Blob, duration: number, job: () => Job): Promise<Peaks> {
  const count = Math.max(1, Math.ceil(duration * PEAK_RATE));
  const peaks: Peaks = {
    rate: PEAK_RATE,
    min: new Float32Array(count),
    max: new Float32Array(count),
    loaded: 0,
  };
  const reader = await PcmReader.open(file);
  if (!reader) {
    peaks.loaded = count;
    return peaks;
  }
  try {
    const step = Math.round(reader.rate);
    const total = Math.ceil(duration * reader.rate);
    for (let from = 0; from < total; from += step) {
      const to = Math.min(total, from + step);
      const pcm = await reader.read(from, to);
      addPeaks(peaks, pcm.data, from, reader.rate);
      peaks.loaded = Math.min(count, Math.floor((to * PEAK_RATE) / reader.rate));
      if (to >= total) peaks.loaded = count;
      for (const listener of job().listeners) listener(peaks);
      await yieldToPage();
    }
    return peaks;
  } finally {
    await reader.dispose();
  }
}

/**
 * The peaks of an audio or video asset. `onProgress` is given the same object as it fills.
 * Kept by content, so asking again is immediate.
 */
export async function peaks(
  doc: RuneDocument,
  assetId: string,
  assets: RenderAssets,
  onProgress?: (peaks: Peaks) => void,
): Promise<Peaks> {
  const asset = doc.assets[assetId];
  if (asset?.kind !== "audio" && asset?.kind !== "video") {
    throw new Error("This asset has no sound.");
  }
  const { sha256, duration } = asset.storage;
  let job = jobs.get(sha256);
  if (!job) {
    const listeners = new Set<(p: Peaks) => void>();
    const result = (async () => {
      const file = await assets.media?.(assetId);
      if (!file) throw new Error(`Not on this device: ${asset.name}`);
      return compute(file, duration, () => job as Job);
    })();
    job = { result, listeners };
    jobs.set(sha256, job);
    // A failure is not kept: the file may arrive.
    result.catch(() => jobs.delete(sha256));
  }
  if (onProgress) job.listeners.add(onProgress);
  try {
    const value = await job.result;
    onProgress?.(value);
    return value;
  } finally {
    if (onProgress) job.listeners.delete(onProgress);
  }
}

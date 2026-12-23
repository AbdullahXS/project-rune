/** A composition's sound mixed in pieces, for files: never the whole film in memory. */
import type { RuneDocument } from "@rune/document";
import { type AudioClip, audioClips } from "@rune/motion";
import type { RenderAssets } from "../types.ts";
import { Limiter } from "./limiter.ts";
import type { Stereo } from "./mix.ts";
import { Mixer } from "./mixer.ts";

export const SAMPLE_RATE = 48000;

/** The clips heard between two composition times. */
export function clipsBetween(
  doc: RuneDocument,
  compositionId: string,
  start: number,
  end: number,
): AudioClip[] {
  const comp = doc.compositions?.[compositionId];
  if (!comp) return [];
  return audioClips(doc, comp).filter((c) => c.start < end && c.end > start);
}

export interface Chunk {
  data: Stereo;
  /** Samples from the start of the soundtrack. */
  at: number;
}

export interface Soundtrack {
  /** Names of files that are silent because they are not on this device or cannot be decoded. */
  missing: string[];
  /** `frames` stereo samples at `SAMPLE_RATE`, a second at a time. */
  chunks(): AsyncGenerator<Chunk>;
  frames: number;
  close(): void;
}

export async function openSoundtrack(
  doc: RuneDocument,
  compositionId: string,
  assets: RenderAssets,
  /** Composition seconds where it begins, and how long it is. */
  start: number,
  duration: number,
  signal?: AbortSignal,
): Promise<Soundtrack> {
  const clips = clipsBetween(doc, compositionId, start, start + duration);
  const mixer = new Mixer(assets);
  await mixer.prepare(doc, clips);
  const first = Math.round(start * SAMPLE_RATE);
  const frames = Math.round(duration * SAMPLE_RATE);
  return {
    missing: [...mixer.missing],
    frames,
    async *chunks() {
      const limiter = new Limiter(SAMPLE_RATE);
      for (let at = 0; at < frames; at += SAMPLE_RATE) {
        signal?.throwIfAborted();
        const length = Math.min(SAMPLE_RATE, frames - at);
        const raw = await mixer.mix(doc, clips, first + at, length + limiter.ahead, SAMPLE_RATE);
        yield { data: limiter.process(raw, length), at };
      }
    },
    close: () => mixer.dispose(),
  };
}

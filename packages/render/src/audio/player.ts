/**
 * Preview playback on WebAudio. The sound is mixed by the same code as the export and queued as
 * buffers that follow each other to the sample, a little ahead of time. The audio clock is the
 * master: the studio's playhead reads `time`, so the picture follows the sound.
 */
import type { RuneDocument } from "@rune/document";
import { type AudioClip, audioClips } from "@rune/motion";
import type { RenderAssets } from "../types.ts";
import { Limiter } from "./limiter.ts";
import { Mixer } from "./mixer.ts";

/** Seconds per queued buffer, how far ahead to queue, and the head start of the first one. */
const CHUNK = 0.2;
const AHEAD = 0.8;
const LEAD = 0.08;
/** Seconds of fade when stopped, so stopping does not click. */
const RELEASE = 0.008;

export interface PlayOptions {
  /** Composition seconds played again and again, such as the work area. */
  loop?: { start: number; end: number };
}

export interface AudioPlayer {
  setDocument(doc: RuneDocument): void;
  /**
   * Starts at a composition time, again if already playing. Call it from a click or key press the
   * first time, or the browser keeps sound off. Resolves once the clock runs.
   */
  play(compositionId: string, from: number, options?: PlayOptions): Promise<void>;
  pause(): void;
  readonly playing: boolean;
  /** Composition seconds being heard now; where it stopped when not playing. */
  readonly time: number;
  /** Files that play silently because they are missing or cannot be decoded. */
  readonly missing: string[];
  /** The end was reached (never while looping). */
  onEnded: (() => void) | null;
  dispose(): void;
}

/** Milliseconds a browser may take to let sound out. */
const PATIENCE = 5000;

interface Run {
  compositionId: string;
  loop: { start: number; end: number } | null;
  /** Composition sample heard first. */
  first: number;
  /** Context time of that sample. */
  startedAt: number;
  /** Samples queued so far. */
  queued: number;
  gain: GainNode;
  limiter: Limiter;
  timer?: ReturnType<typeof setTimeout>;
  stopped: boolean;
}

/** Composition sample heard `elapsed` samples after starting at `first`, wrapping in a loop. */
export function loopPosition(
  first: number,
  elapsed: number,
  loop: { start: number; end: number } | null,
): number {
  const at = first + elapsed;
  if (!loop || at < loop.end) return at;
  return loop.start + ((at - loop.start) % (loop.end - loop.start));
}

export function createAudioPlayer(options: {
  assets: RenderAssets;
  context?: AudioContext;
}): AudioPlayer {
  const context = options.context ?? new AudioContext({ latencyHint: "interactive" });
  const mixer = new Mixer(options.assets);
  const rate = context.sampleRate;
  const chunk = Math.round(rate * CHUNK);
  let doc: RuneDocument | null = null;
  let run: Run | null = null;
  let stoppedAt = 0;

  /** Clips cut to the loop, so their ramps also cover the loop's seam. */
  const clipsOf = (r: Run): AudioClip[] => {
    const comp = doc?.compositions?.[r.compositionId];
    if (!doc || !comp) return [];
    const clips = audioClips(doc, comp);
    const { loop } = r;
    if (!loop) return clips;
    const [from, to] = [loop.start / rate, loop.end / rate];
    return clips.flatMap((clip) => {
      const start = Math.max(clip.start, from);
      const end = Math.min(clip.end, to);
      if (end <= start) return [];
      const offset = clip.offset + (start - clip.start) * clip.speed;
      // Cut by the loop, a clip needs its ramp there even if it went on before.
      const joined = {
        start: Boolean(clip.joined?.start) && start === clip.start,
        end: Boolean(clip.joined?.end) && end === clip.end,
      };
      return [{ ...clip, start, end, offset, joined }];
    });
  };

  const end = (r: Run) => {
    const comp = doc?.compositions?.[r.compositionId];
    return Math.round((comp?.duration ?? 0) * rate);
  };

  const elapsed = (r: Run) => {
    const latency = context.outputLatency || context.baseLatency || 0;
    return Math.max(0, Math.round((context.currentTime - latency - r.startedAt) * rate));
  };

  const time = (r: Run) => Math.min(end(r), loopPosition(r.first, elapsed(r), r.loop)) / rate;

  const stop = () => {
    if (!run) return;
    stoppedAt = time(run);
    const { gain, timer } = run;
    run.stopped = true;
    run = null;
    clearTimeout(timer);
    const now = context.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + RELEASE);
    setTimeout(() => gain.disconnect(), RELEASE * 1000 + 50);
  };

  /** Queues buffers until `AHEAD` seconds are waiting. */
  async function pump(r: Run) {
    while (!r.stopped && doc) {
      if (!r.loop && r.first + r.queued >= end(r)) {
        if (elapsed(r) + r.first >= end(r)) {
          stop();
          player.onEnded?.();
          return;
        }
        break;
      }
      if (r.startedAt + r.queued / rate - context.currentTime > AHEAD) break;
      const position = loopPosition(r.first, r.queued, r.loop);
      const until = r.loop ? r.loop.end : end(r);
      const length = Math.min(chunk, until - position);
      const raw = await mixer.mix(doc, clipsOf(r), position, length + r.limiter.ahead, rate);
      if (r.stopped) return;
      const [left, right] = r.limiter.process(raw, length);
      const buffer = context.createBuffer(2, length, rate);
      buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
      buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(r.gain);
      let when = r.startedAt + r.queued / rate;
      // Decoding fell behind: hold the clock rather than skip.
      if (when < context.currentTime) {
        r.startedAt += context.currentTime + LEAD - when;
        when = context.currentTime + LEAD;
      }
      source.start(when);
      r.queued += length;
    }
    if (!r.stopped) r.timer = setTimeout(() => void pump(r).catch(fail), 50);
  }

  const fail = (error: unknown) => {
    stop();
    console.error(error);
  };

  const player: AudioPlayer = {
    onEnded: null,
    setDocument(next) {
      // New file contents or an arrived file are tried again; what is queued still plays out.
      if (doc && next.assets !== doc.assets) mixer.retry();
      doc = next;
    },
    async play(compositionId, from, play = {}) {
      stop();
      const comp = doc?.compositions?.[compositionId];
      if (!doc || !comp) return;
      const loop = play.loop
        ? {
            start: Math.round(play.loop.start * rate),
            end: Math.round(Math.min(comp.duration, play.loop.end) * rate),
          }
        : null;
      const gain = context.createGain();
      gain.connect(context.destination);
      let first = Math.max(0, Math.round(from * rate));
      if (loop && (first < loop.start || first >= loop.end)) first = loop.start;
      const next: Run = {
        compositionId,
        loop: loop && loop.end > loop.start ? loop : null,
        first,
        startedAt: Number.POSITIVE_INFINITY,
        queued: 0,
        gain,
        limiter: new Limiter(rate),
        stopped: false,
      };
      run = next;
      stoppedAt = first / rate;
      const [speaks] = await Promise.all([
        // Never answered while the browser holds sound back or there is nothing to play it on.
        Promise.race([
          context.resume().then(() => true),
          new Promise<boolean>((done) => setTimeout(done, PATIENCE, false)),
        ]),
        mixer.prepare(doc, clipsOf(next)),
      ]);
      if (next.stopped) return;
      if (!speaks) {
        stop();
        throw new Error("The sound did not start");
      }
      next.startedAt = context.currentTime + LEAD;
      void pump(next).catch(fail);
    },
    pause: stop,
    get playing() {
      return run !== null;
    },
    get time() {
      return run ? time(run) : stoppedAt;
    },
    get missing() {
      return [...mixer.missing];
    },
    dispose() {
      stop();
      mixer.dispose();
      if (!options.context) void context.close();
    },
  };
  return player;
}

import type { Quality } from "./view-store.ts";

/** The playback clock and how hard the preview may work. Nothing here assumes a machine. */

/** Time after `elapsed` seconds. `done` once a run without looping reaches the end. */
export function playTime(
  from: number,
  elapsed: number,
  range: [number, number],
  loop: boolean,
  fps: number,
): { time: number; done: boolean } {
  const [start, end] = range;
  const length = Math.max(1 / fps, end - start);
  // A playhead outside the work area starts at its beginning.
  const offset = from >= start && from < end - 0.5 / fps ? from - start : 0;
  let at = offset + elapsed;
  if (at >= length) {
    if (!loop) return { time: end - 1 / fps, done: true };
    at %= length;
  }
  // The frame that is on screen now; late frames are skipped, not queued.
  return { time: start + Math.floor(at * fps + 1e-4) / fps, done: false };
}

export interface Level {
  /** Share of the screen resolution. */
  res: number;
  /** Most motion blur samples. */
  samples: number;
}

export const LEVELS: readonly Level[] = [
  { res: 1, samples: 16 },
  { res: 1, samples: 8 },
  { res: 0.75, samples: 8 },
  { res: 0.5, samples: 4 },
  { res: 0.35, samples: 2 },
  { res: 0.25, samples: 0 },
];

export interface Pace {
  level: number;
  /** Smoothed time between drawn frames, in milliseconds; 0 before the first. */
  ms: number;
  steady: number;
  /** How many steady frames are needed before trying a finer level again. */
  patience: number;
  /** A finer level is on trial. */
  trying: boolean;
}

export const startPace = (level = 1): Pace => ({
  level,
  ms: 0,
  steady: 0,
  patience: 60,
  trying: false,
});

/**
 * Takes the time the last frame needed and the time a frame may take. Coarser when frames keep
 * coming late; one hiccup (a shader being compiled, a collection) is not enough. Finer only after
 * a calm stretch, which grows each time such a try fails.
 */
export function adapt(pace: Pace, frameMs: number, budgetMs: number): Pace {
  const ms = (pace.ms || budgetMs) * 0.8 + Math.min(frameMs, budgetMs * 2) * 0.2;
  if (ms > budgetMs * 1.3 && pace.level < LEVELS.length - 1) {
    return {
      level: pace.level + 1,
      ms: 0,
      steady: 0,
      patience: pace.trying ? Math.min(960, pace.patience * 2) : pace.patience,
      trying: false,
    };
  }
  const steady = ms <= budgetMs * 1.1 ? pace.steady + 1 : 0;
  if (steady >= pace.patience && pace.level > 0) {
    return { level: pace.level - 1, ms: 0, steady: 0, patience: pace.patience, trying: true };
  }
  return { ...pace, ms, steady, trying: pace.trying && steady < 30 };
}

const FIXED: Record<Exclude<Quality, "auto">, number> = { full: 1, half: 0.5, quarter: 0.25 };

/** Output pixels per composition pixel for the preview. */
export function previewScale(
  quality: Quality,
  level: Level,
  screen: number,
  comp: { width: number; height: number },
  maxSize: number,
): number {
  const res = quality === "auto" ? level.res : FIXED[quality];
  const limit = maxSize / Math.max(comp.width, comp.height);
  // Beyond twice the composition's size there is nothing to gain on screen.
  const scale = Math.min(screen, 2, limit) * res;
  return Math.max(16 / Math.max(comp.width, comp.height), Math.floor(scale * 1000) / 1000);
}

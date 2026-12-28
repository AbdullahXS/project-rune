import type { CaptionCue } from "@rune/document";

/** The subtitles showing at `t` of their own time. Cues are in order of start. */
export function cuesAt(cues: readonly CaptionCue[], t: number): CaptionCue[] {
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((cues[mid] as CaptionCue).start <= t + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  // Two or three speakers may overlap; a cue that began long before is found all the same.
  const out: CaptionCue[] = [];
  for (let i = lo - 1; i >= 0 && i >= lo - 50; i--) {
    const cue = cues[i] as CaptionCue;
    if (cue.end > t + 1e-6) out.unshift(cue);
  }
  return out;
}

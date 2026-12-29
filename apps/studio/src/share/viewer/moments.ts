/** Places in a film that a comment is about, and the words for them. */

/** Milliseconds from the start. Without an end it is one moment, with it a range. */
export interface Moment {
  start_ms: number;
  end_ms: number | null;
}

/** A moment of one of the films under review. */
export interface FilmSpot extends Moment {
  composition_id: string;
}

/** 0:07, 12:30, 1:02:03. */
export function clock(ms: number): string {
  const all = Math.floor(Math.max(0, ms) / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** To the frame, for whoever works on the film: 0:07 and frame 12. */
export const frameOf = (ms: number, fps: number) => Math.floor(((ms % 1000) / 1000) * fps + 1e-6);

export const momentText = (m: Moment) =>
  m.end_ms === null ? clock(m.start_ms) : `${clock(m.start_ms)} to ${clock(m.end_ms)}`;

/** A range from two points in any order. The same point twice is one moment. */
export function between(a: number, b: number): Moment {
  const [start, end] = [Math.round(Math.min(a, b)), Math.round(Math.max(a, b))];
  return { start_ms: start, end_ms: end > start ? end : null };
}

/** The marks that are being talked about at this moment. A single moment counts for a second. */
export function marksAt<T extends Moment>(marks: readonly T[], ms: number): T[] {
  return marks.filter((m) => ms >= m.start_ms - 1 && ms <= (m.end_ms ?? m.start_ms + 1000));
}

/** How much of the line one mark covers on a phone. */
const COVERS = 0.09;
const LANES = 4;

/** Marks close to each other stand above one another, so that each can be pressed. */
export function lanesOf(marks: readonly Moment[], durationMs: number): number[] {
  const last: number[] = [];
  const order = marks.map((m, i) => [m.start_ms, i] as const).sort((a, b) => a[0] - b[0]);
  const lanes: number[] = marks.map(() => 0);
  for (const [at, index] of order) {
    let lane = last.findIndex((before) => at - before >= COVERS * durationMs);
    if (lane < 0) lane = last.length < LANES ? last.length : last.indexOf(Math.min(...last));
    last[lane] = at;
    lanes[index] = lane;
  }
  return lanes;
}

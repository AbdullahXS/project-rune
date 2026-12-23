/** Time and pixels in the timeline. */

export const MAX_PPS_PER_FRAME = 48;

/** Room at both ends so that keys on the first and last frame are whole. */
export const PAD = 8;

export const toX = (t: number, left: number, pps: number) => PAD + (t - left) * pps;
export const toTime = (x: number, left: number, pps: number) => left + (x - PAD) / pps;

export const fitPps = (width: number, duration: number) =>
  Math.max(1, (width - 2 * PAD) / Math.max(duration, 0.01));

/** Zooms so that the time under the pointer stays under it. */
export function zoomAt(
  view: { left: number; pps: number },
  x: number,
  factor: number,
  limits: { width: number; duration: number; fps: number },
) {
  const min = fitPps(limits.width, limits.duration);
  const pps = Math.min(limits.fps * MAX_PPS_PER_FRAME, Math.max(min, view.pps * factor));
  return { pps, left: clampLeft(toTime(x, view.left, view.pps) - (x - PAD) / pps, pps, limits) };
}

export function clampLeft(left: number, pps: number, limits: { width: number; duration: number }) {
  const room = limits.duration - (limits.width - 2 * PAD) / pps;
  return Math.min(Math.max(0, room), Math.max(0, left));
}

export function timecode(t: number, fps: number): string {
  const frames = Math.round(t * fps);
  const sign = frames < 0 ? "-" : "";
  const rate = Math.round(fps);
  const total = Math.abs(frames);
  const two = (n: number) => String(n).padStart(2, "0");
  const seconds = Math.floor(total / rate);
  return `${sign}${two(Math.floor(seconds / 60))}:${two(seconds % 60)}:${two(total % rate)}`;
}

/** Accepts "1:02:15" (timecode), "2.5s" or "75" (a frame number). */
export function parseTimecode(text: string, fps: number): number | null {
  const raw = text.trim();
  if (/^\d+(\.\d+)?s$/i.test(raw)) return Number.parseFloat(raw);
  if (/^\d+$/.test(raw)) return Number(raw) / fps;
  const parts = raw.split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const [frames = 0, seconds = 0, minutes = 0] = parts.map(Number).reverse();
  return minutes * 60 + seconds + frames / Math.round(fps);
}

export interface Tick {
  t: number;
  major: boolean;
  label?: string;
}

/** Ruler marks for what is in view, far enough apart to read. */
export function ticks(left: number, pps: number, width: number, fps: number): Tick[] {
  const frame = 1 / Math.round(fps);
  const steps = [1, 2, 5, 10, 15]
    .map((f) => f * frame)
    .concat([0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]);
  steps.sort((a, b) => a - b);
  const major = steps.find((s) => s * pps >= 72) ?? 3600;
  const minor = steps.find((s) => s * pps >= 7 && isMultiple(major, s)) ?? major;
  const out: Tick[] = [];
  const last = left + width / pps;
  for (let i = Math.ceil(left / minor - 1e-6); i * minor <= last; i++) {
    const t = i * minor;
    const isMajor = isMultiple(t, major);
    out.push({ t, major: isMajor, ...(isMajor && { label: timecode(t, fps) }) });
  }
  return out;
}

const isMultiple = (value: number, of: number) =>
  Math.abs(value / of - Math.round(value / of)) < 1e-6;

/** The nearest of `times` within `px` pixels of `t`, else `t` itself. */
export function snapTime(t: number, times: readonly number[], pps: number, px = 6): number {
  let best = t;
  let distance = px / pps;
  for (const candidate of times) {
    const d = Math.abs(candidate - t);
    if (d < distance) {
      best = candidate;
      distance = d;
    }
  }
  return best;
}

/** First and one past last index of the rows in view. */
export function visibleRange(
  scrollTop: number,
  height: number,
  row: number,
  count: number,
  over = 4,
): [number, number] {
  const first = Math.max(0, Math.floor(scrollTop / row) - over);
  return [first, Math.min(count, Math.ceil((scrollTop + height) / row) + over)];
}

/** Keys of an ascending list that fall between two times. */
export function keysBetween<K extends { t: number }>(keys: readonly K[], from: number, to: number) {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((keys[mid] as K).t < from) lo = mid + 1;
    else hi = mid;
  }
  const out: K[] = [];
  for (let i = lo; i < keys.length && (keys[i] as K).t <= to; i++) out.push(keys[i] as K);
  return out;
}

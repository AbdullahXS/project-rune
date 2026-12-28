/** Words with times into subtitles that are easy to read. */
export interface Word {
  /** With the space before it, where the language has one. */
  text: string;
  start: number;
  end: number;
}
/** The shape of the subtitle layer in films. Seconds. */
export interface Cue {
  start: number;
  end: number;
  text: string;
}
export interface CueOptions {
  /** Characters in a line; two lines at most. */
  line?: number;
  /** Longest time a subtitle stays. */
  longest?: number;
}

const SENTENCE = /[.!?…。！？]["'”’)»]*$/;
const CLAUSE = /[,;:、，；：–—]["'”’)»]*$/;
/** Chinese and Japanese characters are twice as wide as letters. */
const wide = (text: string) =>
  [...text].reduce(
    (n, c) =>
      n + (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c) ? 2 : 1),
    0,
  );

/**
 * Chooses all breaks together, so that the sum of what is unpleasant is smallest: breaks inside a
 * sentence, subtitles that are very short or very full, pauses inside a subtitle.
 */
export function cuesOf(words: readonly Word[], options: CueOptions = {}): Cue[] {
  const line = options.line ?? 42;
  const longest = options.longest ?? 6.5;
  const n = words.length;
  const widths = words.map((w) => wide(w.text));
  const best = new Float64Array(n + 1).fill(Number.POSITIVE_INFINITY);
  const from = new Int32Array(n + 1);
  best[0] = 0;
  for (let end = 1; end <= n; end++) {
    const last = words[end - 1] as Word;
    const next = words[end];
    const pause = next ? next.start - last.end : 2;
    const cut =
      (SENTENCE.test(last.text) ? 0 : CLAUSE.test(last.text) ? 2 : 6) - Math.min(4, pause * 5);
    let size = 0;
    let inner = 0;
    for (let start = end - 1; start >= 0; start--) {
      size += widths[start] as number;
      const first = words[start] as Word;
      const time = last.end - first.start;
      const one = start === end - 1;
      if (!one) {
        const after = words[start + 1] as Word;
        inner += Math.max(0, after.start - first.end - 0.5) * 6;
        if (SENTENCE.test(first.text)) inner += 2.5;
      }
      if (!one && (size > line * 2 || time > longest)) break;
      if (!one && !fits(words, widths, start, end, line)) continue;
      const thin = size < 15 ? (15 - size) / 3 : 0;
      const full = size > line ? ((size - line) / line) * 1.5 : 0;
      const total = (best[start] as number) + 1 + cut + inner + thin + full + (time < 0.8 ? 2 : 0);
      if (total < (best[end] as number)) {
        best[end] = total;
        from[end] = start;
      }
    }
  }
  const cues: Cue[] = [];
  for (let end = n; end > 0; end = from[end] as number) {
    const part = words.slice(from[end] as number, end);
    const text = lines(part, line);
    if (text)
      cues.unshift({ start: (part[0] as Word).start, end: (part.at(-1) as Word).end, text });
  }
  return timed(cues);
}

/** Whether some break leaves neither of two lines too long. */
function fits(
  words: readonly Word[],
  widths: readonly number[],
  start: number,
  end: number,
  line: number,
): boolean {
  // The space before the first word of a line is not shown.
  const spaces = (at: number) => (words[at]?.text.startsWith(" ") ? -1 : 0);
  let top = spaces(start);
  let i = start;
  while (i < end && top + (widths[i] as number) <= line) top += widths[i++] as number;
  let bottom = spaces(i);
  for (; i < end; i++) bottom += widths[i] as number;
  return bottom <= line;
}

/** Two lines of about the same length, broken after a comma where one is near. */
function lines(words: readonly Word[], line: number): string {
  const whole = words
    .map((w) => w.text)
    .join("")
    .trim();
  if (wide(whole) <= line) return whole;
  let best = whole;
  let least = Number.POSITIVE_INFINITY;
  for (let i = 1; i < words.length; i++) {
    const top = words
      .slice(0, i)
      .map((w) => w.text)
      .join("")
      .trim();
    const bottom = words
      .slice(i)
      .map((w) => w.text)
      .join("")
      .trim();
    const a = wide(top);
    const b = wide(bottom);
    const over = Math.max(0, a - line, b - line) * 1000;
    const score = over + Math.abs(a - b) - (/[\p{P}]$/u.test(top) ? 10 : 0) + (a > b ? 2 : 0);
    if (score < least) {
      least = score;
      best = `${top}\n${bottom}`;
    }
  }
  return best;
}

/** Leaves a subtitle on for long enough to be read where the next one allows it. */
function timed(cues: Cue[]): Cue[] {
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return cues.map((cue, i) => {
    const next = cues[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    const read = Math.max(1, wide(cue.text) / 17);
    // A little longer than the voice, never into the next one.
    const wanted = Math.max(cue.end + 0.2, cue.start + read);
    const end = Math.max(Math.min(wanted, next - 0.04), Math.min(cue.end, next));
    return { start: round(cue.start), end: round(Math.max(end, cue.start + 0.05)), text: cue.text };
  });
}

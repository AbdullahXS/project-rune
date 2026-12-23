/** Pure work on formatted text: plain text plus sorted, separate ranges (see schema/text.ts). */
import { MAX_TEXT_RUNS, type TextRun } from "./schema/text.ts";

export type TextFormat = Omit<TextRun, "start" | "end">;
export type TextFormatKey = keyof TextFormat;
export const TEXT_FORMAT_KEYS = [
  "weight",
  "italic",
  "underline",
  "strike",
  "color",
  "highlight",
  "scale",
  "font",
  "script",
  "href",
] as const satisfies readonly TextFormatKey[];

export interface TextSegment {
  text: string;
  /** Absent for text that looks like the element itself. */
  format?: TextFormat;
}

/** Changes to a range: a value sets the format, `null` takes it away. */
export type TextFormatPatch = { [K in TextFormatKey]?: TextFormat[K] | null };

const formatOf = (run: TextRun): TextFormat => {
  const { start: _start, end: _end, ...format } = run;
  return format;
};
const signature = (f: TextFormat) =>
  JSON.stringify(TEXT_FORMAT_KEYS.map((k) => (f[k] === undefined ? null : f[k])));
const isEmpty = (f: TextFormat) => TEXT_FORMAT_KEYS.every((k) => f[k] === undefined);

/** Moves an offset off the middle of a surrogate pair, so no character is ever cut in half. */
function whole(text: string, at: number): number {
  const before = text.charCodeAt(at - 1);
  const after = text.charCodeAt(at);
  const split = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  return split ? at - 1 : at;
}

/**
 * Ranges that are safe to use with `text`: inside it, sorted, separate, without empty or repeated
 * ones. Accepts anything a file may hold; what does not fit is dropped.
 */
export function normalizeRuns(text: string, runs: readonly TextRun[] | undefined): TextRun[] {
  const out: TextRun[] = [];
  const sorted = [...(runs ?? [])].sort((a, b) => a.start - b.start);
  for (const run of sorted) {
    const last = out.at(-1);
    const start = whole(text, Math.max(run.start, last?.end ?? 0, 0));
    const end = whole(text, Math.min(run.end, text.length));
    const format = formatOf(run);
    if (!(start < end) || isEmpty(format)) continue;
    if (last && last.end === start && signature(last) === signature(run)) last.end = end;
    else if (out.length < MAX_TEXT_RUNS) out.push({ ...format, start, end });
  }
  return out;
}

/** The text cut into pieces of one look each. Always covers the whole text. */
export function textSegments(text: string, runs: readonly TextRun[] | undefined): TextSegment[] {
  const out: TextSegment[] = [];
  let at = 0;
  for (const run of normalizeRuns(text, runs)) {
    if (run.start > at) out.push({ text: text.slice(at, run.start) });
    out.push({ text: text.slice(run.start, run.end), format: formatOf(run) });
    at = run.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The same pieces, line by line. An empty line is an empty list. */
export function textLines(text: string, runs: readonly TextRun[] | undefined): TextSegment[][] {
  const lines: TextSegment[][] = [[]];
  for (const segment of textSegments(text, runs)) {
    segment.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines.at(-1)!.push({ ...segment, text: part });
    });
  }
  return lines;
}

/** Sets or removes formats between two offsets. */
export function formatRange(
  text: string,
  runs: readonly TextRun[] | undefined,
  from: number,
  to: number,
  patch: TextFormatPatch,
): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const segment of textSegments(text, runs)) {
    const start = at;
    const end = at + segment.text.length;
    at = end;
    const a = Math.min(end, Math.max(start, from));
    const b = Math.min(end, Math.max(start, to));
    const own = segment.format ?? {};
    const next: Record<string, unknown> = { ...own };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined) delete next[key];
      else next[key] = value;
    }
    out.push({ ...own, start, end: a }, { ...next, start: a, end: b }, { ...own, start: b, end });
  }
  return normalizeRuns(
    text,
    out.filter((r) => r.start < r.end),
  );
}

/** Replaces part of the text. New words take `format`; ranges after them move along. */
export function spliceText(
  text: string,
  runs: readonly TextRun[] | undefined,
  from: number,
  to: number,
  inserted: readonly TextSegment[],
): { text: string; runs: TextRun[] } {
  const segments = [
    ...textSegments(text.slice(0, from), runs),
    ...inserted,
    ...textSegments(
      text.slice(to),
      (runs ?? []).flatMap((r) =>
        r.end > to ? [{ ...r, start: Math.max(0, r.start - to), end: r.end - to }] : [],
      ),
    ),
  ];
  return joinSegments(segments);
}

export function joinSegments(segments: readonly TextSegment[]): { text: string; runs: TextRun[] } {
  let text = "";
  const runs: TextRun[] = [];
  for (const s of segments) {
    if (s.format && s.text) {
      runs.push({ ...s.format, start: text.length, end: text.length + s.text.length });
    }
    text += s.text;
  }
  return { text, runs: normalizeRuns(text, runs) };
}

/**
 * Ranges after the plain text was changed by something that knows nothing about them (a form field,
 * an override, an import). Words that stayed keep their look; replaced ones keep it only when one
 * range covered them completely.
 */
export function adjustRuns(
  before: string,
  runs: readonly TextRun[] | undefined,
  after: string,
): TextRun[] {
  const own = normalizeRuns(before, runs);
  if (before === after || own.length === 0) return own;
  if (own.length === 1 && own[0]!.start === 0 && own[0]!.end === before.length) {
    return normalizeRuns(after, [{ ...own[0]!, end: after.length }]);
  }
  const limit = Math.min(before.length, after.length);
  let a = 0;
  while (a < limit && before[a] === after[a]) a++;
  let tail = 0;
  while (tail < limit - a && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++;
  }
  const b = before.length - tail;
  const shift = after.length - before.length;
  return normalizeRuns(
    after,
    own.map((r) => ({
      ...r,
      start:
        r.start < a || (r.start === a && b > a)
          ? r.start
          : r.start >= b
            ? r.start + shift
            : b + shift,
      end: r.end <= a ? r.end : r.end >= b ? r.end + shift : a,
    })),
  );
}

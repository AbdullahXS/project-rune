/**
 * Writing direction. The browser orders and shapes text by itself; this is only for what it cannot
 * be asked: which way a text runs, and where its pieces lie when they are drawn one by one.
 * The order follows the Unicode Bidirectional Algorithm (UAX #9) through `bidi-js`.
 */
import bidiFactory from "bidi-js";

export type Direction = "ltr" | "rtl";

const RTL =
  "\\p{Script=Hebrew}\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Thaana}\\p{Script=Nko}\\p{Script=Samaritan}\\p{Script=Mandaic}\\p{Script=Adlam}\\p{Script=Hanifi_Rohingya}";
/** Letters of a script written from the right, and the marks that force that order. */
const RTL_STRONG = new RegExp(`(?=[${RTL}])\\p{L}|[\\u200F\\u061C]`, "u");
const NEEDS_ORDERING = new RegExp(`${RTL_STRONG.source}|[\\u202B\\u202E\\u2067]`, "u");
const STRONG = new RegExp(`(${RTL_STRONG.source})|\\p{L}|\\u200E`, "u");

/** Whether any of the text is ordered from the right. Text without it is left untouched. */
export const hasRtl = (text: string): boolean => NEEDS_ORDERING.test(text);

/** The direction of the first letter that has one, which is what "automatic" goes by. */
export function firstStrong(text: string): Direction | null {
  const found = STRONG.exec(text);
  return found ? (found[1] ? "rtl" : "ltr") : null;
}

const bidi = bidiFactory();

/** The embedding level of every UTF-16 unit; odd levels read from the right. */
export function bidiLevels(text: string, base: Direction): Uint8Array {
  return bidi.getEmbeddingLevels(text, base).levels;
}

export interface BidiRun {
  start: number;
  end: number;
  level: number;
}

/**
 * The line from `from` to `to` of a paragraph, cut where the level changes, in reading order.
 * Spaces that end the line go to its end, as rule L1 asks.
 */
export function bidiRuns(
  text: string,
  levels: Uint8Array,
  base: Direction,
  from = 0,
  to = text.length,
): BidiRun[] {
  let tail = to;
  while (tail > from && /\s/u.test(text[tail - 1]!)) tail--;
  const out: BidiRun[] = [];
  for (let i = from; i < to; i++) {
    const level = i >= tail ? (base === "rtl" ? 1 : 0) : levels[i]!;
    const last = out.at(-1);
    if (last?.level === level) last.end = i + 1;
    else out.push({ start: i, end: i + 1, level });
  }
  return out;
}

/**
 * The indices of pieces from left to right, given their levels in reading order (rule L2):
 * from the highest level down, every stretch at that level or above is turned round.
 */
export function visualIndices(levels: readonly number[]): number[] {
  const order = levels.map((_, i) => i);
  const high = Math.max(0, ...levels);
  for (let level = high; level > 0; level--) {
    for (let i = 0; i < order.length; ) {
      if (levels[order[i]!]! < level) {
        i++;
        continue;
      }
      let end = i + 1;
      while (end < order.length && levels[order[end]!]! >= level) end++;
      order.splice(i, end - i, ...order.slice(i, end).reverse());
      i = end;
    }
  }
  return order;
}

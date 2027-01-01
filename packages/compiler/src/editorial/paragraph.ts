/**
 * Breaks a paragraph into lines as a whole (Knuth and Plass, Breaking Paragraphs into Lines, 1981)
 * instead of filling one line after another. Every way to break it is weighed at once, in time
 * that grows with its length: only starts that can still reach a line's end are kept.
 */
export interface BreakPoint {
  /** Offset where a line that breaks here ends, and where the next one begins. */
  end: number;
  next: number;
  /** Distance from the start of the paragraph, set on one endless line. */
  xEnd: number;
  xNext: number;
  /** Spaces before this place, and their width together. */
  spaces: number;
  spaceWidth: number;
  /** Divides a word, so a hyphen is drawn. */
  hyphen: boolean;
}

export interface SetLine {
  start: number;
  end: number;
  hyphen: boolean;
  /** Pixels to add to every space. Null where a line is not stretched. */
  spacing: number | null;
  /** Pixels kept free for what stands in the way: at both ends of the line, and above it. */
  left?: number;
  right?: number;
  above?: number;
}

export interface Setting {
  width: number;
  justify: boolean;
  /** Width of a hyphen. */
  hyphen: number;
  /** Size of the text, the measure for how much a space may give. */
  size: number;
}

const SHRINK = 0.2;
const STRETCH = 0.5;
const LINE = 10;
const HYPHEN = 50;
const DOUBLE_HYPHEN = 5000;
const CONTRAST = 3000;
const HYPHEN_BEFORE_LAST = 5000;

/** Places where a line may end. The last one is the end of the paragraph. */
export function breakOffsets(
  text: string,
  divide: ((word: string) => number[]) | null,
): { end: number; next: number; hyphen: boolean }[] {
  const out: { end: number; next: number; hyphen: boolean }[] = [];
  // Words with the spaces after them; a non-breaking space is part of the word.
  for (const match of text.matchAll(/([^ \t]*)([ \t]*)/g)) {
    const [all, word = "", gap = ""] = match;
    if (!all) continue;
    const at = match.index;
    if (word) {
      const inner = new Map<number, boolean>();
      for (const m of word.matchAll(/[-\u2010\u2013\u2014/](?=[\p{L}\p{N}]{2})/gu)) {
        if (m.index > 0) inner.set(m.index + 1, false);
      }
      // Chinese, Japanese and Korean lines may end after almost any character.
      for (const m of word.matchAll(
        /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u3001\u3002\uff0c](?![\u3001\u3002\uff0c\uff01\uff1f\u300d\u300f\uff09])/gu,
      )) {
        if (m.index + 1 < word.length) inner.set(m.index + 1, false);
      }
      if (divide && !word.includes("://") && !word.includes("@")) {
        for (const m of word.matchAll(/\p{L}+/gu)) {
          for (const p of divide(m[0])) {
            const point = m.index + p;
            if (!inner.has(point)) inner.set(point, true);
          }
        }
      }
      for (const [point, hyphen] of [...inner].sort((a, b) => a[0] - b[0])) {
        out.push({ end: at + point, next: at + point, hyphen });
      }
    }
    const end = at + word.length;
    if (end + gap.length < text.length && (word || out.length > 0)) {
      out.push({ end, next: end + gap.length, hyphen: false });
    }
  }
  out.push({ end: text.trimEnd().length, next: text.length, hyphen: false });
  return out;
}

interface Start {
  /** Index of the break before the line, or -1 for the start of the paragraph. */
  at: number;
  cost: number;
  fit: number;
  before: Start | null;
  ratio: number;
}

/** How far a line is from its natural width: 0 is perfect, 1 the most a space should give. */
function ratioOf(natural: number, spaceWidth: number, s: Setting): number {
  const slack = s.width - natural;
  if (!s.justify) return slack < -0.01 ? Number.NEGATIVE_INFINITY : slack / (s.size * 3);
  if (slack >= 0) return slack / Math.max(spaceWidth * STRETCH, s.size * 0.02);
  return spaceWidth > 0 ? slack / (spaceWidth * SHRINK) : Number.NEGATIVE_INFINITY;
}
const fitness = (r: number) => (r < -0.5 ? 0 : r <= 0.5 ? 1 : r <= 1 ? 2 : 3);

/** Where a line begins. After a break at a space that space belongs to neither line. */
function afterBreak(points: readonly BreakPoint[], i: number) {
  const p = points[i];
  if (!p) return { next: 0, xNext: 0, spaces: 0, spaceWidth: 0 };
  const gap = p.next > p.end ? 1 : 0;
  return {
    next: p.next,
    xNext: p.xNext,
    spaces: p.spaces + gap,
    spaceWidth: p.spaceWidth + (gap ? p.xNext - p.xEnd : 0),
  };
}

export function breakParagraph(points: readonly BreakPoint[], s: Setting): SetLine[] {
  if (points.length === 0) return [];
  const last = points.length - 1;
  const after = (i: number) => afterBreak(points, i);
  const natural = (from: ReturnType<typeof after>, p: BreakPoint) =>
    p.xEnd - from.xNext + (p.hyphen ? s.hyphen : 0);

  let active: Start[] = [{ at: -1, cost: 0, fit: 1, before: null, ratio: 0 }];
  for (const [i, p] of points.entries()) {
    const best: (Start | undefined)[] = [];
    const kept: Start[] = [];
    let nearest: Start | null = null;
    for (const start of active) {
      const from = after(start.at);
      const width = natural(from, p);
      const ratio = ratioOf(width, p.spaceWidth - from.spaceWidth, s);
      const fits = ratio >= -1;
      // Later places are further away: a start that is too far now never fits again. A hyphen
      // may only just stick out, so its width is left out here.
      const bare = p.hyphen ? ratioOf(width - s.hyphen, p.spaceWidth - from.spaceWidth, s) : ratio;
      if (bare >= -1) kept.push(start);
      if (!fits) {
        if (!nearest || start.at > nearest.at) nearest = start;
        continue;
      }
      const end = i === last;
      // The last line keeps its natural spaces, but should be more than a scrap of a word.
      const r = end ? Math.min(ratio, 0) : ratio;
      let bad = 100 * Math.min(Math.abs(r), 20) ** 3;
      if (end && start.at >= 0 && width < s.size * 2.5) bad += 150;
      const penalty = p.hyphen ? HYPHEN : 0;
      let cost = start.cost + (LINE + bad + penalty) ** 2;
      const divided = start.at >= 0 && points[start.at]!.hyphen;
      if (p.hyphen && divided) cost += DOUBLE_HYPHEN;
      if (end && divided) cost += HYPHEN_BEFORE_LAST;
      const fit = fitness(r);
      if (Math.abs(fit - start.fit) > 1) cost += CONTRAST;
      const old = best[fit];
      if (!old || cost < old.cost) best[fit] = { at: i, cost, fit, before: start, ratio: r };
    }
    const found = best.filter((b): b is Start => b !== undefined);
    if (found.length > 0) active = [...kept, ...found];
    else if (kept.length > 0) active = kept;
    else {
      // A word wider than the line: it has a line of its own and sticks out.
      const from = nearest ?? active[0]!;
      active = [{ at: i, cost: from.cost + 1e9, fit: 1, before: from, ratio: 0 }];
    }
  }
  let end: Start | null = null;
  for (const a of active) if (a.at === last && (!end || a.cost < end.cost)) end = a;
  const chain: Start[] = [];
  for (let a = end; a && a.at >= 0; a = a.before) chain.unshift(a);
  return chain.map((a) => setLine(points, a.at, s, after(a.before!.at), last));
}

function setLine(
  points: readonly BreakPoint[],
  to: number,
  s: Setting,
  from: { next: number; xNext: number; spaces: number; spaceWidth: number },
  last: number,
): SetLine {
  const p = points[to]!;
  const gaps = p.spaces - from.spaces;
  const slack = s.width - (p.xEnd - from.xNext + (p.hyphen ? s.hyphen : 0));
  const stretched = s.justify && gaps > 0 && (to !== last || slack < 0);
  return {
    start: from.next,
    end: p.end,
    hyphen: p.hyphen,
    // Rounded down, so that a line never becomes wider than its box.
    spacing: stretched ? Math.floor((slack / gaps) * 1000) / 1000 : null,
  };
}

/**
 * The line after break `at` (-1 for the first), as full as it goes: for lines that each have a room
 * of their own, which is only known once the line before is set. `fits` is false for a word wider
 * than the line. A word is divided only where the line would be left with a wide gap.
 */
export function fillLine(
  points: readonly BreakPoint[],
  at: number,
  s: Setting,
): { to: number; line: SetLine; fits: boolean } {
  const from = afterBreak(points, at);
  const wide = (p: BreakPoint) => p.xEnd - from.xNext;
  let to = -1;
  let whole = -1;
  for (let k = at + 1; k < points.length; k++) {
    const p = points[k]!;
    if (wide(p) + (p.hyphen ? s.hyphen : 0) <= s.width + 0.01) {
      to = k;
      if (!p.hyphen) whole = k;
    } else if (wide(p) > s.width + 0.01) break;
  }
  const fits = to >= 0;
  if (!fits) to = at + 1;
  else if (whole >= 0 && s.width - wide(points[whole]!) < s.size * 2) to = whole;
  return { to, line: setLine(points, to, s, from, points.length - 1), fits };
}

/** One line after the other, each as full as it goes. Only for comparison. */
export function breakGreedy(points: readonly BreakPoint[], s: Setting): SetLine[] {
  const out: SetLine[] = [];
  let from = { next: 0, xNext: 0, spaces: 0, spaceWidth: 0 };
  let i = 0;
  while (i < points.length) {
    let to = i;
    for (let k = i; k < points.length; k++) {
      const p = points[k]!;
      const width = p.xEnd - from.xNext + (p.hyphen ? s.hyphen : 0);
      if (width <= s.width + 0.01) to = k;
      else if (p.xEnd - from.xNext > s.width) break;
    }
    out.push(setLine(points, to, s, from, points.length - 1));
    const p = points[to]!;
    const gap = p.next > p.end ? 1 : 0;
    from = {
      next: p.next,
      xNext: p.xNext,
      spaces: p.spaces + gap,
      spaceWidth: p.spaceWidth + (gap ? p.xNext - p.xEnd : 0),
    };
    i = to + 1;
  }
  return out;
}

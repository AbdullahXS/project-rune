/**
 * Offline search with ranking, related words and tolerance for typing mistakes.
 *
 * An index of words with tiers of match quality, as search engines for catalogues use (Algolia,
 * Typesense), was chosen over the two usual ones: "contains" has no order and forgives nothing;
 * fuzzy matching over whole texts (Bitap) finds letters scattered through long tag lists. The words
 * of a few thousand items are few, so mistakes are found by comparing with each of them.
 */
import { relatedTo, relatedWords } from "./related.ts";

export interface Described {
  name: string;
  /** Tags, group, maker: found too, but after a hit in the name. */
  more?: string;
}

const NAME = 1;
const MORE = 0.6;
const MATCH = { whole: 1, stem: 0.95, start: 0.8, related: 0.45, inside: 0.4, mistake: 0.35 };

export const wordsOf = (text: string): string[] =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Harman's S-stemmer: joins singular and plural, and never cuts into a word as stronger ones do. */
export function stem(word: string): string {
  if (word.length < 4) return word;
  if (/[^ea]ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  if (/[^us]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** Letters wrong, missing, extra or swapped (optimal string alignment); above `max` it gives up. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, before[j - 2]! + 1);
      }
      row.push(cost);
      if (cost < least) least = cost;
    }
    if (least > max) return max + 1;
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** Mistakes forgiven in a word of this length. */
const allowance = (length: number) => (length < 4 ? 0 : length < 7 ? 1 : 2);

/** Item number to how well it matches one word of the search. */
type Hits = Map<number, number>;

/** Best first; everything in its own order for an empty search. */
export function createSearch<T>(
  items: readonly T[],
  describe: (item: T) => Described,
): (query: string) => T[] {
  /** For each word of the items: where it is, and whether in a name. */
  const places = new Map<string, Hits>();
  const nameLength: number[] = [];
  const nameWords: string[] = [];
  items.forEach((item, n) => {
    const { name, more = "" } = describe(item);
    const names = wordsOf(name);
    nameLength.push(names.length);
    nameWords.push(names.join(" "));
    const put = (word: string, weight: number) => {
      const at = places.get(word) ?? new Map<number, number>();
      if ((at.get(n) ?? 0) < weight) at.set(n, weight);
      places.set(word, at);
    };
    for (const word of names) put(word, NAME);
    for (const word of wordsOf(more)) put(word, MORE);
  });
  const vocabulary = [...places.keys()].map((word) => ({ word, root: stem(word) }));
  /** What a mistake may have been meant as: "enevlope" finds the mail icon through "envelope". */
  const meant = new Set([...places.keys(), ...relatedWords()]);

  const find = (asked: string): Hits => {
    const hits: Hits = new Map();
    const root = stem(asked);
    const near = new Set([...relatedTo(asked), ...relatedTo(root)].map(stem));
    const add = (word: string, quality: number) => {
      for (const [n, weight] of places.get(word)!) {
        const score = quality * weight;
        if ((hits.get(n) ?? 0) < score) hits.set(n, score);
      }
    };
    let direct = false;
    for (const { word, root: other } of vocabulary) {
      let quality = 0;
      if (word === asked) quality = MATCH.whole;
      else if (other === root) quality = MATCH.stem;
      else if (word.startsWith(asked)) {
        quality = MATCH.start * (0.7 + (0.3 * asked.length) / word.length);
      } else if (asked.length > 2 && word.includes(asked)) quality = MATCH.inside;
      if (quality) direct = true;
      else if (near.has(other)) quality = MATCH.related;
      if (quality) add(word, quality);
    }
    if (direct) return hits;
    // Only a word nobody knows is taken for a mistake; the nearest known ones are meant.
    const max = allowance(asked.length);
    let best = max;
    let close: string[] = [];
    if (max > 0) {
      for (const word of meant) {
        // While somebody is typing, the mistake may be in the first letters of a longer word.
        const start = word.length > asked.length ? word.slice(0, asked.length) : word;
        const d = Math.min(distance(asked, word, best), distance(asked, start, best));
        if (d < best) close = [];
        if (d <= best) {
          best = d;
          close.push(word);
        }
      }
    }
    for (const word of close) {
      const quality = MATCH.mistake * (word[0] === asked[0] ? 1 : 0.7);
      if (places.has(word)) add(word, quality);
      const near = new Set([...relatedTo(stem(word))].map(stem));
      for (const { word: other, root } of vocabulary) {
        if (near.has(root)) add(other, quality * MATCH.related);
      }
    }
    return hits;
  };

  return (query) => {
    const whole = wordsOf(query).join(" ");
    const asked = [...new Set(wordsOf(query))].slice(0, 12);
    if (asked.length === 0) return [...items];
    const found = asked.map(find);
    const scores = new Map<number, { words: number; score: number }>();
    for (const hits of found) {
      // Of several words, the one that few items have says more.
      const rare = 1 + Math.log(items.length / Math.max(1, hits.size)) / 10;
      for (const [n, score] of hits) {
        const now = scores.get(n) ?? { words: 0, score: 0 };
        scores.set(n, { words: now.words + 1, score: now.score + score * rare });
      }
    }
    // All words, or if no item has them all, as many as any item has.
    const most = Math.max(0, ...[...scores.values()].map((s) => s.words));
    if (most * 2 < asked.length) return [];
    return [...scores]
      .filter(([, s]) => s.words === most)
      .map(([n, s]) => [n, nameWords[n] === whole ? Infinity : s.score] as const)
      .sort(([a, x], [b, y]) => (x === y ? 0 : y - x) || nameLength[a]! - nameLength[b]! || a - b)
      .map(([n]) => items[n]!);
  };
}

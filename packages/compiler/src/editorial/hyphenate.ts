/**
 * Where words may be divided: Liang's patterns (Word Hy-phen-a-tion by Com-put-er, 1983) as used
 * by TeX. The pattern files stay as published, licence included, and are read as they are.
 */
export type Hyphenator = (word: string) => number[];

export const PATTERN_FILES = {
  "en-us": "hyph-en-us",
  "en-gb": "hyph-en-gb",
  de: "hyph-de-1996",
  fr: "hyph-fr",
  es: "hyph-es",
  it: "hyph-it",
  nl: "hyph-nl",
  pt: "hyph-pt",
  pl: "hyph-pl",
} as const;
export type PatternLanguage = keyof typeof PATTERN_FILES;

/** The patterns for a language tag such as `de-AT`, or null when there are none. */
export function patternsFor(lang: string): PatternLanguage | null {
  const tag = lang.toLowerCase();
  const main = tag.split("-")[0]!;
  if (main === "en") return tag === "en" || tag === "en-us" ? "en-us" : "en-gb";
  return Object.hasOwn(PATTERN_FILES, main) ? (main as PatternLanguage) : null;
}

export function readPatterns(tex: string): Hyphenator {
  const source = tex.replace(/%.*$/gm, "");
  const block = (name: string) =>
    (new RegExp(`\\\\${name}\\s*\\{([^}]*)\\}`).exec(source)?.[1] ?? "")
      .split(/\s+/)
      .filter(Boolean);
  const patterns = new Map<string, Uint8Array>();
  let longest = 0;
  for (const pattern of block("patterns")) {
    const letters = pattern.replace(/\d/g, "");
    const values = new Uint8Array(letters.length + 1);
    let at = 0;
    for (const c of pattern) {
      if (c >= "0" && c <= "9") values[at] = Number(c);
      else at++;
    }
    patterns.set(letters, values);
    longest = Math.max(longest, letters.length);
  }
  const known = new Map<string, number[]>();
  for (const word of block("hyphenation")) {
    const at: number[] = [];
    let length = 0;
    for (const c of word) {
      if (c === "-") at.push(length);
      else length++;
    }
    known.set(word.replaceAll("-", ""), at);
  }

  const done = new Map<string, number[]>();
  return (word) => {
    // Short words and those with capitals inside, such as names of products, stay whole.
    if (word.length < 6 || /\p{Lu}/u.test(word.slice(1)) !== /^\p{Lu}+$/u.test(word)) return [];
    const lower = word.toLowerCase();
    if (lower.length !== word.length) return [];
    let points = known.get(lower) ?? done.get(lower);
    if (!points) {
      const framed = `.${lower}.`;
      const levels = new Uint8Array(framed.length + 1);
      for (let i = 0; i < framed.length; i++) {
        const most = Math.min(longest, framed.length - i);
        for (let length = 1; length <= most; length++) {
          const values = patterns.get(framed.slice(i, i + length));
          if (!values) continue;
          for (let k = 0; k < values.length; k++) {
            if (values[k]! > levels[i + k]!) levels[i + k] = values[k]!;
          }
        }
      }
      points = [];
      for (let i = 2; i <= lower.length - 3; i++) if (levels[i + 1]! % 2 === 1) points.push(i);
      if (done.size > 20000) done.clear();
      done.set(lower, points);
    }
    return points;
  };
}

const ready = new Map<PatternLanguage, Hyphenator>();
export const setHyphenator = (lang: PatternLanguage, hyphenator: Hyphenator) =>
  void ready.set(lang, hyphenator);
export function hyphenatorFor(lang: string): Hyphenator | null {
  const key = patternsFor(lang);
  return key ? (ready.get(key) ?? null) : null;
}

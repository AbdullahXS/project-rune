/** Hyphenation patterns, one file per language, fetched the first time a text needs them. */
import {
  hyphenatorFor,
  measuresChanged,
  type PatternLanguage,
  patternsFor,
  readPatterns,
  setHyphenator,
} from "@rune/compiler";

const FILES: Record<PatternLanguage, () => Promise<{ default: string }>> = {
  "en-us": () => import("@rune/compiler/patterns/hyph-en-us.tex?raw"),
  "en-gb": () => import("@rune/compiler/patterns/hyph-en-gb.tex?raw"),
  de: () => import("@rune/compiler/patterns/hyph-de-1996.tex?raw"),
  fr: () => import("@rune/compiler/patterns/hyph-fr.tex?raw"),
  es: () => import("@rune/compiler/patterns/hyph-es.tex?raw"),
  it: () => import("@rune/compiler/patterns/hyph-it.tex?raw"),
  nl: () => import("@rune/compiler/patterns/hyph-nl.tex?raw"),
  pt: () => import("@rune/compiler/patterns/hyph-pt.tex?raw"),
  pl: () => import("@rune/compiler/patterns/hyph-pl.tex?raw"),
};
const loading = new Map<PatternLanguage, Promise<void>>();

export function loadHyphens(lang: string): Promise<void> {
  const key = patternsFor(lang);
  if (!key || hyphenatorFor(lang)) return Promise.resolve();
  let job = loading.get(key);
  if (!job) {
    job = FILES[key]().then(
      (file) => {
        setHyphenator(key, readPatterns(file.default));
        measuresChanged();
      },
      // Words then stay whole; the next text tries again.
      () => void loading.delete(key),
    );
    loading.set(key, job);
  }
  return job;
}

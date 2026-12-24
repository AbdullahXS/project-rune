/** The web fonts of a design, as files the PDF writer can take outlines from. */

import { googleFontsHref } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { FontBook } from "@rune/print";
import { loadWebFonts } from "./font-cache.ts";
import { documentText } from "./layout.ts";

const field = (rule: string, name: string) =>
  new RegExp(`${name}\\s*:\\s*([^;}]+)`).exec(rule)?.[1]?.trim();

export async function fontBookOf(doc: RuneDocument, signal?: AbortSignal): Promise<FontBook> {
  const book = new FontBook();
  const href = googleFontsHref(doc.dna);
  const fonts = href ? await loadWebFonts(href, documentText(doc), signal) : null;
  if (!fonts) return book;
  for (const [rule] of fonts.css.matchAll(/@font-face\s*\{[^}]*\}/g)) {
    const family = field(rule, "font-family")?.replace(/^["']|["']$/g, "");
    const url = /url\(\s*["']?([^"')]+)/.exec(rule)?.[1];
    const bytes = url ? fonts.files.get(url) : undefined;
    if (!family || !bytes) continue;
    const weights = (field(rule, "font-weight") ?? "400").split(/\s+/).map(Number);
    book.add({
      family,
      bytes,
      weight: [weights[0]!, weights[1] ?? weights[0]!],
      italic: field(rule, "font-style") === "italic",
      unicodeRange: field(rule, "unicode-range"),
    });
  }
  return book;
}

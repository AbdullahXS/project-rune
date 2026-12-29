/** The web fonts of a design, as files the PDF writer can take outlines from. */

import { composeDocument, googleFontsHref, usedAxes } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { FontBook } from "@rune/print";
import { getPlatform } from "../../platform/index.ts";
import { loadWebFonts } from "./font-cache.ts";
import { documentText } from "./layout.ts";

const field = (rule: string, name: string) =>
  new RegExp(`${name}\\s*:\\s*([^;}]+)`).exec(rule)?.[1]?.trim();

/** Fonts that came with the project, under the names the stylesheet gives them. */
async function addUploads(book: FontBook, doc: RuneDocument): Promise<void> {
  for (const font of Object.values(doc.dna.font)) {
    const asset = font.source === "asset" && font.assetId ? doc.assets[font.assetId] : undefined;
    if (asset?.kind !== "font") continue;
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    // The same weights as in the stylesheet, so that a missing bold is made the same way.
    const weight = [Math.min(...font.weights), Math.max(...font.weights)] as const;
    if (blob) book.add({ family: font.family, bytes: blob.bytes, weight });
  }
}

/** Uploaded fonts that may not travel in a file, each with the reason in words for people. */
export async function refusedFonts(doc: RuneDocument): Promise<Map<string, string>> {
  const book = new FontBook();
  await addUploads(book, doc);
  const out = new Map<string, string>();
  for (const { source, family } of Object.values(doc.dna.font)) {
    const why = source === "asset" ? book.refuses([family]) : null;
    if (why === "forbidden") out.set(family, "its maker does not allow this font inside a file");
    else if (why) out.set(family, "its font file cannot be read");
  }
  return out;
}

export async function fontBookOf(doc: RuneDocument, signal?: AbortSignal): Promise<FontBook> {
  const book = new FontBook();
  const href = googleFontsHref(doc.dna, usedAxes(doc));
  // As it is drawn: words from a table of data need letters too.
  const fonts = href ? await loadWebFonts(href, documentText(composeDocument(doc)), signal) : null;
  await addUploads(book, doc);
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

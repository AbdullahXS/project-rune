/**
 * A short mark of how a design looks, to tell later whether it has changed. Two states that say the
 * same have the same mark, so what was changed and taken back counts as unchanged.
 */
import type { RuneDocument } from "@rune/document";
import { Sha256 } from "../platform/sha256.ts";
import { short } from "./prints.ts";

/** Kept by id. What a page shows is found by following the ids in it. */
const BY_ID = [
  "nodes",
  "assets",
  "components",
  "componentSets",
  "compositions",
  "scenes",
  "flows",
] as const;
const ID = /\b[a-z]_[A-Za-z0-9]{6,32}\b/g;

/** Keys in one order: a design that was stored and read again has them in another. */
const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, inner]) => [key, sorted(inner)]),
        )
      : value;
type Named = { name?: unknown };
const textOf = (value: unknown) => JSON.stringify(sorted(value)) ?? "";

/** What a page is, without what only helps to draw it. */
function seenOf(page: RuneDocument["pages"][string]) {
  const { position, guides, grid, notes, ...seen } = page;
  return seen;
}

/** Lets the page do something else between two parts of a large design. */
function breather() {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < 8) return;
    await new Promise((done) => setTimeout(done, 0));
    since = performance.now();
  };
}

/**
 * Marks of one state of a design. `parts`: the pages and films it is about, with all they use. None:
 * the whole project. Names of projects, pages, films and layers do not count.
 */
export function markerOf(doc: RuneDocument) {
  const known = new Map<string, string>();
  const text = (id: string, { name: _, ...value }: Named): string => {
    const found = known.get(id) ?? textOf(value);
    known.set(id, found);
    return found;
  };
  return (parts: readonly string[] = []) => markOf(doc, parts, text);
}

async function markOf(
  doc: RuneDocument,
  parts: readonly string[],
  text: (id: string, value: Named) => string,
): Promise<string> {
  const breathe = breather();
  const texts = new Map<string, string>();
  const pages = new Set(parts.length ? parts.filter((id) => doc.pages[id]) : doc.pageOrder);
  const waiting: string[] = [...parts];
  const take = async (id: string, value: Named) => {
    const written = text(id, value);
    texts.set(id, written);
    await breathe();
    if (parts.length) waiting.push(...(written.match(ID) ?? []));
  };

  if (!parts.length) {
    texts.set("order", textOf(doc.pageOrder));
    for (const kind of BY_ID) {
      for (const [id, value] of Object.entries(doc[kind] ?? {})) await take(id, value);
    }
  }
  // The elements of a parent page appear on the pages that name it.
  for (const id of pages) {
    const parent = doc.pages[id]?.parent?.pageId;
    if (parent) pages.add(parent);
    const page = doc.pages[id];
    if (page) await take(id, seenOf(page));
  }
  for (;;) {
    for (let id = waiting.pop(); id; id = waiting.pop()) {
      if (texts.has(id)) continue;
      for (const kind of BY_ID) {
        const value = (doc[kind] as Record<string, Named> | undefined)?.[id];
        if (value) await take(id, value);
      }
    }
    // A text that runs on through several boxes: what stands in one depends on the others.
    for (const [id, flow] of Object.entries(doc.flows ?? {})) {
      if (!texts.has(id) && flow.boxes.some((box) => texts.has(box))) waiting.push(id);
    }
    if (!waiting.length) break;
  }

  const { list, texts: words, pages: titles } = doc.languages ?? {};
  const spoken = (all: Record<string, Record<string, unknown>> | undefined) =>
    Object.entries(all ?? {}).map(([lang, by]) => [
      lang,
      Object.fromEntries(Object.entries(by).filter(([id]) => texts.has(id))),
    ]);
  const { dna, settings, data, variables, modeGroups, meta } = doc;
  const shared = { dna, settings, data, variables, modeGroups, lang: meta.lang, seo: meta.seo };
  texts.set("shared", textOf({ ...shared, list, words: spoken(words), titles: spoken(titles) }));

  const hash = new Sha256();
  const encoder = new TextEncoder();
  for (const id of [...texts.keys()].sort()) {
    hash.update(encoder.encode(`${id} ${texts.get(id)}\n`));
    await breathe();
  }
  return short(hash.hex());
}

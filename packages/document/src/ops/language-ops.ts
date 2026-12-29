import { z } from "zod";
import type { RuneDocument } from "../schema/document.ts";
import {
  LanguageSchema,
  type Languages,
  LanguageTagSchema,
  MAX_LANGUAGES,
  type PageTranslation,
  PageTranslationSchema,
  type Translation,
  TranslationSchema,
  type Words,
} from "../schema/languages.ts";
import { NodeIdSchema, PageIdSchema } from "../schema/primitives.ts";
import type { Table } from "../schema/table.ts";
import { resolveToken, visitTokenRefs } from "../tokens.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  type DocDraft,
  defineOp,
  getNode,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";

type Book<T> = Record<string, Record<string, T>>;

/** Writes one entry; without a value it goes, and with it whatever is left empty. */
function put<T extends object>(
  languages: Languages,
  shelf: "texts" | "pages",
  lang: string,
  id: string,
  value: T | null,
): void {
  const books = languages as unknown as Record<string, Book<T> | undefined>;
  if (value && Object.values(value).some((v) => v !== undefined)) {
    books[shelf] ??= {};
    const book = books[shelf] as Book<T>;
    book[lang] ??= {};
    (book[lang] as Record<string, T>)[id] = structuredClone(value);
    return;
  }
  const book = books[shelf];
  const own = book && Object.hasOwn(book, lang) ? book[lang] : undefined;
  if (!book || !own) return;
  delete own[id];
  if (Object.keys(own).length === 0) delete book[lang];
  if (Object.keys(book).length === 0) delete books[shelf];
}

function listed(draft: DocDraft, lang: string): Languages {
  const { languages } = draft;
  if (!languages?.list.some((l) => l.lang === lang)) {
    throw new OpError("NOT_FOUND", `This design has no language "${lang}"`);
  }
  return languages as Languages;
}

export const languageSet = defineOp({
  type: "language.set",
  summary:
    "Add another language to the design, or change its currency (null clears). With an index it takes that place in the list.",
  params: z.strictObject({
    lang: LanguageTagSchema,
    currency: LanguageSchema.shape.currency.nullable(),
    index: z.number().int().min(0).max(MAX_LANGUAGES).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (draft.meta.lang === p.lang) {
      throw new OpError("CONFLICT", "The design itself is in this language");
    }
    draft.languages ??= { list: [] };
    const { list } = draft.languages;
    const at = list.findIndex((l) => l.lang === p.lang);
    if (at < 0 && list.length >= MAX_LANGUAGES) {
      throw new OpError("LIMIT", `A design can have ${MAX_LANGUAGES} languages`);
    }
    const language = at < 0 ? { lang: p.lang } : plainCopy(list[at] as Languages["list"][number]);
    if (p.currency === null) delete language.currency;
    else if (p.currency !== undefined) language.currency = p.currency;
    if (at >= 0) list.splice(at, 1);
    list.splice(p.index ?? (at < 0 ? list.length : at), 0, language);
  },
});

export const languageRemove = defineOp({
  type: "language.remove",
  summary: "Take a language out of the design, with everything written in it.",
  params: z.strictObject({ lang: LanguageTagSchema }),
  actors: ["user", "system"],
  apply(draft, p) {
    const languages = listed(draft, p.lang);
    if (languages.list.length === 1) {
      delete draft.languages;
      return;
    }
    languages.list.splice(
      languages.list.findIndex((l) => l.lang === p.lang),
      1,
    );
    for (const shelf of ["texts", "pages"] as const) {
      const book = languages[shelf];
      if (!book) continue;
      delete book[p.lang];
      if (Object.keys(book).length === 0) delete languages[shelf];
    }
  },
});

export const languageTranslate = defineOp({
  type: "language.translate",
  summary:
    "Set what elements and pages say in another language, by id. An entry replaces the one before; null removes it.",
  params: z.strictObject({
    lang: LanguageTagSchema,
    texts: z.record(NodeIdSchema, TranslationSchema.nullable()).optional(),
    pages: z.record(PageIdSchema, PageTranslationSchema.nullable()).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const languages = listed(draft, p.lang);
    visitTokenRefs([p.texts, p.pages], ({ token }) => {
      if (resolveToken(asDoc(draft).dna, token) === undefined) {
        throw new OpError("NOT_FOUND", `Token "${token}" does not exist`);
      }
    });
    for (const [nodeId, value] of Object.entries(p.texts ?? {})) {
      getNode(draft, nodeId);
      assertEditable(draft, nodeId, ctx);
      put<Translation>(languages, "texts", p.lang, nodeId, value);
    }
    for (const [pageId, value] of Object.entries(p.pages ?? {})) {
      if (!Object.hasOwn(draft.pages, pageId)) {
        throw new OpError("NOT_FOUND", `Page ${pageId} does not exist`);
      }
      put<PageTranslation>(languages, "pages", p.lang, pageId, value);
    }
  },
});

/** Gives copies the words of their originals in every language. */
export function copyWords(draft: DocDraft, copies: ReadonlyMap<string, string>): void {
  const languages = draft.languages as Languages | undefined;
  for (const [lang, texts] of Object.entries(plainCopy(languages?.texts ?? {}))) {
    for (const [from, to] of copies) {
      const own = Object.hasOwn(texts, from) ? texts[from] : undefined;
      if (own) put(languages as Languages, "texts", lang, to, own);
    }
  }
}

/** The same for a copied tree, whose elements come in the same order. */
export function copyTreeWords(draft: DocDraft, from: string, to: string): void {
  if (!draft.languages?.texts) return;
  const copies = subtreeIds(draft, to);
  copyWords(draft, new Map(subtreeIds(draft, from).map((id, i) => [id, copies[i] as string])));
}

/**
 * What an instance says instead of its component, or a page instead of its parent page, goes to
 * the elements that take their place.
 */
export function detachWords(
  draft: DocDraft,
  said: (languages: Languages, lang: string) => Readonly<Record<string, Words>> | undefined,
  copies: ReadonlyMap<string, string>,
  changed: ReadonlySet<string>,
): void {
  const languages = draft.languages as Languages | undefined;
  if (!languages) return;
  copyWords(draft, copies);
  for (const { lang } of plainCopy(languages.list)) {
    const parts = plainCopy(said(languages, lang) ?? {});
    const texts = plainCopy(languages.texts?.[lang] ?? {});
    for (const [from, to] of copies) {
      const words = Object.hasOwn(parts, from) ? parts[from] : undefined;
      const { words: _component, ...rest } = texts[to] ?? {};
      if (words) put(languages, "texts", lang, to, { ...rest, words });
      // The component's words in this language say something else than the instance did.
      else if (changed.has(from)) put(languages, "texts", lang, to, rest);
      const inner = Object.entries(parts).flatMap(([place, value]) =>
        place.startsWith(`${from}.`) ? [[place.slice(from.length + 1), value] as const] : [],
      );
      if (inner.length > 0) {
        const now = languages.texts?.[lang]?.[to];
        put(languages, "texts", lang, to, {
          ...plainCopy(now ?? {}),
          parts: { ...plainCopy(now?.parts ?? {}), ...Object.fromEntries(inner) },
        });
      }
    }
  }
}

/** Brings the words of elements that come back from an earlier version, in languages still here. */
export function bringWords(
  draft: DocDraft,
  from: RuneDocument,
  ids: ReadonlyMap<string, string>,
): void {
  const languages = draft.languages as Languages | undefined;
  for (const { lang } of plainCopy(languages?.list ?? [])) {
    for (const [then, now] of ids) {
      const book = from.languages?.texts?.[lang];
      const own = book && Object.hasOwn(book, then) ? book[then] : undefined;
      if (own) put(languages as Languages, "texts", lang, now, own);
    }
  }
}

/** Rows and columns that move take the words of their cells along, in every language. */
export function moveCellWords(draft: DocDraft, nodeId: string, from: Table, to: Table): void {
  const languages = draft.languages as Languages | undefined;
  const places = new Map<string, [row: number, column: number][]>();
  for (const [r, row] of to.rows.entries()) {
    for (const [c, { text }] of row.cells.entries()) {
      if (text) places.set(text, [...(places.get(text) ?? []), [r, c]]);
    }
  }
  for (const [lang, texts] of Object.entries(plainCopy(languages?.texts ?? {}))) {
    const entry = Object.hasOwn(texts, nodeId) ? texts[nodeId] : undefined;
    if (!entry?.parts) continue;
    const kept: [string, Words][] = [];
    const parts: Record<string, Words> = {};
    for (const [place, words] of Object.entries(entry.parts)) {
      const [r = -1, c = -1] = place.split(".").map(Number);
      const text = from.rows[r]?.cells[c]?.text;
      if (text === undefined) kept.push([place, words]);
      else if (to.rows[r]?.cells[c]?.text === text) parts[place] = words;
      else {
        const next = (places.get(text) ?? [])
          .filter(([y, x]) => from.rows[y]?.cells[x]?.text !== text)
          .sort((a, b) => Math.hypot(a[0] - r, a[1] - c) - Math.hypot(b[0] - r, b[1] - c))
          .find(([y, x]) => !Object.hasOwn(parts, `${y}.${x}`));
        if (next) parts[next.join(".")] = words;
        // Typed anew: the translation stays and counts as out of date.
        else if (from.rows.length === to.rows.length && to.rows[r]?.cells[c]?.text) {
          kept.push([place, words]);
        }
      }
    }
    for (const [place, words] of kept) if (!Object.hasOwn(parts, place)) parts[place] = words;
    const { parts: _, ...rest } = entry;
    const next = { ...rest, ...(Object.keys(parts).length > 0 && { parts }) };
    if (JSON.stringify(next) !== JSON.stringify(entry)) {
      put(languages as Languages, "texts", lang, nodeId, next);
    }
  }
}

/** Forgets the words of elements and pages that a change took away. */
export function dropWords(draft: DocDraft): void {
  const languages = draft.languages as Languages | undefined;
  if (!languages) return;
  for (const [shelf, there] of [
    ["texts", draft.nodes],
    ["pages", draft.pages],
  ] as const) {
    for (const [lang, book] of Object.entries(plainCopy(languages[shelf] ?? {}))) {
      for (const id of Object.keys(book)) {
        if (!Object.hasOwn(there, id)) put(languages, shelf, lang, id, null);
      }
    }
  }
}

export const LANGUAGE_OPS = [languageSet, languageRemove, languageTranslate] as const;

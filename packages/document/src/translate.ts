/** What a design says in its other languages: the design in one of them, and what is missing. */
import { translationOf } from "./languages.ts";
import type { Operation } from "./ops/registry.ts";
import type { Page, RuneDocument } from "./schema/document.ts";
import type { ParentOverride } from "./schema/editorial.ts";
import type { PageTranslation, Translation, Words } from "./schema/languages.ts";
import type { InstanceOverride, RuneNode } from "./schema/nodes.ts";
import type { Table } from "./schema/table.ts";
import type { TextRun } from "./schema/text.ts";
import { adjustRuns, normalizeRuns } from "./text-runs.ts";

/** Something that can be said in another language. */
export interface Saying {
  key: string;
  nodeId?: string;
  pageId?: string;
  /** `words`, `label`, `alt`, `title`, `description`, or a place inside the element. */
  place: string;
  text: string;
  runs: readonly TextRun[];
  /** What it says in the other language. */
  said: { text: string; runs: readonly TextRun[] } | null;
  /** `old`: the design says something else than when this was translated. */
  state: "missing" | "old" | "done";
}

const OWN_PLACES = new Set(["words", "label", "alt", "title", "description"]);
/** Numbers, signs and fields stay the same everywhere. */
const hasWords = (text: string) => /\p{L}/u.test(text.replace(/\{\{[^{}\n]*\}\}/g, ""));

/** What a language calls itself, such as "Deutsch". */
export function ownLanguageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return tag;
  }
}

interface Spoken {
  place: string;
  text: string;
  runs?: readonly TextRun[] | undefined;
}

/** The words of an element that has some of its own. */
const wordsOf = (node: RuneNode): string | undefined =>
  node.type === "text" || node.type === "heading" || node.type === "link"
    ? node.props.text
    : node.type === "button"
      ? node.props.label
      : undefined;

/** What an element says itself, by the place a translation of it has. */
function spokenBy(doc: RuneDocument, node: RuneNode, entry: Translation): Spoken[] {
  const out: Spoken[] = [];
  if (node.type === "text" || node.type === "heading") {
    out.push({ place: "words", text: node.props.text, runs: node.props.runs });
  } else if (node.type === "link") {
    // The name of a language on the link to it is the same everywhere.
    const to = languagePath(doc, node.props.href)?.lang;
    if (!to || node.props.text !== ownLanguageName(to)) {
      out.push({ place: "words", text: node.props.text });
    }
  } else if (node.type === "button") out.push({ place: "words", text: node.props.label });
  else if (node.type === "frame") {
    const { table, form } = node.props;
    if (table?.caption) out.push({ place: "caption", text: table.caption });
    for (const [r, row] of (table?.rows ?? []).entries()) {
      for (const [c, cell] of row.cells.entries()) {
        out.push({ place: `${r}.${c}`, text: cell.text, runs: cell.runs });
      }
    }
    if (form) {
      for (const field of form.fields) out.push({ place: field.id, text: field.label });
      out.push({ place: "button", text: form.button }, { place: "thanks", text: form.thanks });
    }
  } else if (node.type === "instance") {
    for (const [part, own] of Object.entries(node.props.overrides ?? {})) {
      if (own.text !== undefined) out.push({ place: part, text: own.text });
      for (const [inner, { text }] of Object.entries(own.parts ?? {})) {
        if (text !== undefined) out.push({ place: `${part}.${inner}`, text });
      }
    }
    // Only this language says something else here than the component does.
    for (const place of Object.keys(entry.parts ?? {})) {
      if (out.some((s) => s.place === place)) continue;
      const original = doc.nodes[place.split(".").at(-1) ?? ""];
      const text = original && wordsOf(original);
      if (text) out.push({ place, text });
    }
  }
  if (node.a11y?.label) out.push({ place: "label", text: node.a11y.label });
  if (node.a11y?.alt) out.push({ place: "alt", text: node.a11y.alt });
  return out;
}

function saying(
  id: { nodeId: string } | { pageId: string },
  { place, text, runs = [] }: Spoken,
  entry: Translation & PageTranslation,
): Saying {
  const plain = OWN_PLACES.has(place) && place !== "words";
  const value = plain
    ? entry[place as "label"]
    : place === "words"
      ? entry.words
      : entry.parts && Object.hasOwn(entry.parts, place)
        ? entry.parts[place]
        : undefined;
  const words: Words | undefined = typeof value === "string" ? { text: value } : value;
  return {
    key: `${Object.values(id)[0]}/${place}`,
    ...id,
    place,
    text,
    runs,
    said: words ? { text: words.text, runs: words.runs ?? [] } : null,
    state: !words ? "missing" : words.of !== undefined && words.of !== text ? "old" : "done",
  };
}

/** Everything the design says, in the order it is read, with what it says in a language. */
export function sayings(doc: RuneDocument, lang: string): Saying[] {
  const out: Saying[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    const node = doc.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    const entry = translationOf(doc, lang, id) ?? {};
    for (const spoken of spokenBy(doc, node, entry)) {
      if (hasWords(spoken.text)) out.push(saying({ nodeId: id }, spoken, entry));
    }
    for (const child of node.children) walk(child);
  };
  const books = doc.languages?.pages;
  const book = books && Object.hasOwn(books, lang) ? books[lang] : undefined;
  for (const pageId of doc.pageOrder) {
    const page = doc.pages[pageId];
    if (!page) continue;
    const entry = (book && Object.hasOwn(book, pageId) && book[pageId]) || {};
    const add = (place: string, text: string | undefined) => {
      if (text && hasWords(text)) out.push(saying({ pageId }, { place, text }, entry));
    };
    add("title", page.seo?.title);
    add("description", page.seo?.description);
    for (const [nodeId, own] of Object.entries(page.parent?.overrides ?? {})) add(nodeId, own.text);
    walk(page.rootId);
  }
  for (const component of Object.values(doc.components ?? {})) walk(component.rootId);
  return out;
}

export interface Said {
  text: string;
  runs?: readonly TextRun[] | undefined;
}

/** The change that writes translations by the key of their saying; null or no words takes one out. */
export function sayOps(
  doc: RuneDocument,
  lang: string,
  changes: ReadonlyMap<string, Said | null>,
): Operation[] {
  const texts: Record<string, Translation | null> = {};
  const pages: Record<string, PageTranslation | null> = {};
  for (const { key, nodeId, pageId, place, text } of sayings(doc, lang)) {
    const said = changes.get(key);
    if (said === undefined) continue;
    const id = (nodeId ?? pageId) as string;
    const shelf = (nodeId ? texts : pages) as Record<string, Translation & PageTranslation>;
    shelf[id] ??= structuredClone(
      (nodeId ? translationOf(doc, lang, id) : doc.languages?.pages?.[lang]?.[id]) ?? {},
    );
    const entry = shelf[id];
    const value = said?.text ? said : null;
    if (OWN_PLACES.has(place) && place !== "words") {
      if (value) entry[place as "label"] = value.text;
      else delete entry[place as "label"];
      continue;
    }
    const runs = value ? normalizeRuns(value.text, value.runs as TextRun[]) : [];
    const words: Words | null = value && {
      text: value.text,
      ...(runs.length > 0 && { runs }),
      of: text,
    };
    if (place === "words") {
      if (words) entry.words = words;
      else delete entry.words;
    } else {
      const { [place]: _, ...parts } = entry.parts ?? {};
      if (words) parts[place] = words;
      if (Object.keys(parts).length > 0) entry.parts = parts;
      else delete entry.parts;
    }
  }
  const some = (shelf: object) => Object.keys(shelf).length > 0;
  if (!some(texts) && !some(pages)) return [];
  return [
    {
      type: "language.translate",
      params: { lang, ...(some(texts) && { texts }), ...(some(pages) && { pages }) },
    } as Operation,
  ];
}

const own = <T>(book: Record<string, T> | undefined, key: string): T | undefined =>
  book && Object.hasOwn(book, key) ? book[key] : undefined;

/** The formatting of a translation, or none: that of the design belongs to its own words. */
function withWords<T extends object>(value: T, words: Words | undefined): T {
  if (!words) return value;
  const { runs: _, ...rest } = value as T & { runs?: unknown };
  return { ...rest, text: words.text, ...(words.runs && { runs: words.runs }) } as unknown as T;
}

function sayNode(node: RuneNode, entry: Translation): RuneNode {
  const { words, parts, href, label, alt } = entry;
  let next = node;
  const props = (change: object) => {
    next = { ...next, props: { ...next.props, ...change } } as RuneNode;
  };
  if (node.type === "text" || node.type === "heading" || node.type === "link") {
    if (words) next = { ...node, props: withWords(node.props, words) } as RuneNode;
  } else if (node.type === "button") {
    if (words) props({ label: words.text });
  } else if (node.type === "frame" && parts) {
    const { table, form } = node.props;
    if (table) {
      props({
        table: {
          ...table,
          ...(table.caption && parts.caption && { caption: parts.caption.text }),
          rows: table.rows.map((row, r) => ({
            ...row,
            cells: row.cells.map((cell, c) => withWords(cell, own(parts, `${r}.${c}`))),
          })),
        },
      });
    }
    if (form) {
      props({
        form: {
          fields: form.fields.map((f) => ({ ...f, label: own(parts, f.id)?.text || f.label })),
          button: parts.button?.text || form.button,
          thanks: parts.thanks?.text || form.thanks,
        },
      });
    }
  } else if (node.type === "instance" && parts) {
    const overrides: Record<string, InstanceOverride> = { ...node.props.overrides };
    for (const [place, value] of Object.entries(parts)) {
      const [part = "", inner] = place.split(".");
      const now = own(overrides, part);
      overrides[part] = !inner
        ? { ...now, text: value.text }
        : {
            ...now,
            parts: { ...now?.parts, [inner]: { ...own(now?.parts, inner), text: value.text } },
          };
    }
    props({ overrides });
  }
  if (href && (node.type === "link" || (node.type === "button" && node.props.href))) {
    props({ href });
  }
  if (label !== undefined || alt !== undefined) {
    next = {
      ...next,
      a11y: {
        ...next.a11y,
        ...(label !== undefined && { label }),
        ...(alt !== undefined && { alt }),
      },
    } as RuneNode;
  }
  return next;
}

function sayPage(page: Page, { title, description, parts }: PageTranslation): Page {
  const overrides: Record<string, ParentOverride> = { ...page.parent?.overrides };
  for (const [nodeId, words] of Object.entries(parts ?? {})) {
    const now = own(overrides, nodeId);
    if (now?.text !== undefined) overrides[nodeId] = { ...now, text: words.text };
  }
  return {
    ...page,
    ...((title || description) && {
      seo: { ...page.seo, ...(title && { title }), ...(description && { description }) },
    }),
    ...(page.parent && parts && { parent: { ...page.parent, overrides } }),
  };
}

const RIGHT_TO_LEFT = new Set(["Arab", "Hebr", "Syrc", "Thaa", "Nkoo", "Adlm", "Rohg"]);
/** Whether a language is written from right to left. */
export function writtenFromRight(tag: string): boolean {
  try {
    return RIGHT_TO_LEFT.has(new Intl.Locale(tag).maximize().script ?? "");
  } catch {
    return false;
  }
}

const turnedRoots = new WeakMap<RuneNode, RuneNode>();
/** The whole page runs the way of the language, not only its paragraphs. */
function turned(root: RuneNode, direction: "ltr" | "rtl"): RuneNode {
  const now = root.style.base.direction;
  if (direction === "rtl" ? now === "rtl" : now !== "rtl") return root;
  let next = turnedRoots.get(root);
  if (next?.style.base.direction !== direction) {
    const base = { ...root.style.base, direction };
    next = { ...root, style: { ...root.style, base } } as RuneNode;
    turnedRoots.set(root, next);
  }
  return next;
}

/** By the translation, so that an element stays the same object while nothing about it changes. */
const saidNodes = new WeakMap<Translation, { from: RuneNode; to: RuneNode }>();
const saidDocs = new WeakMap<RuneDocument, Map<string, RuneDocument>>();

/** The design as it is in one of its languages. What is not translated stays as it is. */
export function inLanguage(doc: RuneDocument, lang: string | null | undefined): RuneDocument {
  if (!lang || lang === doc.meta.lang || !doc.languages?.list.some((l) => l.lang === lang)) {
    return doc;
  }
  let made = saidDocs.get(doc);
  if (!made) {
    made = new Map();
    saidDocs.set(doc, made);
  }
  const hit = made.get(lang);
  if (hit) return hit;
  const nodes = { ...doc.nodes };
  for (const [id, entry] of Object.entries(own(doc.languages.texts, lang) ?? {})) {
    const from = own(doc.nodes, id);
    if (!from) continue;
    let said = saidNodes.get(entry);
    if (said?.from !== from) {
      said = { from, to: sayNode(from, entry) };
      saidNodes.set(entry, said);
    }
    nodes[id] = said.to;
  }
  const direction = writtenFromRight(lang) ? "rtl" : "ltr";
  for (const { rootId } of Object.values(doc.pages)) {
    const root = own(nodes, rootId);
    if (root) nodes[rootId] = turned(root, direction);
  }
  const pages = { ...doc.pages };
  for (const [id, entry] of Object.entries(own(doc.languages.pages, lang) ?? {})) {
    const page = own(doc.pages, id);
    if (page) pages[id] = sayPage(page, entry);
  }
  const next: RuneDocument = { ...doc, meta: { ...doc.meta, lang }, nodes, pages };
  made.set(lang, next);
  return next;
}

/** A path such as `/de/about` in the site of a design with a German version, or null. */
export function languagePath(
  doc: RuneDocument,
  href: string,
): { lang: string; href: string } | null {
  const [, first = "", rest = ""] = /^\/([^/?#]+)(.*)$/.exec(href) ?? [];
  const lang =
    doc.languages && languagesOf(doc).find((l) => l.toLowerCase() === first.toLowerCase());
  // A page of this name was there first.
  if (!lang || Object.values(doc.pages).some((p) => p.slug === first)) return null;
  return { lang, href: rest.startsWith("/") ? rest : `/${rest}` };
}

/** Every language of a design, its own first. */
export const languagesOf = (doc: RuneDocument): string[] => [
  doc.meta.lang,
  ...(doc.languages?.list.map((l) => l.lang) ?? []),
];

/**
 * A text with its formatting as numbered marks, `Call <1>now</1>`, for programs that know only
 * plain text. Reading it back gives each number the formatting it had.
 */
export function markText(text: string, runs: readonly TextRun[]): string {
  let out = "";
  let at = 0;
  for (const [i, run] of runs.entries()) {
    out += `${text.slice(at, run.start)}<${i + 1}>${text.slice(run.start, run.end)}</${i + 1}>`;
    at = run.end;
  }
  return out + text.slice(at);
}

export function readMarks(marked: string, runs: readonly TextRun[]): Said {
  let text = "";
  let at = 0;
  const out: TextRun[] = [];
  for (const match of marked.matchAll(/<(\d{1,4})>([\s\S]*?)<\/\1>/g)) {
    const run = runs[Number(match[1]) - 1];
    if (!run) continue;
    text += marked.slice(at, match.index);
    const start = text.length;
    text += match[2];
    if (text.length > start) out.push({ ...run, start, end: text.length });
    at = match.index + match[0].length;
  }
  text += marked.slice(at);
  return { text, runs: out };
}

/**
 * Changes made while the design is shown in another language: new words go into that language, and
 * everything else into the design. Panels may have read the design or what is shown; words equal to
 * either were not changed.
 */
export function speakIn(doc: RuneDocument, lang: string, ops: readonly Operation[]): Operation[] {
  const shownDoc = inLanguage(doc, lang);
  if (shownDoc === doc) return [...ops];
  const texts: Record<string, Translation> = {};
  const pages: Record<string, PageTranslation> = {};
  const entryOf = (id: string): Translation => {
    texts[id] ??= structuredClone(translationOf(doc, lang, id) ?? {});
    return texts[id];
  };
  const part = (entry: { parts?: Record<string, Words> | undefined }, place: string, w: Words) => {
    entry.parts = { ...entry.parts, [place]: w };
  };
  const rest = ops.flatMap((op): Operation[] => {
    const params = op.params as {
      nodeId?: string;
      pageId?: string;
      props?: Record<string, unknown>;
      unset?: string[];
      table?: Table;
      a11y?: { label?: string; alt?: string };
      set?: ParentOverride | null;
    };
    const node = own(doc.nodes, params.nodeId ?? "");
    if (!node) return [op];
    const shown = shownDoc.nodes[node.id] as RuneNode;
    if (op.type === "node.updateA11y") {
      const { label, alt, ...others } = params.a11y ?? {};
      if (label === undefined && alt === undefined) return [op];
      const entry = entryOf(node.id);
      if (label !== undefined) entry.label = label;
      if (alt !== undefined) entry.alt = alt;
      return Object.keys(others).length > 0 ? [{ ...op, params: { ...params, a11y: others } }] : [];
    }
    if (op.type === "page.override" && params.pageId && params.set?.text !== undefined) {
      const { text, ...others } = params.set;
      const { pageId } = params;
      const page = own(doc.pages, pageId);
      const of = own(page?.parent?.overrides, node.id)?.text;
      // Only words the page itself puts there can be said otherwise.
      if (of === undefined) return [op];
      pages[pageId] ??= structuredClone(own(own(doc.languages?.pages, lang), pageId) ?? {});
      part(pages[pageId], node.id, { text, of });
      return Object.keys(others).length > 0 ? [{ ...op, params: { ...params, set: others } }] : [];
    }
    if (op.type === "table.set" && params.table && node.type === "frame" && node.props.table) {
      const { table } = params;
      const main = node.props.table;
      const now = (shown as typeof node).props.table as Table;
      const same =
        table.rows.length === main.rows.length && table.columns.length === main.columns.length;
      const next = structuredClone(table);
      if (!same) {
        // Rows or columns came, went or moved. Words of this language on them go back to the design's.
        const back = new Map<string, Table["rows"][number]["cells"][number]>();
        for (const [r, row] of now.rows.entries()) {
          for (const [c, { text }] of row.cells.entries()) {
            const of = main.rows[r]?.cells[c];
            if (of && text !== of.text && !back.has(text)) back.set(text, of);
          }
        }
        for (const cell of next.rows.flatMap((row) => row.cells)) {
          const of = back.get(cell.text);
          if (!of) continue;
          cell.text = of.text;
          if (of.runs) cell.runs = structuredClone(of.runs);
          else delete cell.runs;
        }
        if (main.caption && next.caption === now.caption) next.caption = main.caption;
        return [{ ...op, params: { ...params, table: next } }];
      }
      if (table.caption && table.caption !== main.caption && table.caption !== now.caption) {
        if (main.caption) {
          part(entryOf(node.id), "caption", { text: table.caption, of: main.caption });
        }
      }
      if (main.caption && table.caption) next.caption = main.caption;
      for (const [r, row] of next.rows.entries()) {
        for (const [c, cell] of row.cells.entries()) {
          const of = main.rows[r]?.cells[c];
          const said = now.rows[r]?.cells[c];
          if (!of || !said) continue;
          const is = (other: typeof of) =>
            cell.text === other.text &&
            JSON.stringify(cell.runs ?? []) === JSON.stringify(other.runs ?? []);
          if (!is(of) && !is(said) && (of.text || cell.text)) {
            // An empty cell says nothing yet in any language.
            if (!of.text) continue;
            part(entryOf(node.id), `${r}.${c}`, {
              text: cell.text,
              ...(cell.runs && { runs: cell.runs }),
              of: of.text,
            });
          }
          cell.text = of.text;
          if (of.runs) cell.runs = structuredClone(of.runs);
          else delete cell.runs;
        }
      }
      return JSON.stringify(next) === JSON.stringify(main)
        ? []
        : [{ ...op, params: { ...params, table: next } }];
    }
    if (op.type !== "node.updateProps") return [op];
    const props = { ...params.props };
    let unset = params.unset ?? [];
    const main = wordsOf(node);
    if (main !== undefined) {
      const key = node.type === "button" ? "label" : "text";
      if (key in props || "runs" in props || unset.includes("runs")) {
        const now = wordsOf(shown) as string;
        const text = key in props ? String(props[key]) : now;
        const old = (shown.props as { runs?: TextRun[] }).runs;
        const runs = unset.includes("runs")
          ? []
          : "runs" in props
            ? ((props.runs as TextRun[] | undefined) ?? [])
            : adjustRuns(now, old, text);
        entryOf(node.id).words = { text, ...(runs.length > 0 && { runs }), of: main };
        delete props[key];
        delete props.runs;
        unset = unset.filter((k) => k !== "runs");
      }
      if (typeof props.href === "string" && (node.props as { href?: string }).href) {
        entryOf(node.id).href = props.href;
        delete props.href;
      }
    }
    const form = props.form as (typeof node.props & { form?: unknown })["form"] | undefined;
    if (node.type === "frame" && node.props.form && form) {
      const of = node.props.form;
      const now = (shown as typeof node).props.form ?? of;
      const next = structuredClone(form) as typeof of;
      const word = (place: string, text: string, before: string, said: string): string => {
        if (text === before || text === said) return before;
        part(entryOf(node.id), place, { text, of: before });
        return before;
      };
      next.button = word("button", next.button, of.button, now.button);
      next.thanks = word("thanks", next.thanks, of.thanks, now.thanks);
      for (const field of next.fields) {
        const before = of.fields.find((f) => f.id === field.id);
        const said = now.fields.find((f) => f.id === field.id);
        if (before && said) field.label = word(field.id, field.label, before.label, said.label);
      }
      if (JSON.stringify(next) === JSON.stringify(of)) delete props.form;
      else props.form = next;
    }
    if (node.type === "instance" && props.overrides) {
      const before = node.props.overrides ?? {};
      const said = (shown as typeof node).props.overrides ?? {};
      const next = structuredClone(props.overrides) as Record<string, InstanceOverride>;
      const word = (
        at: { text?: string | undefined },
        place: string,
        was: string | undefined,
        now: string | undefined,
      ) => {
        if (at.text === undefined) return;
        if (at.text !== was && at.text !== now) {
          const original = doc.nodes[place.split(".").at(-1) ?? ""];
          const of = was ?? (original && wordsOf(original));
          part(entryOf(node.id), place, { text: at.text, ...(of !== undefined && { of }) });
        }
        if (was === undefined) delete at.text;
        else at.text = was;
      };
      for (const [id, value] of Object.entries(next)) {
        word(value, id, own(before, id)?.text, own(said, id)?.text);
        for (const [inner, held] of Object.entries(value.parts ?? {})) {
          word(
            held,
            `${id}.${inner}`,
            own(own(before, id)?.parts, inner)?.text,
            own(own(said, id)?.parts, inner)?.text,
          );
          if (Object.keys(held).length === 0) delete value.parts?.[inner];
        }
        if (value.parts && Object.keys(value.parts).length === 0) delete value.parts;
        if (Object.keys(value).length === 0) delete next[id];
      }
      if (JSON.stringify(next) === JSON.stringify(before)) delete props.overrides;
      else props.overrides = next;
    }
    if (Object.keys(props).length === 0 && unset.length === 0) return [];
    const { unset: _, ...others } = params;
    return [{ ...op, params: { ...others, props, ...(unset.length > 0 && { unset }) } }];
  });
  const some = (shelf: object) => Object.keys(shelf).length > 0;
  if (!some(texts) && !some(pages)) return rest;
  return [
    ...rest,
    {
      type: "language.translate",
      params: { lang, ...(some(texts) && { texts }), ...(some(pages) && { pages }) },
    } as Operation,
  ];
}

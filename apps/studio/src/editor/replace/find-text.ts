/** Every text of a project, and other words in its place: pages, components, tables, forms, films. */
import {
  type InstanceOverride,
  type Operation,
  type RuneDocument,
  type RuneNode,
  spliceText,
  type TextRun,
  type Translation,
  type Words,
} from "@rune/document";
import { op } from "../interface/ops.ts";

/** Where a text belongs, to lead there. */
export interface Place {
  nodeId?: string;
  pageId?: string;
  compositionId?: string;
  lang?: string;
}

export interface Spot {
  key: string;
  text: string;
  runs?: readonly TextRun[] | undefined;
  place: Place;
}

/** What holds one or more texts and is written as a whole. */
interface Holder {
  spots: Spot[];
  /** Puts new texts in, by key. */
  write(texts: ReadonlyMap<string, { text: string; runs: TextRun[] }>): Operation[];
}

export interface Search {
  words: string;
  matchCase?: boolean;
  wholeWords?: boolean;
}

export interface Hit extends Spot {
  /** Where the words begin and end, first to last. */
  at: [start: number, end: number][];
}

type New = { text: string; runs: TextRun[] };
const withRuns = <T extends object>(value: T, { text, runs }: New): T => {
  const { runs: _, ...rest } = value as T & { runs?: unknown };
  return { ...rest, text, ...(runs.length > 0 && { runs }) } as unknown as T;
};

/** Changes the texts that a value holds at these keys, on a copy. */
function changed<T>(
  value: T,
  texts: ReadonlyMap<string, New>,
  put: (copy: T, key: string, next: New) => void,
): T {
  const copy = structuredClone(value);
  for (const [key, next] of texts) put(copy, key, next);
  return copy;
}

function nodeHolders(node: RuneNode, place: Place): Holder[] {
  const spot = (key: string, text: string, runs?: readonly TextRun[]): Spot => ({
    key: `${node.id}/${key}`,
    text,
    runs,
    place: { ...place, nodeId: node.id },
  });
  const short = (key: string) => key.slice(node.id.length + 1);
  const props = (next: object) => [op("node.updateProps", { nodeId: node.id, props: next })];

  if (node.type === "text" || node.type === "heading" || node.type === "link") {
    const { text } = node.props;
    const runs = "runs" in node.props ? node.props.runs : undefined;
    return [
      {
        spots: [spot("text", text, runs)],
        write: (texts) =>
          [...texts.values()].flatMap((next) =>
            props({
              text: next.text,
              ...(node.type !== "link" && {
                runs: next.runs.length > 0 ? next.runs : undefined,
              }),
            }),
          ),
      },
    ];
  }
  if (node.type === "button") {
    return [
      {
        spots: [spot("label", node.props.label)],
        write: (texts) => [...texts.values()].flatMap(({ text }) => props({ label: text })),
      },
    ];
  }
  if (node.type === "frame" && node.props.table) {
    const { table } = node.props;
    return [
      {
        spots: [
          ...(table.caption ? [spot("caption", table.caption)] : []),
          ...table.rows.flatMap((row, r) =>
            row.cells.map((cell, c) => spot(`${r}.${c}`, cell.text, cell.runs)),
          ),
        ],
        write: (texts) => [
          op("table.set", {
            nodeId: node.id,
            table: changed(table, texts, (copy, key, next) => {
              if (short(key) === "caption") copy.caption = next.text;
              else {
                const [r = 0, c = 0] = short(key).split(".").map(Number);
                const cells = copy.rows[r]?.cells;
                if (cells?.[c]) cells[c] = withRuns(cells[c], next);
              }
            }),
          }),
        ],
      },
    ];
  }
  if (node.type === "frame" && node.props.form) {
    const { form } = node.props;
    return [
      {
        spots: [
          ...form.fields.map((field, i) => spot(`${i}`, field.label)),
          spot("button", form.button),
          spot("thanks", form.thanks),
        ],
        write: (texts) =>
          props({
            form: changed(form, texts, (copy, key, { text }) => {
              const at = short(key);
              if (at === "button" || at === "thanks") copy[at] = text;
              else {
                const field = copy.fields[Number(at)];
                if (field) field.label = text;
              }
            }),
          }),
      },
    ];
  }
  if (node.type === "instance") {
    const overrides = node.props.overrides ?? {};
    const spots = Object.entries(overrides).flatMap(([part, own]: [string, InstanceOverride]) => [
      ...(own.text !== undefined ? [spot(part, own.text)] : []),
      ...Object.entries(own.parts ?? {}).flatMap(([inner, { text }]) =>
        text !== undefined ? [spot(`${part}.${inner}`, text)] : [],
      ),
    ]);
    return [
      {
        spots,
        write: (texts) =>
          props({
            overrides: changed(overrides, texts, (copy, key, { text }) => {
              const [part = "", inner] = short(key).split(".");
              const own = inner ? copy[part]?.parts?.[inner] : copy[part];
              if (own) own.text = text;
            }),
          }),
      },
    ];
  }
  return [];
}

/** Words of a translation, by place in it. */
function wordsOf(entry: { words?: Words | undefined; parts?: Record<string, Words> | undefined }) {
  return [
    ...(entry.words ? [["words", entry.words] as const] : []),
    ...Object.entries(entry.parts ?? {}),
  ];
}

function holders(doc: RuneDocument): Holder[] {
  const out: Holder[] = [];
  const placeOf = new Map<string, Place>();
  const walk = (id: string, place: Place) => {
    const node = doc.nodes[id];
    if (!node || placeOf.has(id)) return;
    placeOf.set(id, { ...place, nodeId: id });
    out.push(...nodeHolders(node, place));
    for (const child of node.children) walk(child, place);
  };
  for (const pageId of doc.pageOrder) {
    const page = doc.pages[pageId];
    if (!page) continue;
    walk(page.rootId, { pageId });
    // What the page says in place of its parent page.
    for (const [nodeId, { text }] of Object.entries(page.parent?.overrides ?? {})) {
      if (text === undefined) continue;
      out.push({
        spots: [{ key: `${pageId}/${nodeId}`, text, place: { pageId } }],
        write: (texts) =>
          [...texts.values()].map((next) =>
            op("page.override", { pageId, nodeId, set: { text: next.text } }),
          ),
      });
    }
  }
  for (const component of Object.values(doc.components ?? {})) walk(component.rootId, {});

  for (const comp of Object.values(doc.compositions ?? {})) {
    for (const layer of Object.values(comp.layers)) {
      if (layer.type !== "text") continue;
      out.push({
        spots: [
          {
            key: `${comp.id}/${layer.id}`,
            text: layer.props.text,
            place: { compositionId: comp.id },
          },
        ],
        write: (texts) =>
          [...texts.values()].map((next) =>
            op("layer.set", {
              compositionId: comp.id,
              layerId: layer.id,
              path: "props.text",
              value: next.text,
            }),
          ),
      });
    }
  }

  // What pages say in place of their parent page, in other languages.
  for (const [lang, pages] of Object.entries(doc.languages?.pages ?? {})) {
    for (const [pageId, entry] of Object.entries(pages)) {
      const prefix = `${lang}/${pageId}/`;
      out.push({
        spots: Object.entries(entry.parts ?? {}).map(([key, words]) => ({
          key: prefix + key,
          text: words.text,
          runs: words.runs,
          place: { pageId, lang },
        })),
        write: (next) => [
          op("language.translate", {
            lang,
            pages: {
              [pageId]: changed(entry, next, (copy, key, value) => {
                const at = key.slice(prefix.length);
                if (copy.parts?.[at]) copy.parts[at] = withRuns(copy.parts[at], value);
              }),
            },
          }),
        ],
      });
    }
  }

  for (const [lang, texts] of Object.entries(doc.languages?.texts ?? {})) {
    for (const [nodeId, entry] of Object.entries(texts)) {
      const place = placeOf.get(nodeId);
      if (!place) continue;
      const prefix = `${lang}/${nodeId}/`;
      out.push({
        spots: wordsOf(entry).map(([key, words]) => ({
          key: prefix + key,
          text: words.text,
          runs: words.runs,
          place: { ...place, lang },
        })),
        write: (next) => [
          op("language.translate", {
            lang,
            texts: {
              [nodeId]: changed<Translation>(entry, next, (copy, key, value) => {
                const at = key.slice(prefix.length);
                if (at === "words" && copy.words) copy.words = withRuns(copy.words, value);
                else if (copy.parts?.[at]) copy.parts[at] = withRuns(copy.parts[at], value);
              }),
            },
          }),
        ],
      });
    }
  }
  return out;
}

/** What to look for. The person's words are words, never a pattern. */
function pattern({ words, matchCase, wholeWords }: Search): RegExp | null {
  if (!words) return null;
  const plain = words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  const edge = "[\\p{L}\\p{N}_]";
  const source = wholeWords ? `(?<!${edge})${plain}(?!${edge})` : plain;
  return new RegExp(source, matchCase ? "gu" : "giu");
}

export function findText(doc: RuneDocument, search: Search): Hit[] {
  const wanted = pattern(search);
  if (!wanted) return [];
  return holders(doc).flatMap(({ spots }) =>
    spots.flatMap((spot) => {
      const at = [...spot.text.matchAll(wanted)].map((m): [number, number] => [
        m.index,
        m.index + m[0].length,
      ]);
      return at.length > 0 ? [{ ...spot, at }] : [];
    }),
  );
}

/**
 * New words in the chosen places. They look like the first letter they take the place of; the
 * formatting around them stays with its words.
 */
export function replaceOps(doc: RuneDocument, hits: readonly Hit[], words: string): Operation[] {
  const next = new Map<string, New>();
  for (const hit of hits) {
    let text = hit.text;
    let runs = [...(hit.runs ?? [])];
    // From the last to the first, so that the places before keep theirs.
    for (const [from, to] of hit.at.toReversed()) {
      const look = runs.find((r) => r.start <= from && r.end > from);
      const { start: _start, end: _end, ...format } = look ?? { start: 0, end: 0 };
      ({ text, runs } = spliceText(text, runs, from, to, [
        { text: words, ...(look && { format }) },
      ]));
    }
    next.set(hit.key, { text, runs });
  }
  return holders(doc).flatMap(({ spots, write }) => {
    const own = new Map(
      spots.flatMap(({ key }) => {
        const value = next.get(key);
        return value ? [[key, value] as const] : [];
      }),
    );
    return own.size > 0 ? write(own) : [];
  });
}

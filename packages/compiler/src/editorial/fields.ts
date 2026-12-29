/** `{{name}}` in a text: page numbers, running headers, values from a table of data, footnotes. */
import {
  formatRange,
  type RuneDocument,
  SafeHrefSchema,
  type TextFormat,
  type TextRun,
} from "@rune/document";

const FIELD = /\{\{([^{}\n]{1,2000})\}\}/g;
export const hasFields = (text: string | undefined): boolean => text?.includes("{{") === true;

/** Names that are not columns. A footnote is written `{{note: words}}`. */
export const FIELD_NAMES = ["page", "pages", "heading"] as const;
const NOTE = /^note:\s*([\s\S]+)$/;

export interface Replacement {
  text: string;
  format?: TextFormat;
}
/** Answers with null for what is not a field; it then stays as typed. */
export type Lookup = (name: string) => string | Replacement | null;

/** What a text asks for, in the order it is written. */
export const fieldsIn = (text: string): string[] =>
  text.includes("{{") ? Array.from(text.matchAll(FIELD), (m) => m[1]!.trim()) : [];

/** Finds the project's picture that a cell names: by file name, with or without its ending. */
export function pictureFinder(doc: RuneDocument): (name: string) => string | undefined {
  const named = new Map<string, string>();
  const bare = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/, "");
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "image") continue;
    const name = asset.name.trim().toLowerCase();
    named.set(name, asset.id);
    named.set(bare(name), asset.id);
  }
  return (raw) => {
    const file = raw.trim().toLowerCase().split(/[\\/]/).at(-1) ?? "";
    return file ? (named.get(file) ?? named.get(bare(file))) : undefined;
  };
}

/** Where each part of the text shown came from, as offsets into the text typed. */
export interface OffsetMap {
  toRaw(at: number): number;
}
const SAME: OffsetMap = { toRaw: (at) => at };

export function fillFields(
  text: string,
  runs: readonly TextRun[] | undefined,
  lookup: Lookup,
): { text: string; runs: TextRun[] | undefined; map: OffsetMap } {
  const parts: { from: number; to: number; at: number; length: number }[] = [];
  const formats: { from: number; to: number; format: TextFormat }[] = [];
  let out = "";
  let last = 0;
  for (const match of text.matchAll(FIELD)) {
    const found = lookup(match[1]!.trim());
    if (found === null) continue;
    const value = typeof found === "string" ? found : found.text;
    out += text.slice(last, match.index);
    last = match.index + match[0].length;
    parts.push({ from: match.index, to: last, at: out.length, length: value.length });
    if (typeof found !== "string" && found.format) {
      formats.push({ from: out.length, to: out.length + value.length, format: found.format });
    }
    out += value;
  }
  if (parts.length === 0) return { text, runs: runs ? [...runs] : undefined, map: SAME };
  out += text.slice(last);

  const forward = (raw: number, end: boolean) => {
    let shift = 0;
    for (const p of parts) {
      if (raw >= p.to) shift = p.at + p.length - p.to;
      else {
        if (raw > p.from) return end ? p.at + p.length : p.at;
        break;
      }
    }
    return raw + shift;
  };
  let moved: TextRun[] | undefined = runs
    ?.map((r) => ({ ...r, start: forward(r.start, false), end: forward(r.end, true) }))
    .filter((r) => r.start < r.end);
  for (const { from, to, format } of formats) moved = formatRange(out, moved, from, to, format);
  return {
    text: out,
    runs: moved?.length ? moved : undefined,
    map: {
      toRaw(at) {
        let shift = 0;
        for (const p of parts) {
          if (at >= p.at + p.length && at > p.at) shift = p.to - (p.at + p.length);
          else if (at > p.at) return p.to;
          else break;
        }
        return at + shift;
      },
    },
  };
}

const VALUE = /^(date|number|price):\s*(.+?)(?:\s*,\s*(short))?$/;

/**
 * `{{date: 2027-03-14}}`, `{{number: 1200.5}}` and `{{price: 1200 EUR}}` as they are written in the
 * language of the design. The value may be the name of a column. A language with a currency of its
 * own uses that one. Anything that is no date or number stays as typed.
 */
export function formatValue(
  name: string,
  lang: string,
  currency: string | undefined,
  column: (name: string) => string | null,
): string | null {
  const [, kind, typed = "", short] = VALUE.exec(name) ?? [];
  if (!kind) return null;
  const [, amount = typed, code] = (kind === "price" && /^(.*\S)\s+([A-Z]{3})$/.exec(typed)) || [];
  const raw = (column(amount) ?? amount).trim();
  try {
    if (kind === "date") {
      const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(raw) ?? [];
      if (!y) return null;
      const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
      if (date.getUTCDate() !== Number(d)) return null;
      return new Intl.DateTimeFormat(lang, {
        dateStyle: short ? "short" : "long",
        timeZone: "UTC",
      }).format(date);
    }
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return null;
    const value = Number(raw);
    const money = kind === "price" && (currency ?? code);
    if (!money) return new Intl.NumberFormat(lang, { maximumFractionDigits: 6 }).format(value);
    return new Intl.NumberFormat(lang, {
      style: "currency",
      currency: money,
      // Whole amounts are written without cents, as on a price list.
      ...(Number.isInteger(value) && { minimumFractionDigits: 0 }),
    }).format(value);
  } catch {
    return null; // a currency or language the browser does not know
  }
}

export const noteOf = (name: string): string | null => NOTE.exec(name)?.[1]?.trim() || null;

/** Values of one record by column name, upper and lower case alike. */
export function recordLookup(
  data: RuneDocument["data"],
  row: number | null | undefined,
): (name: string) => string | null {
  const values = row === null || row === undefined ? undefined : data?.rows[row];
  if (!data || !values) return () => null;
  const at = new Map(data.columns.map((name, i) => [name.trim().toLowerCase(), values[i] ?? ""]));
  return (name) => at.get(name.trim().toLowerCase()) ?? null;
}

/** A link with fields. Values come from files, so the result is checked like a typed address. */
export function fillHref(href: string, lookup: Lookup): string {
  if (!hasFields(href)) return href;
  const value = (name: string) => {
    const found = lookup(name.trim());
    return found === null ? null : typeof found === "string" ? found : found.text;
  };
  const whole = /^\{\{([^{}]+)\}\}$/.exec(href);
  const next = whole
    ? (value(whole[1]!)?.trim() ?? href)
    : href.replace(FIELD, (all, name: string) => {
        const v = value(name);
        return v === null ? all : encodeURIComponent(v);
      });
  return SafeHrefSchema.safeParse(next).success ? next : "#";
}

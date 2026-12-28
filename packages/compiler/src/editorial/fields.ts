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

/** Texts to and from a translator: CSV for spreadsheets, XLIFF for translation programs. */
import {
  markText,
  parseTable,
  type RuneDocument,
  readMarks,
  type Said,
  type Saying,
  sayings,
} from "@rune/document";
import { escapeText } from "@rune/graphics";

/** Files from outside are read up to this size. */
export const MAX_FILE = 20 * 1024 * 1024;

export interface Taken {
  /** By the key of the saying. */
  texts: Map<string, Said>;
  /** Lines whose text is no longer in the design. */
  unknown: number;
  /** Lines that were translated from other words than the design has now. */
  old: number;
}

const HEAD = ["id", "source", "translation"];
/** A cell that a spreadsheet would run as a formula is written as text. */
const cell = (text: string): string => {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};
const uncell = (text: string): string => (/^'[=+\-@]/.test(text) ? text.slice(1) : text);

/** What the design says, its formatting as numbered marks. */
export const marked = (s: Saying) => markText(s.text, s.runs);
/** The formatting of a translation, numbered like that of the design as far as it is the same. */
export function markSaid({ runs, said }: Saying): string {
  if (!said) return "";
  const look = ({ start: _, end: __, ...format }: Saying["runs"][number]) => JSON.stringify(format);
  const free = runs.map((r) => look(r) as string | null);
  let out = "";
  let at = 0;
  for (const run of said.runs) {
    const i = free.indexOf(look(run));
    if (i < 0) continue;
    free[i] = null;
    out += `${said.text.slice(at, run.start)}<${i + 1}>${said.text.slice(run.start, run.end)}</${i + 1}>`;
    at = run.end;
  }
  return out + said.text.slice(at);
}

export function toCsv(doc: RuneDocument, lang: string): string {
  const rows = sayings(doc, lang).map((s) => [s.key, marked(s), markSaid(s)]);
  // The mark at the start tells spreadsheets that the letters are Unicode.
  return `\ufeff${[HEAD, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Puts what came back beside what the design says now. */
function match(
  doc: RuneDocument,
  lang: string,
  lines: Iterable<{ id: string; source?: string | undefined; target: string }>,
): Taken {
  const now = new Map(sayings(doc, lang).map((s) => [s.key, s]));
  const out: Taken = { texts: new Map(), unknown: 0, old: 0 };
  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  for (const { id, source, target } of lines) {
    if (!target.trim()) continue;
    const saying = now.get(id);
    if (!saying) {
      out.unknown++;
      continue;
    }
    if (source !== undefined && plain(source) !== plain(marked(saying))) {
      out.old++;
      continue;
    }
    out.texts.set(id, readMarks(target, saying.runs));
  }
  return out;
}

export function fromCsv(doc: RuneDocument, lang: string, text: string): Taken | string {
  const { rows } = parseTable(text, {
    limits: { chars: MAX_FILE, rows: 100_000, columns: 20, cell: 200_000 },
  });
  const head = rows[0]?.map((name) => name.trim().toLowerCase()) ?? [];
  const [id, source, target] = HEAD.map((name) => head.indexOf(name));
  if (id === undefined || id < 0 || target === undefined || target < 0) {
    return "The file needs the columns “id” and “translation”.";
  }
  return match(
    doc,
    lang,
    rows.slice(1).map((row) => ({
      id: row[id] ?? "",
      source: source === undefined || source < 0 ? undefined : uncell(row[source] ?? ""),
      target: uncell(row[target] ?? ""),
    })),
  );
}

const attribute = (text: string) => escapeText(text).replaceAll('"', "&quot;");
/** Our marks as the inline elements of XLIFF, which translation programs protect. */
const inline = (text: string): string =>
  escapeText(text).replace(/&lt;(\/?)(\d{1,4})&gt;/g, (_, end: string, n: string) =>
    end ? "</g>" : `<g id="${n}">`,
  );
/** Characters that XML cannot hold. */
const clean = (text: string) =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: exactly these are not allowed
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

/** XLIFF 1.2, which every translation program reads. */
export function toXliff(doc: RuneDocument, lang: string): string {
  const units = sayings(doc, lang).map((s) => {
    const target = markSaid(s);
    const state = s.state === "old" ? ' state="needs-review-translation"' : "";
    return [
      `      <trans-unit id="${attribute(s.key)}" xml:space="preserve">`,
      `        <source>${inline(clean(marked(s)))}</source>`,
      ...(target ? [`        <target${state}>${inline(clean(target))}</target>`] : []),
      "      </trans-unit>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">',
    `  <file original="${attribute(clean(doc.meta.name))}" source-language="${doc.meta.lang}" target-language="${lang}" datatype="plaintext">`,
    "    <body>",
    ...units,
    "    </body>",
    "  </file>",
    "</xliff>",
    "",
  ].join("\n");
}

/** Words with our marks again, from the inline elements of XLIFF 1.2 and 2. */
function wordsOf(element: Element | undefined): string {
  let out = "";
  for (const child of element?.childNodes ?? []) {
    if (child.nodeType === 3 || child.nodeType === 4) out += child.nodeValue ?? "";
    else if (child.nodeType === 1) {
      const inner = wordsOf(child as Element);
      const id = (child as Element).getAttribute("id") ?? "";
      const holds = ["g", "pc"].includes((child as Element).localName) && /^\d{1,4}$/.test(id);
      out += holds ? `<${id}>${inner}</${id}>` : inner;
    }
  }
  return out;
}

export function fromXliff(doc: RuneDocument, lang: string, text: string): Taken | string {
  // Rune writes no document type, and one could blow up a small file.
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text)) return "This XLIFF file cannot be read.";
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const root = xml.documentElement;
  if (xml.querySelector("parsererror") || root.localName !== "xliff") {
    return "This is not an XLIFF file.";
  }
  const named = (from: Element | Document, name: string) => [
    ...from.getElementsByTagNameNS("*", name),
  ];
  const target =
    root.getAttribute("trgLang") ?? named(xml, "file")[0]?.getAttribute("target-language");
  if (target && target.toLowerCase() !== lang.toLowerCase()) {
    return `This file is for “${target}”, not for “${lang}”.`;
  }
  const units = [...named(xml, "trans-unit"), ...named(xml, "unit")];
  return match(
    doc,
    lang,
    units.map((unit) => {
      // Programs may cut a unit of version 2 into segments.
      const join = (name: string) =>
        named(unit, name)
          .filter((e) => e.parentElement === unit || e.parentElement?.localName === "segment")
          .map(wordsOf)
          .join("");
      return { id: unit.getAttribute("id") ?? "", source: join("source"), target: join("target") };
    }),
  );
}

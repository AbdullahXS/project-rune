/**
 * Reads the tables of an Excel file. The file comes from a stranger, so nothing in it is trusted:
 * sizes are counted while unpacking and not believed, XML has no entities but the five plain ones,
 * nothing outside the file is ever asked for, and formulas are never worked out, only the results
 * that were saved with them.
 */
import { Inflate } from "fflate";
import { formatCell } from "./xlsx-format.ts";

export interface XlsxLimits {
  /** Bytes of the file itself. */
  file: number;
  /** Bytes of everything that is unpacked. */
  unpacked: number;
  sheets: number;
  rows: number;
  columns: number;
  /** Characters kept of one cell. */
  cell: number;
  /** Texts shared between cells. */
  texts: number;
}

export const XLSX_LIMITS: XlsxLimits = {
  file: 30 * 1024 * 1024,
  unpacked: 200 * 1024 * 1024,
  sheets: 200,
  rows: 5000,
  columns: 100,
  cell: 2000,
  texts: 1_000_000,
};

export interface XlsxSheet {
  name: string;
  hidden: boolean;
}

export interface XlsxTable {
  /** Cells as they are seen in Excel; every row has the same number of them. */
  rows: string[][];
  /** Something did not fit the limits and was left out. */
  cut: boolean;
}

export class XlsxError extends Error {}
const bad = (why: string) => new XlsxError(`This Excel file cannot be read: ${why}.`);

export const isXlsx = (bytes: Uint8Array) =>
  bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
/** Excel before 2007, and Excel files with a password, are another kind of file. */
export const isOldExcel = (bytes: Uint8Array) =>
  bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

interface Entry {
  at: number;
  packed: number;
  method: number;
}

/** The files in a ZIP by name, from its table of contents at the end. */
function entries(bytes: Uint8Array): Map<string, Entry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const last = Math.max(0, bytes.length - 22 - 65_535);
  while (end >= last && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < last || end < 0) throw bad("it is damaged or cut off");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map<string, Entry>();
  if (count > 5000) throw bad("it holds too many parts");
  const text = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) {
      throw bad("its table of contents is broken");
    }
    if (view.getUint16(at + 8, true) & 1) throw bad("it is protected by a password");
    const name = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    if (local + 30 > bytes.length) throw bad("a part lies outside the file");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = view.getUint32(at + 20, true);
    if (start + packed > bytes.length) throw bad("a part lies outside the file");
    out.set(text.decode(bytes.subarray(at + 46, at + 46 + name)).replace(/^\//, ""), {
      at: start,
      packed,
      method: view.getUint16(at + 10, true),
    });
    at += 46 + name + extra;
  }
  return out;
}

const STEP = 16 * 1024;

class Package {
  private readonly parts: Map<string, Entry>;
  private left: number;
  private readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array, limit: number) {
    this.bytes = bytes;
    this.parts = entries(bytes);
    this.left = limit;
  }

  read(name: string): string | null {
    const entry = this.parts.get(name);
    if (!entry) return null;
    const packed = this.bytes.subarray(entry.at, entry.at + entry.packed);
    const text = new TextDecoder();
    let out = "";
    const take = (chunk: Uint8Array, last: boolean) => {
      this.left -= chunk.length;
      if (this.left < 0) throw bad("it unpacks to far more than it should");
      out += text.decode(chunk, { stream: !last });
    };
    if (entry.method === 0) take(packed, true);
    else if (entry.method === 8) {
      const inflate = new Inflate(take);
      // In small steps, so that a file made to swell is stopped before it has.
      for (let at = 0; at < packed.length; at += STEP) {
        inflate.push(packed.subarray(at, at + STEP), at + STEP >= packed.length);
      }
    } else throw bad("it is packed in a way Excel does not use");
    return out;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescaped = (text: string) =>
  text.includes("&")
    ? text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, dec, name) => {
        if (name) return ENTITIES[name] ?? all;
        const code = Number.parseInt(hex ?? dec, hex ? 16 : 10);
        return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
          ? String.fromCodePoint(code)
          : "";
      })
    : text;

interface Tag {
  name: string;
  attrs: string;
  open: boolean;
  close: boolean;
}

/** Walks through XML from tag to tag. Names lose their prefix. Any DTD is refused. */
function walk(xml: string, tag: (tag: Tag) => boolean | undefined, text: (value: string) => void) {
  let at = 0;
  while (at < xml.length) {
    const next = xml.indexOf("<", at);
    if (next < 0) break;
    if (next > at) text(unescaped(xml.slice(at, next)));
    if (xml.startsWith("<!--", next)) {
      const end = xml.indexOf("-->", next);
      if (end < 0) return;
      at = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", next)) {
      const end = xml.indexOf("]]>", next);
      if (end < 0) return;
      text(xml.slice(next + 9, end));
      at = end + 3;
      continue;
    }
    if (xml.startsWith("<!", next)) throw bad("it brings definitions of its own");
    // A ">" may stand inside a quoted value.
    let end = next + 1;
    let quote = "";
    for (; end < xml.length; end++) {
      const c = xml[end]!;
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    if (end >= xml.length) return;
    at = end + 1;
    if (xml[next + 1] === "?") continue;
    const closing = xml[next + 1] === "/";
    const alone = xml[end - 1] === "/";
    const inner = xml.slice(next + (closing ? 2 : 1), alone ? end - 1 : end);
    const space = inner.search(/\s/);
    const full = space < 0 ? inner : inner.slice(0, space);
    const name = full.slice(full.indexOf(":") + 1);
    const stop = tag({
      name,
      attrs: space < 0 ? "" : inner.slice(space),
      open: !closing,
      close: closing || alone,
    });
    if (stop) return;
  }
}

function attribute(attrs: string, name: string): string | undefined {
  const found = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    attrs,
  );
  const value = found?.[1] ?? found?.[2];
  return value === undefined ? undefined : unescaped(value);
}

/** "BC12" as a column from 0, or -1. */
function columnOf(place: string | undefined): number {
  const letters = /^([A-Z]{1,3})\d+$/i.exec(place ?? "")?.[1];
  if (!letters) return -1;
  let out = 0;
  for (const c of letters.toUpperCase()) out = out * 26 + c.charCodeAt(0) - 64;
  return out - 1;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters do not belong in a cell
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/g;
/** Excel writes characters XML cannot hold as _x000D_. */
const plain = (text: string) =>
  text
    .replace(/_x([0-9A-F]{4})_/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "");

export class XlsxFile {
  readonly sheets: readonly XlsxSheet[];
  private readonly zip: Package;
  private readonly limits: XlsxLimits;
  private readonly paths: string[] = [];
  private readonly from1904: boolean;
  private shared: string[] | null = null;
  private formats: string[] | null = null;

  constructor(bytes: Uint8Array, limits: Partial<XlsxLimits> = {}) {
    this.limits = { ...XLSX_LIMITS, ...limits };
    if (bytes.length > this.limits.file) throw bad("it is too large");
    if (isOldExcel(bytes)) {
      throw new XlsxError(
        "This is an Excel file with a password, or from before 2007. Save it again as .xlsx without one.",
      );
    }
    if (!isXlsx(bytes)) throw new XlsxError("This is not an Excel file.");
    this.zip = new Package(bytes, this.limits.unpacked);
    const book = this.zip.read("xl/workbook.xml");
    if (!book) throw new XlsxError("This is not an Excel file.");
    const links = new Map<string, string>();
    walk(
      this.zip.read("xl/_rels/workbook.xml.rels") ?? "",
      ({ name, attrs, open }) => {
        if (!open || name !== "Relationship") return undefined;
        const id = attribute(attrs, "Id");
        const target = attribute(attrs, "Target");
        // A sheet may only be a part of this file.
        if (id && target && attribute(attrs, "TargetMode") !== "External") {
          links.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
        }
        return undefined;
      },
      () => undefined,
    );
    const sheets: XlsxSheet[] = [];
    let from1904 = false;
    walk(
      book,
      ({ name, attrs, open }) => {
        if (!open) return undefined;
        if (name === "workbookPr") {
          from1904 = /^(1|true)$/.test(attribute(attrs, "date1904") ?? "");
        }
        if (name !== "sheet" || sheets.length >= this.limits.sheets) return undefined;
        const path = links.get(/(?:^|\s)\w+:id\s*=\s*["']([^"']+)/.exec(attrs)?.[1] ?? "");
        // Sheets that are only a chart have no cells.
        if (!path || !/worksheets\//.test(path)) return undefined;
        const state = attribute(attrs, "state");
        sheets.push({
          name: plain(attribute(attrs, "name") ?? "").slice(0, 100) || `Sheet ${sheets.length + 1}`,
          hidden: state === "hidden" || state === "veryHidden",
        });
        this.paths.push(path);
        return undefined;
      },
      () => undefined,
    );
    if (!sheets.length) throw bad("it has no table in it");
    this.sheets = sheets;
    this.from1904 = from1904;
  }

  private texts(): string[] {
    if (this.shared) return this.shared;
    const out: string[] = [];
    let value = "";
    let inText = false;
    let phonetic = 0;
    walk(
      this.zip.read("xl/sharedStrings.xml") ?? "",
      ({ name, open, close }) => {
        if (name === "si") {
          if (open) value = "";
          if (close) out.push(plain(value).slice(0, this.limits.cell + 1));
          return out.length > this.limits.texts;
        }
        // How a Japanese name is spoken is not part of it.
        if (name === "rPh") phonetic += (open ? 1 : 0) - (close ? 1 : 0);
        if (name === "t") inText = open && !close;
        return undefined;
      },
      (text) => {
        if (inText && !phonetic && value.length <= this.limits.cell) value += text;
      },
    );
    this.shared = out;
    return out;
  }

  /** The number format of each cell style. */
  private styles(): string[] {
    if (this.formats) return this.formats;
    const own = new Map<number, string>();
    const out: string[] = [];
    let cells = false;
    walk(
      this.zip.read("xl/styles.xml") ?? "",
      ({ name, attrs, open, close }) => {
        if (name === "cellXfs") cells = open && !close;
        if (!open) return undefined;
        if (name === "numFmt" && own.size < 5000) {
          own.set(
            Number(attribute(attrs, "numFmtId")),
            (attribute(attrs, "formatCode") ?? "").slice(0, 300),
          );
        } else if (name === "xf" && cells && out.length < 70_000) {
          const id = Number(attribute(attrs, "numFmtId") ?? 0);
          out.push(own.get(id) ?? `#${id}`);
        }
        return undefined;
      },
      () => undefined,
    );
    this.formats = out;
    return out;
  }

  table(sheet: number): XlsxTable {
    const path = this.paths[sheet];
    const xml = path && this.zip.read(path);
    if (!xml) throw bad("this table is missing from it");
    const { rows: maxRows, columns: maxColumns, cell: maxCell } = this.limits;
    const rows: string[][] = [];
    let cut = false;
    let row: string[] | null = null;
    let line = -1;
    let column = -1;
    let kind = "n";
    let style = 0;
    let value = "";
    let reading = false;
    let beyond = false;
    const endCell = () => {
      if (!row || column < 0) return;
      let out = value;
      if (kind === "s") out = this.texts()[Number(value)] ?? "";
      else if (kind === "b") out = value === "1" ? "TRUE" : value === "0" ? "FALSE" : value;
      else if (kind === "n" && value !== "") {
        out = formatCell(Number(value), this.styles()[style] ?? "", this.from1904);
      } else out = plain(value);
      if (out.length > maxCell) {
        out = out.slice(0, maxCell);
        cut = true;
      }
      if (out === "") return;
      if (column >= maxColumns) {
        cut = true;
        return;
      }
      while (row.length <= column) row.push("");
      row[column] = out;
    };
    walk(
      xml,
      ({ name, attrs, open, close }) => {
        if (name === "row") {
          if (open) {
            const place = Number(attribute(attrs, "r"));
            const next = Number.isInteger(place) && place > line + 1 ? place - 1 : line + 1;
            if (next >= maxRows) {
              row = null;
              beyond = true;
              return undefined;
            }
            while (rows.length < next) rows.push([]);
            line = next;
            row = [];
            rows.push(row);
            column = -1;
          }
        } else if (name === "c" && row) {
          if (open) {
            const place = columnOf(attribute(attrs, "r"));
            column = place >= 0 ? place : column + 1;
            kind = attribute(attrs, "t") ?? "n";
            style = Number(attribute(attrs, "s") ?? 0);
            value = "";
          }
          if (close) endCell();
        } else if (beyond && (name === "v" || name === "is")) {
          // Rows that were only formatted do not count as left out.
          cut = true;
          return true;
        } else if (name === "v" || (name === "t" && kind === "inlineStr")) {
          reading = open && !close;
        } else if (name === "sheetData" && close) return true;
        return undefined;
      },
      (text) => {
        if (reading && value.length <= maxCell * 8) value += text;
      },
    );
    while (rows.length && rows.at(-1)!.every((v) => v === "")) rows.pop();
    const width = Math.max(0, ...rows.map((r) => r.length));
    for (const r of rows) while (r.length < width) r.push("");
    return { rows, cut };
  }
}

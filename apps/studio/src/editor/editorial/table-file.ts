/** Tables from files: CSV in any of its dialects, and the sheets of an Excel file. */
import { parseTable, type TableText } from "@rune/document";
import { isOldExcel, isXlsx, XLSX_LIMITS, XlsxError, XlsxFile, type XlsxSheet } from "@rune/print";
import { getPlatform } from "../../platform/index.ts";

export const TABLE_ACCEPT = [
  ".csv",
  ".tsv",
  ".txt",
  ".xlsx",
  ".xlsm",
  "text/csv",
  "text/tab-separated-values",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];
const MAX_TEXT = 10 * 1024 * 1024;
/** An honest file of the largest size takes a few seconds. */
const PATIENCE = 30_000;

export interface SheetJob {
  bytes: Uint8Array;
  /** Without it the first sheet that is not hidden. */
  sheet?: number | undefined;
}
export interface SheetRead {
  sheets: readonly XlsxSheet[];
  sheet: number;
  table: TableText;
}

export function readSheet({ bytes, sheet }: SheetJob): SheetRead {
  const file = new XlsxFile(bytes);
  const at =
    sheet ??
    Math.max(
      0,
      file.sheets.findIndex((s) => !s.hidden),
    );
  return { sheets: file.sheets, sheet: at, table: { ...file.table(at), delimiter: "," } };
}

function inWorker(job: SheetJob): Promise<SheetRead> {
  if (typeof Worker === "undefined") return Promise.resolve().then(() => readSheet(job));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./table-file.worker.ts", import.meta.url), {
      type: "module",
    });
    const end = (then: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      then();
    };
    const timer = setTimeout(
      () => end(() => reject(new XlsxError("This Excel file takes too long to read."))),
      PATIENCE,
    );
    worker.onmessage = ({ data }: MessageEvent<{ result?: SheetRead; error?: string }>) =>
      end(() =>
        data.result ? resolve(data.result) : reject(new XlsxError(data.error ?? "Not readable.")),
      );
    worker.onerror = () => end(() => reject(new XlsxError("This Excel file cannot be read.")));
    worker.postMessage(job);
  });
}

/** Text in the character sets that spreadsheets save CSV in. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.subarray(0, 4096).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export interface OpenedTable {
  name: string;
  table: TableText;
  /** Only for Excel files with more than one sheet. */
  sheets?: { names: readonly XlsxSheet[]; at: number; read(at: number): Promise<TableText> };
}

/** The table in a file, or in words why there is none. */
export async function readTableFile(file: File): Promise<OpenedTable | string> {
  if (file.size > XLSX_LIMITS.file) return "This file is larger than 30 MB.";
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isXlsx(bytes) || isOldExcel(bytes)) {
    try {
      const { sheets, sheet, table } = await inWorker({ bytes });
      if (sheets.length < 2) {
        return table.rows.length ? { name: file.name, table } : "This file is empty.";
      }
      return {
        name: file.name,
        table,
        sheets: {
          names: sheets,
          at: sheet,
          read: async (at) => (await inWorker({ bytes, sheet: at })).table,
        },
      };
    } catch (error) {
      return error instanceof Error ? error.message : "This Excel file cannot be read.";
    }
  }
  if (file.size > MAX_TEXT) return "This file is larger than 10 MB.";
  const text = decodeText(bytes);
  if (text === null) return "This is neither a CSV nor an Excel file.";
  const table = parseTable(text);
  return table.rows.length ? { name: file.name, table } : "This file is empty.";
}

/** Asks for a file. Null when none was chosen. */
export async function openTableFile(): Promise<OpenedTable | string | null> {
  const file = await getPlatform().files.open(TABLE_ACCEPT);
  return file ? readTableFile(file) : null;
}

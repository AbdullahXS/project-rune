/**
 * A PDF as pages: sharp pictures with the words over them, or objects to go on working with.
 *
 * The reading of the format is done by pdf.js. It gets the file as bytes and three folders of data
 * that belong to the app, through `data`; it is never given an address of its own to load from.
 * Scripts, form actions, links to files and embedded files are neither run nor opened.
 */
import { createId, type IdFactory } from "@rune/document";
import type { Matrix } from "@rune/graphics";
import { assemble, type Letters } from "../lines.ts";
import { readFontName } from "../names.ts";
import {
  around,
  CannotOpen,
  type ImportedFile,
  type ImportedPage,
  type Part,
  type Pictures,
  plural,
  Report,
  room,
  shifted,
} from "../parts.ts";
import { scaled } from "../svg.ts";
import type { Measure } from "../widths.ts";
import { MaskFilters } from "./masks.ts";
import { type Island, type Ops, readObjects, type Steps } from "./objects.ts";

export type PdfLibrary = typeof import("pdfjs-dist");
/** Files of the app that a PDF may need: character maps, the standard fonts, a picture decoder. */
export type PdfData = (kind: "cmaps" | "fonts", name: string) => Promise<Uint8Array>;
/** Draws one page. It lives outside, because only a browser has a canvas. */
export interface Paper {
  /** A canvas for pdf.js, and its pixels as a picture file. */
  create(width: number, height: number): { canvas: unknown; context: unknown };
  bytes(canvas: unknown): Promise<Uint8Array>;
}
export interface PdfOptions {
  lib: PdfLibrary;
  data?: PdfData;
  /** Folder of the app with the decoder for JPEG 2000 that needs no WebAssembly. */
  decoders?: string | undefined;
  paper?: Paper | undefined;
  password?: string | undefined;
  name?: string;
  ids?: IdFactory;
  measure?: Measure | undefined;
}
export interface PdfPage {
  number: number;
  label: string;
  /** Page pixels, 96 to the inch. */
  width: number;
  height: number;
}
export type PdfAs = "pictures" | "objects";

/** The file asks for its password. */
export class NeedsPassword extends CannotOpen {
  override name = "NeedsPassword";
  readonly wrong: boolean;
  constructor(wrong: boolean) {
    super(wrong ? "That is not the password of this PDF." : "This PDF is locked with a password.");
    this.wrong = wrong;
  }
}

export const PDF_LIMITS = {
  bytes: 300 * 1024 * 1024,
  listed: 2000,
  /** Pages opened in one go. */
  pages: 100,
  side: 10_000,
  /** Pixels of one page picture. */
  pixels: 24_000_000,
  letters: 200_000,
  /** Milliseconds for the parts of one page that have to be drawn. */
  fading: 20_000,
};
/** 72 points of the paper are 96 pixels of the page. */
const PER_POINT = 96 / 72;

export interface PdfFile {
  pages: PdfPage[];
  /** All pages of the file, of which `pages` lists the first. */
  count: number;
  read(options: {
    pages: readonly number[];
    as: PdfAs;
    onPage?: (done: number) => void;
  }): Promise<ImportedFile>;
  /** A small picture of a page, for choosing. */
  preview(page: number, side: number): Promise<Uint8Array | null>;
  close(): Promise<void>;
}

export const isPdf = (b: Uint8Array): boolean => {
  // Some programs write a few bytes in front.
  const head = String.fromCharCode(...b.subarray(0, 1024));
  return head.includes("%PDF-");
};

export async function openPdf(file: Uint8Array, options: PdfOptions): Promise<PdfFile> {
  const { lib, ids = createId, data, paper, measure } = options;
  if (file.byteLength > PDF_LIMITS.bytes) throw new CannotOpen("PDF files can be up to 300 MB.");
  if (!isPdf(file)) throw new CannotOpen("This file is not a PDF.");
  const name = (options.name || "PDF").slice(0, 100);
  const refuse = (what: string) => () => Promise.reject(new Error(`${what} is not loaded`));
  class Maps {
    async fetch({ name: map }: { name: string }) {
      if (!/^[\w-]+$/.test(map)) throw new Error("No such character map");
      const cMapData = await (data ?? refuse("The character map"))("cmaps", `${map}.bcmap`);
      return { cMapData, isCompressed: true };
    }
  }
  class Fonts {
    fetch({ filename }: { filename: string }) {
      if (!/^[\w-]+\.(?:pfb|ttf)$/.test(filename)) return Promise.reject(new Error("No such font"));
      return (data ?? refuse("The font"))("fonts", filename);
    }
  }
  class NoWasm {
    fetch = refuse("WebAssembly");
  }
  const masks = new MaskFilters();
  class Canvases {
    create(width: number, height: number) {
      if (!paper) throw new Error("There is no canvas here");
      if (!(width > 0 && height > 0)) throw new Error("Invalid canvas size");
      const made = paper.create(Math.ceil(width), Math.ceil(height));
      masks.teach(made.context as CanvasRenderingContext2D, paper);
      return made;
    }
    reset(it: { canvas: { width: number; height: number } }, width: number, height: number) {
      it.canvas.width = Math.ceil(width);
      it.canvas.height = Math.ceil(height);
    }
    destroy(it: { canvas: { width: number; height: number } | null; context: unknown }) {
      if (it.canvas) {
        it.canvas.width = 0;
        it.canvas.height = 0;
      }
      it.canvas = null;
      it.context = null;
    }
  }
  // The filters of pdf.js are elements of a page, which a worker has not.
  class Filters {
    addFilter = () => "none";
    addHCMFilter = () => "none";
    addAlphaFilter = (table?: ArrayLike<number>) => masks.name("alpha", table);
    addLuminosityFilter = (table?: ArrayLike<number>) => masks.name("light", table);
    addHighlightHCMFilter = () => "none";
    destroy() {}
  }

  const task = lib.getDocument({
    // pdf.js takes the bytes over; the caller keeps their own.
    data: file.slice(),
    password: options.password,
    isEvalSupported: false,
    useWasm: false,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    fontExtraProperties: true,
    enableXfa: false,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    stopAtErrors: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    maxImageSize: 100_000_000,
    verbosity: 0,
    CMapReaderFactory: Maps,
    StandardFontDataFactory: Fonts,
    WasmFactory: NoWasm,
    CanvasFactory: Canvases,
    FilterFactory: Filters,
    // Only so that the parts of pdf.js know that there is something to ask for.
    cMapUrl: "app/",
    cMapPacked: true,
    standardFontDataUrl: "app/",
    wasmUrl: options.decoders ?? "app/",
  } as unknown as Parameters<PdfLibrary["getDocument"]>[0]);
  const locked = new Promise<never>((_, reject) => {
    task.onPassword = (_answer: unknown, reason: number) =>
      reject(new NeedsPassword(reason === lib.PasswordResponses.INCORRECT_PASSWORD));
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await Promise.race([task.promise, locked]);
  } catch (error) {
    task.promise.catch(() => {});
    await task.destroy().catch(() => {});
    if (error instanceof CannotOpen) throw error;
    const kind = (error as Error)?.name;
    if (kind === "PasswordException") throw new NeedsPassword(Boolean(options.password));
    throw new CannotOpen("This PDF is damaged and cannot be read.");
  }
  locked.catch(() => {});

  const layers = await doc.getOptionalContentConfig().catch(() => null);
  const labels = await doc.getPageLabels().catch(() => null);
  const pages: PdfPage[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, PDF_LIMITS.listed); n++) {
    try {
      const { width, height } = (await doc.getPage(n)).getViewport({ scale: PER_POINT });
      if (!(width > 0 && height > 0 && Number.isFinite(width * height))) continue;
      pages.push({ number: n, label: labels?.[n - 1] || String(n), width, height });
    } catch {
      // One broken page is no reason to give up the others.
    }
  }
  if (pages.length === 0) {
    await task.destroy().catch(() => {});
    throw new CannotOpen("This PDF has no pages that can be read.");
  }

  type Page = Awaited<ReturnType<typeof doc.getPage>>;
  const draw = async (page: Page, scale: number): Promise<Uint8Array> => {
    if (!paper) throw new CannotOpen("Pages cannot be drawn here.");
    const viewport = page.getViewport({ scale });
    const made = paper.create(
      Math.max(1, Math.round(viewport.width)),
      Math.max(1, Math.round(viewport.height)),
    );
    masks.teach(made.context as CanvasRenderingContext2D, paper);
    await page.render({
      canvas: null,
      canvasContext: made.context as CanvasRenderingContext2D,
      viewport,
      background: "#ffffff",
      ...(layers && { optionalContentConfigPromise: Promise.resolve(layers) }),
    }).promise;
    return paper.bytes(made.canvas);
  };

  /** Draws the parts a mask fades out, each alone and on nothing. */
  const drawIslands = async (
    page: Page,
    list: Steps,
    islands: readonly Island[],
    pictures: Pictures,
    report: Report,
  ): Promise<void> => {
    if (!paper) return;
    const ops = lib.OPS as unknown as Ops;
    const paints = new Set(PAINTS.map((name) => ops[name]));
    const always: number[] = [];
    Array.from(list.fnArray).forEach((code, i) => {
      const cuts =
        code === ops.constructPath && (list.argsArray[i] as unknown[])[0] === ops.endPath;
      if (cuts || !paints.has(code)) always.push(i);
    });
    // Its numbers are those of `list`, so it is this list that has to be drawn.
    useSteps(page, list);
    const room = islands.reduce((sum, { part: { box } }) => sum + box.width * box.height, 0);
    const scale = PER_POINT * Math.min(2, Math.sqrt(PDF_LIMITS.pixels / room));
    const until = Date.now() + PDF_LIMITS.fading;
    for (const { part, steps } of islands) {
      if (Date.now() > until) {
        report.dropped("Some parts that fade out were left out");
        break;
      }
      const k = scale / PER_POINT;
      const x = Math.floor(part.box.x * k);
      const y = Math.floor(part.box.y * k);
      const width = Math.max(1, Math.ceil((part.box.x + part.box.width) * k) - x);
      const height = Math.max(1, Math.ceil((part.box.y + part.box.height) * k) - y);
      const wanted = new Set(always);
      for (const [from, to] of steps) for (let i = from; i <= to; i++) wanted.add(i);
      const made = paper.create(width, height);
      masks.teach(made.context as CanvasRenderingContext2D, paper);
      await page.render({
        canvas: null,
        canvasContext: made.context as CanvasRenderingContext2D,
        viewport: page.getViewport({ scale, offsetX: -x, offsetY: -y }),
        background: "rgba(0,0,0,0)",
        ...(layers && { optionalContentConfigPromise: Promise.resolve(layers) }),
        filteredOperationIndexes: wanted,
      } as Parameters<Page["render"]>[0]).promise;
      part.box = { x: x / k, y: y / k, width: width / k, height: height / k };
      pictures.set(part.picture, { kind: "file", bytes: await paper.bytes(made.canvas) });
    }
  };

  /** The words of a page and where they stand. */
  const words = async (page: Page, matrix: Matrix, report: Report): Promise<Part[]> => {
    const content = await page.getTextContent({ includeMarkedContent: false });
    const names = new Map<string, ReturnType<typeof readFontName>>();
    const letters: Letters[] = [];
    let count = 0;
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      count += item.str.length;
      if (count > PDF_LIMITS.letters) {
        report.dropped("Words behind the first 200,000 letters of a page cannot be searched");
        break;
      }
      const t = item.transform as number[];
      const a = (t[0] as number) * matrix[0] + (t[1] as number) * matrix[2];
      const b = (t[0] as number) * matrix[1] + (t[1] as number) * matrix[3];
      const c = (t[2] as number) * matrix[0] + (t[3] as number) * matrix[2];
      const d = (t[2] as number) * matrix[1] + (t[3] as number) * matrix[3];
      const size = Math.hypot(c, d);
      if (!(size > 0.05)) continue;
      const style = content.styles[item.fontName];
      const known = names.get(item.fontName) ?? readFontName(fontName(page, item.fontName));
      names.set(item.fontName, known);
      const angle = (Math.atan2(b, a) * 180) / Math.PI;
      letters.push({
        text: item.str,
        x: (t[4] as number) * matrix[0] + (t[5] as number) * matrix[2] + matrix[4],
        y: (t[4] as number) * matrix[1] + (t[5] as number) * matrix[3] + matrix[5],
        angle: Math.abs(angle) < 0.05 ? 0 : Math.round(angle * 100) / 100,
        width: item.width * PER_POINT,
        size,
        ...known,
        hint: { serif: style?.fontFamily === "serif", mono: style?.fontFamily === "monospace" },
        color: "transparent",
        opacity: 1,
        spacing: 0,
      });
    }
    return assemble(letters, measure);
  };

  const find = (page: Page) => (id: string) => {
    const from = id.startsWith("g_") ? page.commonObjs : page.objs;
    for (const store of [from, page.commonObjs, page.objs]) {
      try {
        if (store.has(id)) return store.get(id);
      } catch {
        // Not there.
      }
    }
    return null;
  };

  let closed = false;
  return {
    pages,
    count: doc.numPages,
    async preview(number, side) {
      const at = pages.find((p) => p.number === number);
      if (!at || !paper || closed) return null;
      const page = await doc.getPage(number);
      const scale = (PER_POINT * side) / Math.max(at.width, at.height);
      try {
        return await draw(page, scale);
      } finally {
        page.cleanup();
      }
    },
    async read({ pages: wanted, as, onPage }) {
      const report = new Report();
      const pictures: Pictures = new Map();
      const made: ImportedPage[] = [];
      const chosen = pages.filter((p) => wanted.includes(p.number)).slice(0, PDF_LIMITS.pages);
      if (chosen.length === 0) throw new CannotOpen("No page was chosen.");
      for (const at of chosen) {
        const page = await doc.getPage(at.number);
        const k = Math.min(1, PDF_LIMITS.side / Math.max(at.width, at.height));
        if (k < 1)
          report.changed(
            "The page was made smaller to fit the largest size here",
            `Page ${at.label}`,
          );
        const matrix = page.getViewport({ scale: PER_POINT }).transform as unknown as Matrix;
        const title =
          chosen.length === 1 && doc.numPages === 1 ? name : `${name}, page ${at.label}`;
        let parts: Part[];
        try {
          if (as === "objects") {
            const steps = await page.getOperatorList({ intent: "display" });
            const get = find(page);
            await settled(page, steps, lib.OPS as unknown as Ops);
            const islands: Island[] | undefined = paper && [];
            parts = readObjects(
              {
                steps,
                ops: lib.OPS as unknown as Ops,
                matrix,
                width: at.width,
                height: at.height,
                find: get,
                shows: layers ? (layer) => layers.isVisible(layer) : undefined,
              },
              { ids, report, pictures, measure, islands },
            );
            if (islands?.length) await drawIslands(page, steps, islands, pictures, report);
          } else {
            const scale =
              PER_POINT *
              k *
              Math.min(2, Math.sqrt(PDF_LIMITS.pixels / (at.width * at.height * k * k)));
            const key = `p${pictures.size + 1}`;
            pictures.set(key, { kind: "file", bytes: await draw(page, scale) });
            const text = await words(page, matrix, report);
            parts = [
              {
                kind: "picture",
                name: `Page ${at.label}`,
                box: { x: 0, y: 0, width: at.width, height: at.height },
                picture: key,
                locked: true,
              },
              ...(text.length > 0
                ? [
                    {
                      kind: "group" as const,
                      name: "Words of the page",
                      box: around(text.map(room)),
                      locked: true,
                      children: text,
                    },
                  ]
                : []),
            ];
          }
          const notes = (await page.getAnnotations().catch(() => [])) as { subtype?: string }[];
          if (notes.some((n) => n.subtype === "Link")) report.dropped("Links were left out");
        } catch (error) {
          if (error instanceof CannotOpen) throw error;
          report.dropped("Pages that are damaged were left out", at.label);
          continue;
        } finally {
          page.cleanup();
        }
        made.push({
          name: title.slice(0, 120),
          width: Math.max(1, Math.round(at.width * k)),
          height: Math.max(1, Math.round(at.height * k)),
          background: "#FFFFFF",
          parts: parts.map((p) => scaled(shifted(p, 0, 0), k)),
        });
        onPage?.(made.length);
      }
      if (made.length === 0) throw new CannotOpen("None of these pages could be read.");
      const rest = doc.numPages - made.length;
      return {
        format: "pdf",
        name,
        pages: made,
        pictures,
        changes: report.changes(
          made,
          rest > 0 ? [`${plural(rest, "page")} of the file not opened`] : [],
        ),
      };
    },
    async close() {
      closed = true;
      await task.destroy().catch(() => {});
    },
  };
}

/** Steps that paint. All others set something up. */
const PAINTS = [
  "constructPath",
  "rawFillPath",
  "shadingFill",
  "showText",
  "paintImageXObject",
  "paintInlineImageXObject",
  "paintImageXObjectRepeat",
  "paintInlineImageXObjectGroup",
  "paintImageMaskXObject",
  "paintImageMaskXObjectGroup",
  "paintImageMaskXObjectRepeat",
  "paintSolidColorImageMask",
];

/** Has the next drawing of a page take these steps. pdf.js 5.4.149 has no other way in. */
function useSteps(page: object, { fnArray, argsArray }: Steps): void {
  const inside = page as {
    _transport: {
      getRenderingIntent(
        intent: string,
        annotations: number,
        store: null,
        editing: boolean,
      ): { cacheKey: string };
    };
    _intentStates: Map<string, unknown>;
  };
  const { cacheKey } = inside._transport.getRenderingIntent("display", 1, null, false);
  inside._intentStates.set(cacheKey, {
    displayReadyCapability: { promise: Promise.resolve(true) },
    operatorList: { fnArray, argsArray, lastChunk: true, separateAnnots: null },
  });
}

function fontName(
  page: { commonObjs: { has(id: string): boolean; get(id: string): unknown } },
  id: string,
): string {
  try {
    return page.commonObjs.has(id)
      ? ((page.commonObjs.get(id) as { name?: string })?.name ?? "")
      : "";
  } catch {
    return "";
  }
}

/** Waits for the pictures and fonts the steps speak of; one that never comes is not waited for long. */
async function settled(
  page: { objs: Store; commonObjs: Store },
  steps: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  ops: Ops,
): Promise<void> {
  const wanted = new Set<string>();
  for (let i = 0; i < steps.fnArray.length; i++) {
    const args = steps.argsArray[i] as unknown[] | null;
    if (steps.fnArray[i] === ops.dependency) for (const id of args ?? []) wanted.add(String(id));
  }
  await Promise.all(
    [...wanted].map((id) => {
      const store = id.startsWith("g_") ? page.commonObjs : page.objs;
      if (store.has(id)) return null;
      return new Promise<void>((done) => {
        const timer = setTimeout(done, 5000);
        store.get(id, () => {
          clearTimeout(timer);
          done();
        });
      });
    }),
  );
}
interface Store {
  has(id: string): boolean;
  get(id: string, then?: (it: unknown) => void): unknown;
}

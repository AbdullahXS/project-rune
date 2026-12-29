/** A PDF for paper from frames: shapes and letters where possible, pictures where not. */

import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import type { RuneDocument } from "@rune/document";
import {
  type FontBook,
  type Item,
  type Layout,
  PAPERS,
  type PaperId,
  type PrintOptions,
  type ScenePage,
  sheetsOf,
  toPt,
} from "@rune/print";
import { drawPageAsShapes, exportFiles } from "./drawing.ts";
import { encode, type InkSpec } from "./encode.ts";
import { fontBookOf } from "./fontbook.ts";
import { exportFonts, layoutPage, type Resources, today } from "./layout.ts";
import type { PrintSettings } from "./print-settings.ts";
import type { MarkedSpots } from "./spots.ts";
import { tagsOf } from "./tags.ts";
import { vectorise } from "./vector.ts";
import { linksOf } from "./words.ts";

const layoutOf = (s: PrintSettings): Layout => {
  if (s.layout !== "nup") return { type: s.layout } as Layout;
  const paper = PAPERS[s.paper];
  return {
    type: "nup",
    sheet: { width: toPt(paper.width, "mm"), height: toPt(paper.height, "mm") },
    gap: toPt(s.gap, "mm"),
    repeat: s.repeat,
  };
};

export async function printPages(
  doc: RuneDocument,
  pageIds: readonly string[],
  options: {
    resources: Resources;
    viewportWidth: number;
    ppi: number;
    /** Colours of the document that stand for inks of their own. */
    spots?: ReadonlyMap<number, string> | undefined;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ pages: ScenePage[]; book: FontBook; pictured: string[] }> {
  const book = await fontBookOf(doc, options.signal);
  const assets = await exportFiles(doc);
  const pictured = new Set<string>();
  const pages: ScenePage[] = [];
  // Parts that must be pictures are drawn at 300 dots an inch of the printed page.
  const density = Math.min(6, Math.max(1, 300 / options.ppi));
  for (const [i, pageId] of pageIds.entries()) {
    options.signal?.throwIfAborted();
    const page = doc.pages[pageId]!;
    options.onPage?.(i, page.name);
    const layout = await layoutPage(doc, pageId, options.resources, options.viewportWidth);
    try {
      const links = linksOf(doc, layout.document, pageIds);
      const tags = tagsOf(layout.document);
      const drawn = await drawPageAsShapes(doc, pageId, layout, {
        assets,
        resources: options.resources,
        density,
        signal: options.signal,
      });
      for (const why of drawn.pictured) pictured.add(why);
      const { items, pictured: more } = await vectorise(drawn.svg, {
        book,
        density,
        fontCss: exportFonts(doc, options.resources),
        words: drawn.words,
        spots: options.spots,
        signal: options.signal,
      });
      for (const why of more) pictured.add(`Placed as pictures: ${why}`);
      pages.push({
        width: layout.width,
        height: layout.height,
        items,
        links,
        tags,
        name: page.name,
      });
    } finally {
      layout.dispose();
    }
  }
  return { pages, book, pictured: [...pictured] };
}

/** The ordinary PDF: pages in their own size and colours, for a screen or the printer at home. */
export async function exportPlainPdf(
  doc: RuneDocument,
  pageIds: readonly string[],
  options: {
    resources: Resources;
    viewportWidth: number;
    title: string;
    metadata: boolean;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ bytes: Uint8Array; pictured: string[] }> {
  const { pages, book, pictured } = await printPages(doc, pageIds, { ...options, ppi: 96 });
  const bytes = await encode(
    {
      kind: "pdf",
      pages,
      fonts: book.programs(),
      ink: undefined,
      info: undefined,
      options: {
        ppi: 96,
        title: options.title,
        lang: doc.meta.lang,
        metadata: options.metadata,
      },
    },
    options.signal,
  );
  return { bytes, pictured };
}

export async function exportPrintPdf(
  doc: RuneDocument,
  pageIds: readonly string[],
  settings: PrintSettings,
  options: {
    resources: Resources;
    viewportWidth: number;
    profile?: Uint8Array | undefined;
    spots?: Pick<MarkedSpots, "colours" | "spots"> | undefined;
    metadata: boolean;
    title: string;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ bytes: Uint8Array; pictured: string[] }> {
  const { pages, book, pictured } = await printPages(doc, pageIds, {
    ...options,
    ppi: settings.ppi,
    spots: options.spots?.colours,
  });
  const ink: InkSpec | undefined =
    settings.colour === "cmyk"
      ? { limit: settings.inkLimit, profile: options.profile, overprintBlack: settings.overprint }
      : undefined;
  const made: PrintOptions = {
    ppi: settings.ppi,
    bleed: toPt(settings.bleed, "mm"),
    slug: toPt(settings.slug, "mm"),
    marks: {
      crop: settings.crop,
      registration: settings.registration,
      colourBars: settings.bars,
    },
    layout: layoutOf(settings),
    title: options.title,
    metadata: options.metadata,
  };
  let info: Item[][] | undefined;
  if (settings.slug > 0) {
    // The line in the slug says what the sheet is; it is set in Rune's own typeface.
    const face = new Uint8Array(
      await (await fetch(geist, { signal: options.signal ?? null })).arrayBuffer(),
    );
    book.add({ family: "Rune slug", bytes: face, weight: [100, 900] });
    const sheets = sheetsOf(pages, { ...made, ink }).length;
    const date = today();
    info = Array.from({ length: sheets }, (_, i): Item[] => {
      const line = `${options.title} · sheet ${i + 1} of ${sheets} · ${date}`;
      const shaped = book.shape(line, 0, 0, {
        families: ["Rune slug"],
        weight: 400,
        italic: false,
        size: 7,
      });
      return (shaped?.runs ?? []).map((run) => ({
        type: "text",
        size: 7,
        colour: { r: 0, g: 0, b: 0, a: 1 },
        ...run,
      }));
    });
  }
  const bytes = await encode(
    {
      kind: "pdf",
      pages,
      fonts: book.programs(),
      ink,
      spots: options.spots?.spots,
      info,
      options: made,
    },
    options.signal,
  );
  return { bytes, pictured };
}

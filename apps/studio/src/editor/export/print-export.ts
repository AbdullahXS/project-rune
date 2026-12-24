/** A PDF for paper from frames: shapes and letters where possible, pictures where not. */

import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import { exportPageSvg } from "@rune/compiler";
import { isMediaAsset, type RuneDocument } from "@rune/document";
import {
  type FontBook,
  type Item,
  impose,
  type Layout,
  PAPERS,
  type PaperId,
  pxToPt,
  type ScenePage,
  toPt,
} from "@rune/print";
import { getPlatform } from "../../platform/index.ts";
import { pageForHref } from "../frames/links.ts";
import { encode, type InkSpec } from "./encode.ts";
import { fontBookOf } from "./fontbook.ts";
import { layoutPage, measureBoxes, measureLines, type Resources } from "./layout.ts";
import type { PrintSettings } from "./print-settings.ts";
import { drawPage } from "./raster.ts";
import { rasterOf, vectorise } from "./vector.ts";

const layoutOf = (s: PrintSettings): Layout => {
  if (s.layout !== "nup") return { type: s.layout };
  const paper = PAPERS[s.paper];
  return {
    type: "nup",
    sheet: { width: toPt(paper.width, "mm"), height: toPt(paper.height, "mm") },
    gap: toPt(s.gap, "mm"),
    repeat: s.repeat,
  };
};

async function assetsOf(doc: RuneDocument) {
  const out = new Map<string, { bytes: Uint8Array; fileName: string }>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind === "vector" || isMediaAsset(asset)) continue;
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    if (blob) out.set(asset.id, { bytes: blob.bytes, fileName: asset.name });
  }
  return out;
}

export async function printPages(
  doc: RuneDocument,
  pageIds: readonly string[],
  options: {
    resources: Resources;
    viewportWidth: number;
    ppi: number;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ pages: ScenePage[]; book: FontBook; pictured: string[] }> {
  const book = await fontBookOf(doc, options.signal);
  const assets = await assetsOf(doc);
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
      const links = [...layout.document.querySelectorAll("a[href]")].flatMap((link) => {
        const href = link.getAttribute("href") ?? "";
        const inside = pageIds.indexOf(pageForHref(doc, href) ?? "");
        const to = inside >= 0 ? inside : /^(https?:|mailto:|tel:)/i.test(href) ? href : null;
        if (to === null) return [];
        return [...link.getClientRects()]
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height, to }));
      });
      let items: Item[] | null = null;
      if (page.artboard) {
        const svg = exportPageSvg(doc, pageId, {
          assets,
          boxes: measureBoxes(layout.document),
          lines: measureLines(layout.document),
        });
        if (svg.ok) {
          for (const warning of svg.warnings) pictured.add(warning);
          const made = await vectorise(svg.svg, {
            book,
            density,
            fontCss: options.resources.fontCss,
            signal: options.signal,
          });
          items = made.items;
          for (const why of made.pictured) pictured.add(`Placed as pictures: ${why}`);
        }
      }
      if (!items) {
        // Responsive pages have no drawing of their own; they go on paper as a picture.
        pictured.add("Web pages are placed as pictures. Frames keep shapes and letters.");
        const k = Math.min(density, Math.sqrt(36_000_000 / (layout.width * layout.height)));
        const { canvas } = await drawPage(doc, pageId, {
          scale: k,
          resources: options.resources,
          viewportWidth: options.viewportWidth,
          ...(options.signal && { signal: options.signal }),
        });
        items = [
          {
            type: "image",
            image: { raster: rasterOf(canvas, canvas.width, canvas.height) },
            x: 0,
            y: 0,
            width: layout.width,
            height: layout.height,
          },
        ];
      }
      pages.push({ width: layout.width, height: layout.height, items, links });
    } finally {
      layout.dispose();
    }
  }
  return { pages, book, pictured: [...pictured] };
}

export async function exportPrintPdf(
  doc: RuneDocument,
  pageIds: readonly string[],
  settings: PrintSettings,
  options: {
    resources: Resources;
    viewportWidth: number;
    profile?: Uint8Array | undefined;
    metadata: boolean;
    title: string;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ bytes: Uint8Array; pictured: string[] }> {
  const { pages, book, pictured } = await printPages(doc, pageIds, {
    ...options,
    ppi: settings.ppi,
  });
  const ink: InkSpec | undefined =
    settings.colour === "cmyk"
      ? { limit: settings.inkLimit, profile: options.profile, overprintBlack: settings.overprint }
      : undefined;
  let info: Item[][] | undefined;
  if (settings.slug > 0) {
    // The line in the slug says what the sheet is; it is set in Rune's own typeface.
    const face = new Uint8Array(
      await (await fetch(geist, { signal: options.signal ?? null })).arrayBuffer(),
    );
    book.add({ family: "Rune slug", bytes: face, weight: [100, 900] });
    const sheets = impose(
      pages.length,
      {
        width: pxToPt(pages[0]!.width, settings.ppi),
        height: pxToPt(pages[0]!.height, settings.ppi),
      },
      0,
      0,
      layoutOf(settings),
    ).length;
    const date = new Date().toISOString().slice(0, 10);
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
      info,
      options: {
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
      },
    },
    options.signal,
  );
  return { bytes, pictured };
}

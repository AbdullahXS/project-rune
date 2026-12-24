/** Contact sheets, icon sets and sprite sheets: the chosen pages or elements made into one thing. */
import { slugify } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import type { Raster } from "@rune/print";
import { contactSheet, iconSet, spriteSheet } from "./extras.ts";
import type { ExportContext } from "./formats.ts";
import { loadResources } from "./layout.ts";
import { drawPage } from "./raster.ts";
import type { ExportSettings } from "./settings.ts";
import { rasterOf } from "./vector.ts";

export async function makeAssembled(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
  png: (raster: Raster) => Promise<Uint8Array>,
): Promise<{ files: Map<string, Uint8Array | string>; warnings: string[] }> {
  const resources = await loadResources(doc, settings.pageIds, context.signal);
  const { warnings } = resources;
  const scale = settings.scales[0] ?? 1;
  const draw = async (pageId: string, extra: object) => {
    const drawn = await drawPage(doc, pageId, {
      resources,
      viewportWidth: settings.viewportWidth,
      background: settings.background ?? "page",
      ...(settings.selectionOnly && { selection: context.selection }),
      ...(context.signal && { signal: context.signal }),
      ...extra,
    });
    return drawn.canvas;
  };
  const [firstPage] = settings.pageIds;

  if (settings.format === "icons") {
    context.onProgress?.(0, 1, "Icons");
    const files = await iconSet(
      (size) => draw(firstPage!, { width: size }),
      doc.meta.name,
      doc.dna.color.bg?.value.slice(0, 7) ?? "#ffffff",
      context.signal,
    );
    return { files, warnings };
  }

  if (settings.format === "sprite") {
    const parts: { name: string; raster: Raster }[] = [];
    const taken = new Set<string>();
    const add = (name: string, canvas: HTMLCanvasElement) => {
      let unique = slugify(name, "part");
      for (let n = 2; taken.has(unique); n++) unique = `${slugify(name, "part")}-${n}`;
      taken.add(unique);
      parts.push({ name: unique, raster: rasterOf(canvas, canvas.width, canvas.height) });
    };
    if (settings.selectionOnly && context.selection.length) {
      for (const id of context.selection) {
        const node = doc.nodes[id];
        add(
          node?.name ?? node?.type ?? id,
          await draw(firstPage!, { selection: [id], scale, background: "none" }),
        );
      }
    } else {
      for (const [i, pageId] of settings.pageIds.entries()) {
        context.onProgress?.(i, settings.pageIds.length, doc.pages[pageId]!.name);
        add(doc.pages[pageId]!.name, await draw(pageId, { scale }));
      }
    }
    return { files: await spriteSheet(parts, context.signal), warnings };
  }

  const pictures = [];
  for (const [i, pageId] of settings.pageIds.entries()) {
    const page = doc.pages[pageId]!;
    context.onProgress?.(i, settings.pageIds.length, page.name);
    const side = Math.max(
      page.artboard?.width ?? settings.viewportWidth,
      page.artboard?.height ?? 0,
    );
    const source = await draw(pageId, { scale: Math.min(1, 960 / side) });
    pictures.push({ name: page.name, source });
  }
  const sheet = contactSheet(pictures, doc.meta.name);
  const name = `${slugify(doc.meta.name, "project")}-contact-sheet.png`;
  const bytes = await png(rasterOf(sheet, sheet.width, sheet.height));
  return { files: new Map([[name, bytes]]), warnings };
}

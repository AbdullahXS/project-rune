/** Test page of `look-film.mjs`: builds a ready-made film as Studio does and draws single frames. */
import type { RuneDocument } from "@rune/document";
import { buildFilm } from "../../../../apps/studio/src/features/projects/films.ts";
import { partPreview } from "../../../../apps/studio/src/stock/parts/place.ts";
import { createRenderer } from "../../../render/src/index.ts";
import type { CompositionRenderer } from "../../../render/src/renderer.ts";
import type { RenderAssets } from "../../../render/src/types.ts";
import { entrySizes, getEntry } from "../../src/catalog.ts";
import { LAYER_PARTS, SCENE_PARTS } from "../../src/film/parts.ts";
import { buildDNA, resolveTheme } from "../../src/theme.ts";
import { materialSheet } from "./materials.ts";

let doc: RuneDocument;
let renderer: CompositionRenderer | undefined;
let canvas: HTMLCanvasElement | undefined;

const get = async (url: string) => {
  const reply = await fetch(url);
  return reply.ok ? reply.blob() : null;
};
const assets: RenderAssets = {
  async image(id) {
    const asset = doc.assets[id];
    const from = asset?.kind === "image" ? asset.from : undefined;
    return from ? get(`/apps/studio/public/pictures/${from.id}.webp`) : null;
  },
  async font(key, face) {
    const family = doc.dna.font[key]?.family ?? "Geist";
    await document.fonts.load(`${face.weight} 40px "${family}"`, face.text || "Aa");
    return { family: `"${family}", sans-serif` };
  },
  async fontFiles(key, face) {
    const family = doc.dna.font[key]?.family ?? "Geist";
    const css = await (await fetch(`/look-fonts?family=${encodeURIComponent(family)}`)).text();
    const blocks = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1] as string);
    const fitting = blocks.filter(
      (b) => b.includes(`font-weight: ${face.weight}`) && b.includes("U+0000"),
    );
    return Promise.all(
      fitting.map(async (b) => {
        const url = /url\(([^)]+)\)/.exec(b)?.[1] as string;
        return {
          id: url,
          bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()),
          weight: [face.weight, face.weight] as const,
        };
      }),
    );
  },
};

/** A part as its thumbnail shows it, in the look of a template so that colours can be judged. */
function partDocument(id: string): RuneDocument | null {
  const part = [...LAYER_PARTS, ...SCENE_PARTS].find((p) => p.id === id) ?? materialSheet(id);
  const look = getEntry("film-supper")?.look;
  return part && look ? partPreview(buildDNA(resolveTheme(look)), part) : null;
}

const film = {
  async open(id: string, sizeId?: string) {
    const part = partDocument(id);
    if (part) {
      doc = part;
      return film.show();
    }
    const entry = getEntry(id);
    if (!entry) throw new Error(`No film "${id}"`);
    const sizes = entrySizes(entry);
    const size = sizes.find((s) => s.id === sizeId) ?? sizes[0];
    if (!size) throw new Error("A film needs a size");
    const { width, height } = size;
    doc = buildFilm({ name: "Look", templateId: id, workspace: "video" } as never, {
      width,
      height,
    });
    return film.show();
  },
  async show() {
    const links = Object.values(doc.dna.font).map(
      (f) => `/look-fonts?family=${encodeURIComponent(f.family)}`,
    );
    for (const href of new Set(links)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      const done = new Promise((r) => {
        link.onload = link.onerror = r;
      });
      document.head.append(link);
      await done;
    }
    renderer?.dispose();
    canvas?.remove();
    canvas = document.createElement("canvas");
    document.body.append(canvas);
    renderer = createRenderer({ canvas, assets }) as CompositionRenderer;
    renderer.setDocument(doc);
    const comp = Object.values(doc.compositions ?? {})[0];
    if (!comp) throw new Error("No composition");
    const { missing } = await renderer.prepare(comp.id);
    const { width, height, duration: seconds } = comp;
    return { missing, seconds, comp: comp.id, width, height };
  },
  async still(comp: string, time: number, scale: number) {
    if (!renderer || !canvas) throw new Error("Open a film first");
    await renderer.ready(comp, time);
    renderer.render(comp, time, { scale });
    return canvas.toDataURL("image/png").split(",")[1] as string;
  },
};
export type LookFilm = typeof film;
(window as unknown as { film: LookFilm }).film = film;

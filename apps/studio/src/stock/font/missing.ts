/**
 * Fonts of the design that this device does not have, the lines they set, and open substitutes
 * ordered by how little they would move those lines. Worked out on the device.
 */
import { composeDocument } from "@rune/compiler";
import type { Operation, RuneDocument, VisualDNA } from "@rune/document";
import { run } from "../../editor/commands.ts";
import { layoutPage, loadResources } from "../../editor/export/layout.ts";
import { FAMILIES, type Family } from "../../editor/text/fonts.ts";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { fontFile } from "../online/fontsource.ts";
import { type Ask, getBytes, LIMITS } from "../online/net.ts";
import { type Block, closest, type Movement, type Widths } from "./lines.ts";
import { widthsOf } from "./widths.ts";

export interface Missing {
  /** The font tokens that name it. */
  keys: string[];
  family: string;
  fallback: VisualDNA["font"][string]["fallback"];
  /** Known widths of the missing font, from when its file was here. */
  widths?: Widths | undefined;
  /** An open font made to the same widths, for the common system fonts. */
  twin?: string | undefined;
}

/** Families drawn to the widths of fonts that come with some systems and not with others. */
const TWINS: Record<string, string> = {
  arial: "arimo",
  helvetica: "arimo",
  "helvetica neue": "arimo",
  "times new roman": "tinos",
  times: "tinos",
  "courier new": "cousine",
  courier: "cousine",
  georgia: "gelasio",
  calibri: "carlito",
  cambria: "caladea",
};

/** Whether the device can draw a family by name: its widths differ from both stand-ins. */
function installed(family: string): boolean {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const width = (font: string) => {
    context.font = `72px ${font}`;
    return context.measureText("mmmwwwiiillWQ@0123456789").width;
  };
  return ["serif", "monospace"].some((f) => width(`"${family}", ${f}`) !== width(f));
}

export async function missingFonts(doc: RuneDocument): Promise<Missing[]> {
  const out: Missing[] = [];
  for (const [key, font] of Object.entries(doc.dna.font)) {
    if (font.source === "google") continue;
    const asset = font.assetId ? doc.assets[font.assetId] : undefined;
    const file = asset?.kind === "font" ? asset : undefined;
    const here =
      font.source === "system"
        ? installed(font.family)
        : Boolean(file && (await getPlatform().blobs.has(file.storage.sha256)));
    if (here) continue;
    const known = out.find((m) => m.family === font.family);
    if (known) {
      known.keys.push(key);
      continue;
    }
    out.push({
      keys: [key],
      family: font.family,
      fallback: font.fallback,
      widths: file?.widths,
      twin: TWINS[font.family.toLowerCase()],
    });
  }
  return out;
}

const unquote = (name: string) => name.trim().replace(/^["']|["']$/g, "");

/** Every piece of text set in the family, on every page, with the room it has. */
export async function blocksOf(
  doc: RuneDocument,
  family: string,
  signal: AbortSignal,
): Promise<Block[]> {
  const whole = composeDocument(doc);
  const pages = whole.pageOrder.slice(0, 50);
  const resources = await loadResources(whole, pages, signal);
  const blocks: Block[] = [];
  for (const pageId of pages) {
    signal.throwIfAborted();
    const layout = await layoutPage(whole, pageId, resources, 1440);
    try {
      const view = layout.document.defaultView!;
      for (const el of layout.document.body.querySelectorAll<HTMLElement>("*")) {
        const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim());
        if (!own) continue;
        const style = view.getComputedStyle(el);
        if (unquote(style.fontFamily.split(",")[0] ?? "") !== family) continue;
        const px = (v: string) => Number.parseFloat(v) || 0;
        // An inline piece has the room of the block around it.
        let holder: HTMLElement = el;
        while (view.getComputedStyle(holder).display === "inline" && holder.parentElement) {
          holder = holder.parentElement;
        }
        const room = view.getComputedStyle(holder);
        const width = holder.clientWidth - px(room.paddingLeft) - px(room.paddingRight);
        const text = [...el.childNodes]
          .map((c) => (c.nodeName === "BR" ? "\n" : (c.textContent ?? "")))
          .join("");
        if (width > 0) {
          blocks.push({ text, width, size: px(style.fontSize), spacing: px(style.letterSpacing) });
        }
      }
    } finally {
      layout.dispose();
    }
  }
  return blocks;
}

const idOf = (family: string) => family.toLowerCase().replaceAll(" ", "-");

/** Offered substitutes by the look of the missing font: open families the font menu already has. */
const OFFERED: Record<Missing["fallback"], string[]> = {
  "sans-serif": [
    "Arimo",
    "Inter",
    "Roboto",
    "Open Sans",
    "Lato",
    "Source Sans 3",
    "Montserrat",
    "Work Sans",
    "Nunito Sans",
    "PT Sans",
    "IBM Plex Sans",
    "DM Sans",
    "Figtree",
    "Karla",
    "Mulish",
    "Public Sans",
  ],
  "system-ui": ["Inter", "Roboto", "Open Sans", "Source Sans 3", "Figtree", "Work Sans", "Arimo"],
  serif: [
    "Tinos",
    "EB Garamond",
    "Lora",
    "Merriweather",
    "PT Serif",
    "Source Serif 4",
    "Libre Baskerville",
    "Crimson Pro",
    "Playfair Display",
    "Vollkorn",
    "Literata",
    "Domine",
  ],
  monospace: [
    "Roboto Mono",
    "Source Code Pro",
    "IBM Plex Mono",
    "Courier Prime",
    "JetBrains Mono",
    "Space Mono",
    "Inconsolata",
    "Fira Mono",
  ],
};

async function widthsOnline(id: string, ask: Ask): Promise<Widths | undefined> {
  const address = await fontFile(id, ask);
  return widthsOf(await getBytes("fontsource", address, LIMITS.font, ask));
}

export type Substitute = Movement & { family: Family };

/** Least movement first. Throws when the widths to compare with cannot be had. */
export async function substitutes(
  doc: RuneDocument,
  missing: Missing,
  signal: AbortSignal,
): Promise<Substitute[]> {
  const reference =
    missing.widths ?? (missing.twin ? await widthsOnline(missing.twin, { signal }) : undefined);
  if (!reference) throw new Error("The widths of this font are not known.");
  const blocks = await blocksOf(doc, missing.family, signal);
  const offered = OFFERED[missing.fallback].flatMap(
    (name) => FAMILIES.find((f) => f.family === name && f.source === "google") ?? [],
  );
  const measured: { family: Family; widths: Widths }[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < offered.length) {
        const family = offered[next++]!;
        const widths = await widthsOnline(idOf(family.family), { signal }).catch(() => undefined);
        signal.throwIfAborted();
        if (widths) measured.push({ family, widths });
      }
    }),
  );
  measured.sort((a, b) => offered.indexOf(a.family) - offered.indexOf(b.family));
  return closest(blocks, reference, measured);
}

/** Sets the substitute wherever the missing font was: one undo step. */
export function substitute(store: EditorStore, missing: Missing, family: Family): boolean {
  const fonts = store.getState().doc.dna.font;
  const ops = missing.keys.flatMap((key): Operation[] => {
    const font = fonts[key];
    if (!font) return [];
    const weights = font.weights.filter((w) => family.weights.includes(w));
    const value = {
      family: family.family,
      source: family.source,
      fallback: family.fallback,
      weights: weights.length ? weights : [family.weights.includes(400) ? 400 : family.weights[0]!],
    };
    return [{ type: "token.upsert", params: { group: "font", key, value } }];
  });
  return ops.length > 0 && run(store, ops, `Replace ${missing.family}`.slice(0, 100));
}

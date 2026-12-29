/**
 * Inks of their own in a design: colours of the project that name one, and the lines of dielines.
 * On its way to the printer such a colour is changed by a hair to one that nothing else has, so
 * that it can be told apart after the page has been laid out and drawn. No eye sees that.
 */
import { outputPages, type RuneDocument, type SpotInk } from "@rune/document";
import { parseColor, toHex } from "@rune/graphics";
import type { Spots } from "@rune/print";
import { drawnNodes } from "./check.ts";
import { liesOnTop } from "./on-top.ts";
import { keepFiles } from "./outgoing.ts";

export interface OwnInk {
  name: string;
  /** What a screen shows; null for the lines of a drawing, which have several. */
  value: string | null;
  ink: SpotInk | null;
}

/** The inks of their own that pages use or could use, by name. */
export function ownInks(
  doc: RuneDocument,
  pageIds: readonly string[] = outputPages(doc),
): OwnInk[] {
  const out = new Map<string, OwnInk>();
  const roots = pageIds.flatMap((id) => doc.pages[id]?.rootId ?? []);
  const nodes = drawnNodes(doc, roots);
  const text = JSON.stringify([nodes, doc.dna.text, doc.dna.shadow]);
  for (const [key, { value, spot }] of Object.entries(doc.dna.color)) {
    if (spot && text.includes(`"color.${key}"`)) {
      out.set(spot.name, { name: spot.name, value, ink: spot });
    }
  }
  for (const node of nodes) {
    const asset = "assetId" in node.props ? doc.assets[node.props.assetId ?? ""] : undefined;
    if (asset?.kind !== "vector") continue;
    for (const shape of Object.values(asset.nodes)) {
      if (shape.spot && !shape.hidden && !out.has(shape.spot)) {
        out.set(shape.spot, { name: shape.spot, value: null, ink: null });
      }
    }
  }
  return [...out.values()];
}

export interface MarkedSpots {
  doc: RuneDocument;
  /** The changed colours, as one number each, and the ink they stand for. */
  colours: Map<number, string>;
  spots: Spots;
}

/** The project with every spot colour made unmistakable. */
export function markSpots(source: RuneDocument, pageIds: readonly string[]): MarkedSpots {
  const spots: Record<string, Spots[string]> = {};
  for (const { name } of ownInks(source, pageIds)) spots[name] = { overprint: true };
  const colours = new Map<number, string>();
  const tokens = Object.entries(source.dna.color).filter(([, token]) => token.spot);
  if (!tokens.length) return { doc: source, colours, spots };
  const taken = new Set(
    [...JSON.stringify(source).matchAll(/#([0-9a-f]{6})/gi)].map((m) => Number.parseInt(m[1]!, 16)),
  );
  const color = { ...source.dna.color };
  for (const [key, token] of tokens) {
    const { name, cmyk } = token.spot!;
    const seen = parseColor(token.value) ?? { r: 0, g: 0, b: 0, a: 1 };
    const own = free((seen.r << 16) | (seen.g << 8) | seen.b, taken);
    taken.add(own);
    colours.set(own, name);
    const [c, m, y, k] = cmyk;
    spots[name] = {
      cmyk: [c / 100, m / 100, y / 100, k / 100],
      ...(liesOnTop(name) && { overprint: true }),
    };
    color[key] = {
      ...token,
      value: `${toHex({ r: own >> 16, g: (own >> 8) & 255, b: own & 255, a: 1 })}${
        seen.a < 1
          ? Math.round(seen.a * 255)
              .toString(16)
              .padStart(2, "0")
          : ""
      }`,
    };
  }
  const doc = { ...source, dna: { ...source.dna, color } };
  return { doc: keepFiles(doc, source), colours, spots };
}

/** The nearest colour that nothing uses, a step or two away in blue, then in red. */
function free(value: number, taken: ReadonlySet<number>): number {
  const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255];
  for (let far = 1; far < 256; far++) {
    for (const [red, blue] of [
      [r, b + far],
      [r, b - far],
      [r + far, b],
      [r - far, b],
    ] as const) {
      if (red < 0 || red > 255 || blue < 0 || blue > 255) continue;
      const next = (red << 16) | (g << 8) | blue;
      if (!taken.has(next)) return next;
    }
  }
  return value;
}

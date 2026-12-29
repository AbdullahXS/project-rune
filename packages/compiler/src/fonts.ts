import type { RuneDocument, VisualDNA } from "@rune/document";
import { googleFamily } from "./font-axes.ts";
import { safeCssUrl } from "./style-css.ts";

/**
 * One Google Fonts CSS2 URL covering every `source: "google"` font, or null when none. `axes` are
 * those of `usedAxes`.
 */
export function googleFontsHref(dna: VisualDNA, axes = ""): string | null {
  const families = new Map<string, Set<number>>();
  for (const font of Object.values(dna.font)) {
    if (font.source !== "google") continue;
    const weights = families.get(font.family) ?? new Set<number>();
    for (const w of font.weights) weights.add(w);
    families.set(font.family, weights);
  }
  if (families.size === 0) return null;
  const parts = [...families.keys()]
    .sort()
    .map((family) => googleFamily(family, [...(families.get(family) as Set<number>)], axes));
  return `https://fonts.googleapis.com/css2?${parts.join("&")}&display=swap`;
}

const FONT_FORMATS: Record<string, string> = {
  "font/woff2": "woff2",
  "font/woff": "woff",
  "font/ttf": "truetype",
  "font/otf": "opentype",
};
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]*$/;

/** `@font-face` rules for font tokens with `source: "asset"`. Empty string when there are none. */
export function fontFaceCss(
  doc: RuneDocument,
  assetUrl: ((assetId: string) => string | undefined) | undefined,
): string {
  const rules = new Set<string>();
  for (const key of Object.keys(doc.dna.font).sort()) {
    const font = doc.dna.font[key];
    if (font?.source !== "asset" || !font.assetId || !FAMILY.test(font.family)) continue;
    const asset = doc.assets[font.assetId];
    if (asset?.kind !== "font") continue;
    const url = assetUrl?.(asset.id);
    const safe = url === undefined ? null : safeCssUrl(url);
    const format = FONT_FORMATS[asset.storage.mime];
    if (safe === null || !format) continue;
    const low = Math.min(...font.weights);
    const high = Math.max(...font.weights);
    const weight = low === high ? `${low}` : `${low} ${high}`;
    rules.add(
      `@font-face{font-family:"${font.family}";src:url("${safe}") format("${format}");font-weight:${weight};font-display:swap;}`,
    );
  }
  return [...rules].join("\n");
}

/**
 * The font families offered, with the weights each of them really has. One wrong weight makes
 * Google answer a whole stylesheet with an error, so every entry was checked against the service.
 */
import type { FontAsset, Operation, RuneDocument, VisualDNA } from "@rune/document";
import { TYPE_PAIRINGS } from "@rune/presets";
import { uniqueKey } from "../dna/dna-model.ts";

export type FontToken = VisualDNA["font"][string];
export type FontKind = "sans" | "serif" | "display" | "script" | "mono";

export interface Family extends Omit<FontToken, "weights"> {
  kind: FontKind | null;
  weights: readonly number[];
}

export const KINDS: readonly { id: FontKind; label: string }[] = [
  { id: "sans", label: "Sans" },
  { id: "serif", label: "Serif" },
  { id: "display", label: "Display" },
  { id: "script", label: "Script" },
  { id: "mono", label: "Mono" },
];

/** `Family:first-last` has every weight between, otherwise the weights are listed. */
const GOOGLE: Record<FontKind, string> = {
  sans: "Anton:400|Archivo Black:400|Archivo:100-900|Arimo:400-700|Barlow Condensed:100-900|Barlow Semi Condensed:100-900|Barlow:100-900|Be Vietnam Pro:100-900|Bebas Neue:400|Bricolage Grotesque:200-800|Cabin:400-700|DM Sans:100-900|Dosis:200-800|Epilogue:100-900|Exo 2:100-900|Figtree:300-900|Fira Sans:100-900|Fjalla One:400|Fredoka:300-700|Google Sans Flex:100-900|Google Sans:400-700|Hanken Grotesk:100-900|IBM Plex Sans:100-700|Instrument Sans:400-700|Inter Tight:100-900|Inter:100-900|Josefin Sans:100-700|Jost:100-900|Karla:200-800|Lato:100,300,400,700,900|Lexend:100-900|Libre Franklin:100-900|Manrope:200-800|Maven Pro:400-900|Merriweather Sans:300-800|Montserrat:100-900|Mulish:200-900|Nunito Sans:200-900|Nunito:200-900|Onest:100-900|Open Sans:300-800|Orbitron:400-900|Oswald:200-700|Outfit:100-900|Overpass:100-900|Oxygen:300,400,700|PT Sans Narrow:400,700|PT Sans:400,700|Plus Jakarta Sans:200-800|Poppins:100-900|Proza Libre:400-800|Public Sans:100-900|Quicksand:300-700|Raleway:100-900|Red Hat Display:300-900|Roboto Condensed:100-900|Roboto Flex:100-900|Roboto:100-900|Rubik:300-900|Saira:100-900|Schibsted Grotesk:400-900|Share Tech:400|Smooch Sans:100-900|Sora:100-800|Source Sans 3:200-900|Space Grotesk:300-700|Syne:400-800|Titillium Web:200,300,400,600,700,900|Ubuntu:300,400,500,700|Unbounded:200-900|Urbanist:100-900|Work Sans:100-900",
  serif:
    "Alegreya:400-900|Aleo:100-900|Arvo:400,700|Baskervville:400-700|Bitter:100-900|Bodoni Moda:400-900|Bree Serif:400|Cardo:400,700|Cinzel:400-900|Cormorant Garamond:300-700|Cormorant Infant:300-700|Cormorant:300-700|Crimson Pro:200-900|Crimson Text:400,600,700|DM Serif Display:400|DM Serif Text:400|Domine:400-700|EB Garamond:400-800|Faustina:300-800|Fraunces:100-900|IBM Plex Serif:100-700|Instrument Serif:400|Libre Baskerville:400-700|Libre Caslon Display:400|Libre Caslon Text:400,700|Literata:200-900|Lora:400-700|Marcellus:400|Merriweather:300-900|Newsreader:200-800|PT Serif:400,700|Playfair Display:400-900|Playfair:300-900|Prata:400|Roboto Serif:100-900|Roboto Slab:100-900|Sanchez:400|Slabo 27px:400|Source Serif 4:200-900|Tinos:400,700|Vollkorn:400-900|Zilla Slab:300-700",
  display:
    "Abril Fatface:400|Alfa Slab One:400|Audiowide:400|Bangers:400|Black Ops One:400|Bungee:400|Changa One:400|Chelsea Market:400|Cinzel Decorative:400,700,900|Comfortaa:300-700|Creepster:400|Forum:400|Fugaz One:400|Gabarito:400-900|Gravitas One:400|Lilita One:400|Lobster Two:400,700|Lobster:400|Luckiest Guy:400|Metal Mania:400|Oleo Script:400,700|Oxanium:200-800|Passion One:400,700,900|Patua One:400|Pixelify Sans:400-700|Playball:400|Poiret One:400|Press Start 2P:400|Rammetto One:400|Righteous:400|Rowdies:300,400,700|Special Elite:400|Titan One:400|Unica One:400",
  script:
    "Alex Brush:400|Allura:400|Amatic SC:400,700|Annie Use Your Telescope:400|Architects Daughter:400|Caveat:400-700|Comic Neue:300,400,700|Corinthia:400,700|Courgette:400|Dancing Script:400-700|Delius:400|Gloria Hallelujah:400|Great Vibes:400|Homemade Apple:400|Indie Flower:400|Kaushan Script:400|Pacifico:400|Patrick Hand:400|Permanent Marker:400|Pinyon Script:400|Sacramento:400|Satisfy:400|Shadows Into Light:400|Tangerine:400,700|Yellowtail:400|Zeyada:400",
  mono: "Courier Prime:400,700|DM Mono:300-500|Fira Code:300-700|Fira Mono:400,500,700|Google Sans Code:300-800|IBM Plex Mono:100-700|Inconsolata:200-900|JetBrains Mono:100-800|Martian Mono:100-800|PT Mono:400|Roboto Mono:100-700|Share Tech Mono:400|Source Code Pro:200-900|Space Mono:400,700|Ubuntu Mono:400,700|VT323:400",
};
const SYSTEM: [string, FontKind][] = [
  ["Arial", "sans"],
  ["Verdana", "sans"],
  ["Tahoma", "sans"],
  ["Georgia", "serif"],
  ["Times New Roman", "serif"],
  ["Courier New", "mono"],
];

const FALLBACK: Record<FontKind, FontToken["fallback"]> = {
  sans: "sans-serif",
  serif: "serif",
  display: "sans-serif",
  script: "serif",
  mono: "monospace",
};

function readWeights(text: string): number[] {
  const [from, to] = text.split("-").map(Number);
  if (!text.includes("-")) return text.split(",").map(Number);
  return Array.from({ length: (to! - from!) / 100 + 1 }, (_, i) => from! + i * 100);
}

export const FAMILIES: readonly Family[] = [
  ...KINDS.flatMap(({ id }) =>
    GOOGLE[id].split("|").map((entry): Family => {
      const [family = "", weights = ""] = entry.split(":");
      return {
        family,
        source: "google",
        kind: id,
        weights: readWeights(weights),
        fallback: FALLBACK[id],
      };
    }),
  ),
  ...SYSTEM.map(
    ([family, kind]): Family => ({
      family,
      source: "system",
      kind,
      weights: [400, 700],
      fallback: FALLBACK[kind],
    }),
  ),
].sort((a, b) => a.family.localeCompare(b.family));

const byName = new Map(FAMILIES.map((f) => [`${f.source}:${f.family}`, f]));

const PAIRED = [
  ...new Set(TYPE_PAIRINGS.flatMap((p) => [p.display.family, p.body.family])),
].flatMap((name) => byName.get(`google:${name}`) ?? []);

const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin",
  200: "Extra light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semibold",
  700: "Bold",
  800: "Extra bold",
  900: "Black",
};
export const weightName = (weight: number): string => WEIGHT_NAMES[weight] ?? String(weight);

export const nearestWeight = (weights: readonly number[], to: number): number =>
  weights.reduce(
    (best, w) => (Math.abs(w - to) < Math.abs(best - to) ? w : best),
    weights[0] ?? to,
  );

/** Every weight a font of the design can be set in, not only those it loads now. */
export function weightsOf(font: FontToken | undefined): readonly number[] {
  if (!font) return Object.keys(WEIGHT_NAMES).map(Number);
  return byName.get(`${font.source}:${font.family}`)?.weights ?? font.weights;
}

/** A family name a font token accepts, taken from the file's name. */
const nameOfFile = (asset: FontAsset) =>
  asset.name
    .replace(/[^A-Za-z0-9 -]+/g, " ")
    .trim()
    .slice(0, 80) || "Uploaded font";

export const familyOfAsset = (asset: FontAsset): Family => ({
  family: nameOfFile(asset),
  source: "asset",
  assetId: asset.id,
  kind: null,
  weights: [400, 700],
  fallback: "sans-serif",
});

export interface FontGroup {
  id: "used" | "recent" | "own" | "paired" | "all";
  label: string;
  families: Family[];
}

const same = (a: Pick<Family, "family" | "source">, b: Pick<Family, "family" | "source">) =>
  a.family === b.family && a.source === b.source;

/** Everything to choose from, what is closest to the design first. No family appears twice. */
export function fontGroups(
  doc: RuneDocument,
  recent: readonly string[],
  search: string,
  kind: FontKind | null,
): FontGroup[] {
  const used = Object.values(doc.dna.font).map(
    (f): Family => ({
      ...f,
      kind: byName.get(`${f.source}:${f.family}`)?.kind ?? null,
      weights: weightsOf(f),
    }),
  );
  const own = Object.values(doc.assets)
    .filter((a): a is FontAsset => a.kind === "font")
    .map(familyOfAsset);
  const seen: Family[] = [];
  const words = search.trim().toLowerCase();
  const fresh = (list: readonly Family[]) =>
    list.filter((f) => {
      if (seen.some((s) => same(s, f))) return false;
      if (words && !f.family.toLowerCase().includes(words)) return false;
      if (kind && f.kind !== kind) return false;
      seen.push(f);
      return true;
    });
  const groups: FontGroup[] = [
    { id: "used", label: "In this design", families: fresh(used) },
    {
      id: "recent",
      label: "Recent",
      families: fresh(recent.flatMap((name) => byName.get(name) ?? [])),
    },
    { id: "own", label: "Uploaded", families: fresh(own) },
    { id: "paired", label: "From the presets", families: fresh(PAIRED) },
    { id: "all", label: "All", families: fresh(FAMILIES) },
  ];
  return groups.filter((g) => g.families.length > 0);
}

/** The font token for a family, made when the design does not have it yet. */
export function fontFor(
  dna: VisualDNA,
  family: Family,
): { ref: { token: string }; key: string; ops: Operation[] } {
  const found = Object.entries(dna.font).find(([, f]) => same(f, family));
  if (found) return { key: found[0], ref: { token: `font.${found[0]}` }, ops: [] };
  const key = uniqueKey(dna.font, family.family.toLowerCase());
  const usual = family.weights.filter((w) => [400, 500, 600, 700].includes(w));
  const { kind: _kind, weights, ...rest } = family;
  const value: FontToken = { ...rest, weights: usual.length > 0 ? usual : [...weights] };
  return {
    key,
    ref: { token: `font.${key}` },
    ops: [{ type: "token.upsert", params: { group: "font", key, value } }],
  };
}

/** Loads a weight the design's font has but does not use yet. */
export function weightOps(
  dna: VisualDNA,
  fontKey: string | undefined,
  weight: number,
): Operation[] {
  const font = fontKey === undefined ? undefined : dna.font[fontKey];
  if (!fontKey || !font || font.weights.includes(weight) || !weightsOf(font).includes(weight)) {
    return [];
  }
  const weights = [...font.weights, weight].sort((a, b) => a - b);
  return [
    { type: "token.upsert", params: { group: "font", key: fontKey, value: { ...font, weights } } },
  ];
}

// ── recent ────────────────────────────────────────────────────────────────────

const RECENT = "rune.fonts.recent";
export function recentFonts(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(list) ? list.filter((n): n is string => byName.has(String(n))) : [];
  } catch {
    return [];
  }
}
export function rememberFont(family: Family): void {
  const name = `${family.source}:${family.family}`;
  if (!byName.has(name)) return;
  try {
    const list = [name, ...recentFonts().filter((n) => n !== name)].slice(0, 6);
    localStorage.setItem(RECENT, JSON.stringify(list));
  } catch {
    // Private windows may refuse storage; the list is only a convenience.
  }
}

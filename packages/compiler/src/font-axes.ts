/** The axes of variable fonts: which families have them, and which ones a design uses. */
import type { FontAxes, RuneDocument, RuneNode, StyleProps } from "@rune/document";

export interface FontAxis {
  /** Its four letters, such as `wdth`. */
  tag: string;
  min: number;
  max: number;
  usual: number;
}

/**
 * Google families with their axes: least, most and usual value. A wrong one makes Google answer a
 * whole stylesheet with an error, so every entry was checked against the service. The axes stand in
 * the order an address must have them in.
 */
const GOOGLE =
  "Alegreya:wght 400 900 400|Aleo:wght 100 900 400|Archivo:wdth 62 125 100;wght 100 900 400|Arimo:wght 400 700 400|Baskervville:wght 400 700 400|Bitter:wght 100 900 400|Bodoni Moda:opsz 6 96 11;wght 400 900 400|Bricolage Grotesque:opsz 12 96 14;wdth 75 100 100;wght 200 800 400|Cabin:wdth 75 100 100;wght 400 700 400|Caveat:wght 400 700 400|Cinzel:wght 400 900 400|Comfortaa:wght 300 700 400|Cormorant:wght 300 700 400|Cormorant Garamond:wght 300 700 400|Cormorant Infant:wght 300 700 400|Crimson Pro:wght 200 900 400|DM Sans:opsz 9 40 14;wght 100 1000 400|Dancing Script:wght 400 700 400|Domine:wght 400 700 400|Dosis:wght 200 800 400|EB Garamond:wght 400 800 400|Epilogue:wght 100 900 400|Exo 2:wght 100 900 400|Faustina:wght 300 800 400|Figtree:wght 300 900 400|Fira Code:wght 300 700 400|Fraunces:opsz 9 144 14;wght 100 900 400;SOFT 0 100 0;WONK 0 1 0|Fredoka:wdth 75 125 100;wght 300 700 400|Gabarito:wght 400 900 400|Google Sans:opsz 17 18 18;wght 400 700 400;GRAD -50 200 0|Google Sans Code:wght 300 800 400;MONO 0 1 1|Google Sans Flex:opsz 1 144 18;slnt -10 0 0;wdth 25 151 100;wght 1 1000 400;ROND 0 100 0|Hanken Grotesk:wght 100 900 400|IBM Plex Sans:wdth 75 100 100;wght 100 700 400|Inconsolata:wdth 50 200 100;wght 200 900 400|Instrument Sans:wdth 75 100 100;wght 400 700 400|Inter:opsz 14 32 14;wght 100 900 400|Inter Tight:wght 100 900 400|JetBrains Mono:wght 100 800 400|Josefin Sans:wght 100 700 400|Jost:wght 100 900 400|Karla:wght 200 800 400|Lexend:wght 100 900 400|Libre Baskerville:wght 400 700 400|Libre Franklin:wght 100 900 400|Literata:opsz 7 72 14;wght 200 900 400|Lora:wght 400 700 400|Manrope:wght 200 800 400|Martian Mono:wdth 75 112.5 100;wght 100 800 400|Maven Pro:wght 400 900 400|Merriweather:opsz 18 144 18;wdth 87 112 100;wght 300 900 400|Merriweather Sans:wght 300 800 400|Montserrat:wght 100 900 400|Mulish:wght 200 1000 400|Newsreader:opsz 6 72 16;wght 200 800 400|Nunito:wght 200 1000 400|Nunito Sans:opsz 6 12 12;wdth 75 125 100;wght 200 1000 400;YTLC 440 540 500|Onest:wght 100 900 400|Open Sans:wdth 75 100 100;wght 300 800 400|Orbitron:wght 400 900 400|Oswald:wght 200 700 400|Outfit:wght 100 900 400|Overpass:wght 100 900 400|Oxanium:wght 200 800 400|Pixelify Sans:wght 400 700 400|Playfair:opsz 5 1200 14;wdth 87.5 112.5 100;wght 300 900 400|Playfair Display:wght 400 900 400|Plus Jakarta Sans:wght 200 800 400|Public Sans:wght 100 900 400|Quicksand:wght 300 700 400|Raleway:wght 100 900 400|Red Hat Display:wght 300 900 400|Roboto:wdth 75 100 100;wght 100 900 400|Roboto Condensed:wght 100 900 400|Roboto Flex:opsz 8 144 14;slnt -10 0 0;wdth 25 151 100;wght 100 1000 400;GRAD -200 150 0;XOPQ 27 175 96;XTRA 323 603 468;YOPQ 25 135 79;YTAS 649 854 750;YTDE -305 -98 -203;YTFI 560 788 738;YTLC 416 570 514;YTUC 528 760 712|Roboto Mono:wght 100 700 400|Roboto Serif:opsz 8 144 14;wdth 50 150 100;wght 100 900 400;GRAD -50 100 0|Roboto Slab:wght 100 900 400|Rubik:wght 300 900 400|Saira:wdth 50 125 100;wght 100 900 400|Schibsted Grotesk:wght 400 900 400|Smooch Sans:wght 100 900 400|Sora:wght 100 800 400|Source Code Pro:wght 200 900 400|Source Sans 3:wght 200 900 400|Source Serif 4:opsz 8 60 14;wght 200 900 400|Space Grotesk:wght 300 700 400|Syne:wght 400 800 400|Unbounded:wght 200 900 400|Urbanist:wght 100 900 400|Vollkorn:wght 400 900 400|Work Sans:wght 100 900 400";

const AXES = new Map(
  GOOGLE.split("|").map((entry) => {
    const [family = "", axes = ""] = entry.split(":");
    return [
      family,
      axes.split(";").map((axis): FontAxis => {
        const [tag = "", min, max, usual] = axis.split(" ");
        return { tag, min: Number(min), max: Number(max), usual: Number(usual) };
      }),
    ] as const;
  }),
);

/** The axes of a Google family; empty when it is not variable. */
export const googleAxes = (family: string): readonly FontAxis[] => AXES.get(family) ?? [];

/** The weight of the usual hundreds that is closest. */
export const nearestHundred = (n: number): number =>
  Math.min(900, Math.max(100, Math.round(n / 100) * 100));

/**
 * The weight of a text. An exact one on the `wght` axis refines the hundred it is closest to: once
 * another weight is chosen, that one counts.
 */
export function weightOf(s: Pick<StyleProps, "fontWeight" | "fontAxes">): number | undefined {
  const exact = s.fontAxes?.wght;
  return typeof exact === "number" &&
    (s.fontWeight === undefined || nearestHundred(exact) === s.fontWeight)
    ? Math.min(1000, Math.max(1, exact))
    : s.fontWeight;
}

/** `font-variation-settings`, without the weight: words of a text can have one of their own. */
export function axisSettings(axes: FontAxes | undefined): string | null {
  if (typeof axes !== "object" || axes === null) return null;
  const parts = Object.entries(axes).flatMap(([tag, value]) =>
    tag !== "wght" && /^[A-Za-z][A-Za-z0-9]{3}$/.test(tag) && Number.isFinite(value)
      ? [`"${tag}" ${value}`]
      : [],
  );
  return parts.length > 0 ? parts.sort().join(",") : null;
}

const found = new WeakMap<RuneNode, readonly string[]>();
function axesOfNode(node: RuneNode): readonly string[] {
  let axes = found.get(node);
  if (!axes) {
    axes = Object.values(node.style).flatMap((s) => Object.keys(s?.fontAxes ?? {}));
    found.set(node, axes);
  }
  return axes;
}

/** The axes the texts of a design use, such as `opsz,wght`. Empty when they use none. */
export function usedAxes(doc: Pick<RuneDocument, "nodes">): string {
  const used = new Set<string>();
  for (const node of Object.values(doc.nodes)) for (const tag of axesOfNode(node)) used.add(tag);
  return [...used].sort().join(",");
}

/** What to ask Google for: the weights of a family, with the axes that are used and that it has. */
export function googleFamily(family: string, weights: readonly number[], used = ""): string {
  const wanted = new Set(used.split(","));
  const axes = googleAxes(family);
  const name = `family=${family.replaceAll(" ", "+")}`;
  if (!axes.some((a) => wanted.has(a.tag))) {
    return `${name}:wght@${[...new Set(weights)].sort((a, b) => a - b).join(";")}`;
  }
  // One file holds every weight then, so the whole range costs no more than one of them.
  const asked = axes.filter((a) => a.tag === "wght" || wanted.has(a.tag));
  const ranges = asked.map((a) => `${a.min}..${a.max}`);
  return `${name}:${asked.map((a) => a.tag).join(",")}@${ranges.join(",")}`;
}

/** Finds a font for each one a file names: the same, one of the same widths, or one of its kind. */
import type { Operation, VisualDNA } from "@rune/document";
import {
  estimate,
  every,
  type FontChoice,
  type ImportedPage,
  isMono,
  isSerif,
  readFontName,
  type TextPart,
} from "@rune/import";
import { uniqueKey } from "../editor/dna/dna-model.ts";
import { fontsHref } from "../editor/dna/fonts-loader.ts";
import { FAMILIES, type Family, type FontToken, nearestWeight } from "../editor/text/fonts.ts";
import { fontSource } from "../features/fonts.ts";

/** Fonts offered here that are as wide as a common one, or as near as there is. */
const STANDS_IN: Record<string, string> = {
  arial: "Arimo",
  helvetica: "Arimo",
  helveticaneue: "Arimo",
  nimbussans: "Arimo",
  liberationsans: "Arimo",
  timesnewroman: "Tinos",
  times: "Tinos",
  nimbusroman: "Tinos",
  liberationserif: "Tinos",
  couriernew: "Courier Prime",
  courier: "Courier Prime",
  myriad: "PT Sans",
  myriadpro: "PT Sans",
  minion: "Crimson Text",
  minionpro: "Crimson Text",
  futura: "Jost",
  gillsans: "Cabin",
  segoeui: "Open Sans",
  calibri: "Lato",
  sfpro: "Inter",
  sfprodisplay: "Inter",
  sfprotext: "Inter",
  garamond: "EB Garamond",
  adobegaramondpro: "EB Garamond",
  baskerville: "Libre Baskerville",
  sourcesanspro: "Source Sans 3",
  sourceserifpro: "Source Serif 4",
};
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
const offered = new Map<string, Family>();
for (const f of FAMILIES) {
  const key = plain(f.family);
  // One that comes with the system is only there on some devices.
  if (f.source === "google" || !offered.has(key)) offered.set(key, f);
}
const NAME = /^[A-Za-z0-9][A-Za-z0-9 -]{0,79}$/;
const GENERIC = new Set(["serif", "sansserif", "monospace", "cursive", "fantasy", "systemui"]);

/** The names a file gives, the most wanted first, without the words for the kinds. */
export const namesIn = (family: string): string[] =>
  family
    .split(",")
    .map((name) => name.trim().replace(/^["']|["']$/g, ""))
    .filter((name) => name && !GENERIC.has(plain(name)));

export function familyFor(
  part: Pick<TextPart, "family" | "hint">,
  installed: (family: string) => boolean,
): { family: Family; exact: boolean } {
  const names = namesIn(part.family);
  const kind = isMono(part) ? "mono" : isSerif(part) ? "serif" : "sans";
  for (const raw of names) {
    for (const name of new Set([raw, readFontName(raw).family])) {
      const known = offered.get(plain(name));
      if (known && (known.source === "google" || installed(known.family))) {
        return { family: known, exact: true };
      }
      if (NAME.test(name) && installed(name)) {
        return {
          exact: true,
          family: {
            family: name,
            source: "system",
            kind,
            weights: [400, 700],
            fallback: kind === "mono" ? "monospace" : kind === "serif" ? "serif" : "sans-serif",
          },
        };
      }
    }
  }
  const twin = names
    .map((name) => STANDS_IN[plain(name)] ?? STANDS_IN[plain(readFontName(name).family)])
    .find(Boolean);
  const fallback = kind === "mono" ? "Courier Prime" : kind === "serif" ? "Tinos" : "Arimo";
  return { family: offered.get(plain(twin ?? fallback)) as Family, exact: names.length === 0 };
}

const PROBE = "mmmwwwiiillWQ@0123456789";
type Pen = CanvasRenderingContext2D;
const pen = (): Pen | null => document.createElement("canvas").getContext("2d");

/** Whether a font is on this device, by measuring. */
export const installed = () => {
  const ctx = pen();
  return (family: string) => has(ctx, family);
};

function has(ctx: Pen | null, family: string): boolean {
  if (!ctx) return false;
  const width = (font: string) => {
    ctx.font = `72px ${font}`;
    return ctx.measureText(PROBE).width;
  };
  return ["serif", "monospace"].some((f) => width(`"${family}", ${f}`) !== width(f));
}

/** Loads what will be measured. Without a connection the widths are estimated instead. */
async function load(fonts: { family: string; weights: number[] }[]): Promise<void> {
  const href = fontSource(fontsHref(fonts));
  if (!href) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  const there = new Promise((done) => {
    link.onload = link.onerror = done;
  });
  link.href = href;
  document.head.append(link);
  const late = new Promise((done) => setTimeout(done, 6000));
  await Promise.race([
    late,
    there.then(() =>
      Promise.allSettled(
        fonts.flatMap(({ family, weights }) =>
          weights.map((w) => document.fonts.load(`${w} 32px "${family}"`, "Aag")),
        ),
      ),
    ),
  ]);
}

export interface Fonts {
  font(part: TextPart): FontChoice;
  ops: Operation[];
  /** `Helvetica Neue became Arimo` */
  notes: string[];
}

export async function chooseFonts(pages: readonly ImportedPage[], dna: VisualDNA): Promise<Fonts> {
  const texts = pages
    .flatMap((p) => every(p.parts))
    .filter((p): p is TextPart => p.kind === "text");
  const ctx = pen();
  const found = new Map<string, { family: Family; exact: boolean; weights: Set<number> }>();
  const known = new Map<string, boolean>();
  const installed = (family: string) => {
    let is = known.get(family);
    if (is === undefined) {
      is = has(ctx, family);
      known.set(family, is);
    }
    return is;
  };
  const keyOf = (part: TextPart) => `${part.family}|${part.hint?.serif}|${part.hint?.mono}`;
  for (const part of texts) {
    let entry = found.get(keyOf(part));
    if (!entry) {
      entry = { ...familyFor(part, installed), weights: new Set() };
      found.set(keyOf(part), entry);
    }
    for (const w of [part.weight, ...part.runs.map((r) => r.weight ?? part.weight)]) {
      entry.weights.add(nearestWeight(entry.family.weights, w));
    }
  }

  // Two names of the file can lead to one font.
  const wanted = new Map<string, { family: Family; weights: Set<number> }>();
  for (const { family, weights } of found.values()) {
    const key = `${family.source}:${family.family}`;
    const one = wanted.get(key) ?? { family, weights: new Set<number>() };
    for (const w of weights) one.weights.add(w);
    wanted.set(key, one);
  }
  const tokens = { ...dna.font };
  const ops: Operation[] = [];
  const tokenOf = new Map<string, string>();
  for (const [id, { family, weights }] of wanted) {
    const there = Object.entries(tokens).find(
      ([, f]) => f.family === family.family && f.source === family.source,
    );
    const key = there?.[0] ?? uniqueKey(tokens, family.family.toLowerCase());
    tokenOf.set(id, key);
    const all = [...new Set([...(there?.[1].weights ?? []), ...weights])].sort((a, b) => a - b);
    if (there && all.length === there[1].weights.length) continue;
    const { kind: _, weights: _w, ...rest } = family;
    const value: FontToken = { ...(there?.[1] ?? rest), weights: all };
    tokens[key] = value;
    ops.push({ type: "token.upsert", params: { group: "font", key, value } });
  }
  await load(
    [...wanted.values()]
      .filter((w) => w.family.source === "google")
      .map((w) => ({ family: w.family.family, weights: [...w.weights].sort((a, b) => a - b) })),
  );

  const choices = new Map<string, FontChoice>();
  for (const [key, { family }] of found) {
    const id = `${family.source}:${family.family}`;
    const here = has(ctx, family.family);
    const css = `"${family.family}", ${family.fallback}`;
    let [ascent, descent] = [0.92, 0.24];
    if (ctx && here) {
      ctx.font = `100px ${css}`;
      const m = ctx.measureText("x");
      ascent = m.fontBoundingBoxAscent / 100;
      descent = m.fontBoundingBoxDescent / 100;
    }
    choices.set(key, {
      token: `font.${tokenOf.get(id)}`,
      ascent,
      descent,
      weights: family.weights,
      width(text, { size, weight, italic }) {
        if (!ctx || !here) return estimate(text, { family: family.family, size, weight, italic });
        ctx.font = `${italic ? "italic " : ""}${weight} 100px ${css}`;
        return (ctx.measureText(text).width * size) / 100;
      },
    });
  }
  const notes = [...found]
    .filter(([, f]) => !f.exact)
    .map(([key, f]) => {
      const name = namesIn(key.split("|")[0] as string)[0] ?? "";
      return `${readFontName(name).family || "A font without a name"} became ${f.family.family}`;
    });
  return {
    font: (part) => choices.get(keyOf(part)) as FontChoice,
    ops,
    notes: [...new Set(notes)],
  };
}

/** Type that sits well: line height, letter spacing and weight that belong to a size. */
import type { StyleProps, VisualDNA } from "@rune/document";
import { nearestWeight, weightsOf } from "./fonts.ts";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number, digits: number) => Number(n.toFixed(digits));

/** Large letters need less room between lines and between themselves. */
export function balanced(size: number): { lineHeight: number; letterSpacing: number } {
  const t = clamp((Math.log2(size) - 4) / 2.6, 0, 1); // 16 px → 0, about 97 px → 1
  return { lineHeight: 1.55 - 0.52 * t, letterSpacing: size < 13 ? 0.01 : -0.028 * t };
}

const SPREAD = 0.28;
/** How far line height and letter spacing move, and the weight that answers them. */
const TRACK = 0.05;
const WEIGHT = 100;

/** 0 tight, 50 balanced, 100 airy: read from the line height alone. */
export function airOf(size: number, lineHeight: number): number {
  const ideal = balanced(size).lineHeight;
  return Math.round(clamp(50 + ((lineHeight / ideal - 1) / SPREAD) * 50, 0, 100));
}

/** Tight lines hold together with heavier letters, airy ones with lighter letters. */
export function withAir(
  now: { size: number; lineHeight: number; weight: number },
  air: number,
  weights: readonly number[],
): { lineHeight: number; letterSpacing: number; fontWeight: number } {
  const ideal = balanced(now.size);
  const t = (air - 50) / 50;
  const was = (airOf(now.size, now.lineHeight) - 50) / 50;
  const middle = now.weight + Math.round(was) * WEIGHT;
  return {
    lineHeight: round(clamp(ideal.lineHeight * (1 + t * SPREAD), 0.5, 4), 2),
    letterSpacing: round(ideal.letterSpacing + t * TRACK, 3),
    fontWeight: nearestWeight(weights, middle - Math.round(t) * WEIGHT),
  };
}

export interface TypeLook {
  id: string;
  label: string;
  font: string;
  look: StyleProps;
}

/** The design's font for large words and the one for reading. */
export function pairOf(dna: VisualDNA): { display: string; body: string } | null {
  const styles = Object.values(dna.text)
    .filter((t) => dna.font[t.font])
    .sort((a, b) => b.size - a.size);
  const fallback = Object.keys(dna.font)[0];
  if (!fallback) return null;
  const body = dna.text.body?.font ?? styles.at(-1)?.font ?? fallback;
  return { display: styles[0]?.font ?? body, body: dna.font[body] ? body : fallback };
}

/** Complete looks from the design's own pairing. They keep the size of the text. */
export function looksFor(dna: VisualDNA, size: number): TypeLook[] {
  const pair = pairOf(dna);
  if (!pair) return [];
  const make = (
    id: string,
    label: string,
    font: string,
    weight: number,
    air: number,
    extra: StyleProps = {},
  ): TypeLook => {
    const weights = weightsOf(dna.font[font]);
    const { lineHeight, letterSpacing } = withAir({ size, lineHeight: 1, weight }, air, weights);
    return {
      id,
      label,
      font,
      look: {
        fontFamily: { token: `font.${font}` },
        fontWeight: nearestWeight(weights, weight),
        lineHeight,
        letterSpacing,
        textTransform: "none",
        fontCaps: "normal",
        fontStyle: "normal",
        ...extra,
      },
    };
  };
  return [
    make("headline", "Headline", pair.display, 700, 40),
    make("reading", "Reading", pair.body, 400, 56),
    make("poster", "Poster", pair.display, 900, 8),
    make("soft", "Soft", pair.display, 300, 62),
    make("label", "Label", pair.body, 600, 50, {
      textTransform: "uppercase",
      letterSpacing: 0.08,
    }),
    make("aside", "Aside", pair.body, 400, 60, { fontStyle: "italic" }),
  ];
}

/** Whether the element already wears a look. */
export const wears = (look: StyleProps, value: (key: keyof StyleProps) => unknown): boolean =>
  Object.entries(look).every(([key, v]) => {
    const now = value(key as keyof StyleProps);
    return JSON.stringify(now ?? "") === JSON.stringify(v);
  });

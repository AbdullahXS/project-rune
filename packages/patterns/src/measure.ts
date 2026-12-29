/** Widths of words from the advance widths of the bundled fonts, without drawing anything. */
import { WIDTHS } from "@rune/presets/widths";

/** Width of one line in em. */
export function lineWidth(words: string, family: string, weight = 700, ls = 0): number {
  const table = WIDTHS[family];
  // The table holds two weights, 400 and 700; between and beyond them the widths go on evenly.
  const lean = Math.max(-0.7, Math.min(1.7, (weight - 400) / 300));
  let em = 0;
  // The heaviest cut of this family is drawn much wider than its bold; it has a table of its own.
  const black = family === "Archivo" && weight > 700 ? WIDTHS["Archivo Black"]?.[0] : undefined;
  for (const letter of words) {
    const i = letter.charCodeAt(0) - 32;
    const a = table?.[0][i] ?? 620;
    const b = table?.[1][i] ?? 640;
    const wide = black?.[i];
    const width =
      wide === undefined ? a + (b - a) * lean : b + (wide - b) * Math.min(1, (weight - 700) / 200);
    em += width / 1000 + ls;
  }
  return em;
}

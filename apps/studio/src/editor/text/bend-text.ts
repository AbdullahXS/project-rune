/**
 * Words along an arc or a circle. They are kept as a drawing, so every export shows them, together
 * with what it was made of, so that the words, their bend and their look can be changed.
 */
import type { VectorAsset } from "@rune/document";
import type { FontBook, Item, Shaped } from "@rune/print";
import type { Box } from "../export/layout.ts";
import { type BentText, bentRecipe } from "./bent.ts";
import { type Matrix, outlineAsset } from "./outline-text.ts";

const FROM_RIGHT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Where a letter goes whose middle was `x` from the middle of a line that bends over `length`. */
function placed(x: number, middle: number, length: number, bend: number): Matrix {
  const turn = (bend / 100) * 2 * Math.PI;
  if (Math.abs(turn) < 0.001) return [1, 0, 0, 1, 0, 0];
  const radius = length / turn;
  const angle = (x - middle) / radius;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const to = [middle + radius * sin, radius * (1 - cos)] as const;
  return [cos, sin, -sin, cos, to[0] - cos * x, to[1] - sin * x];
}

function lettersOf(runs: readonly Shaped[], width: number, text: BentText): Item[] {
  // Right to left the runs lie in another order than they are read.
  const starts = [...new Set(runs.flatMap((run) => run.glyphs.map((g) => g.x)))].sort(
    (a, b) => a - b,
  );
  // At the end of a circle the last letter must not touch the first.
  const length = width + (text.size * Math.abs(text.bend)) / 400;
  // A colour of the design takes the place of black afterwards.
  const hex = typeof text.colour === "string" ? text.colour : "#000000";
  const part = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16) / 255;
  const colour = { r: part(1), g: part(3), b: part(5), a: 1 };
  return runs.flatMap(({ font, glyphs, skew, bolder }) =>
    glyphs.map((glyph): Item => {
      const end = starts[starts.indexOf(glyph.x) + 1] ?? width;
      return {
        type: "group",
        matrix: placed((glyph.x + end) / 2, width / 2, length, text.bend),
        items: [
          {
            type: "text",
            ...{ font, size: text.size, colour, glyphs: [glyph], skew },
            ...(bolder && { stroke: { colour, width: bolder } }),
          },
        ],
      };
    }),
  );
}

/** The frame that holds all letters. */
function boxOf(items: readonly Item[], book: FontBook): Box | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const group of items) {
    if (group.type !== "group" || !group.matrix) continue;
    const [a, b, c, d, e, f] = group.matrix;
    for (const item of group.items) {
      if (item.type !== "text") continue;
      const edge = (item.stroke?.width ?? 0) / 2;
      for (const [, ...v] of book.outlines(item, item.size).flat()) {
        for (let i = 0; i + 1 < v.length; i += 2) {
          // Leans as it is drawn, see outlineAsset. The line of the letters is at 0.
          const [x, y] = [v[i]! - (item.skew ?? 0) * v[i + 1]!, v[i + 1]!];
          const [px, py] = [a * x + c * y + e, b * x + d * y + f];
          left = Math.min(left, px - edge);
          right = Math.max(right, px + edge);
          top = Math.min(top, py - edge);
          bottom = Math.max(bottom, py + edge);
        }
      }
    }
  }
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : null;
}

/** The drawing, or why there is none. `family` is the name of the font. */
export function bentAsset(
  text: BentText,
  book: FontBook,
  family: string,
): { asset: VectorAsset } | { reason: string } {
  const { words, size, weight, italic, spacing } = text;
  if (FROM_RIGHT.test(words)) {
    return { reason: "Words written from right to left cannot be set on a curve yet." };
  }
  const line = book.shape(words, 0, 0, {
    ...{ families: [family], italic, size, weight },
    ...(spacing && { letterSpacing: spacing }),
  });
  if (!line) return { reason: `The font "${family}" has no shapes for some of these letters.` };
  const items = lettersOf(line.runs, line.width, text);
  const box = boxOf(items, book);
  if (!box) return { reason: "There are no letters to bend." };
  const brand = typeof text.colour === "string" ? undefined : text.colour;
  const made = outlineAsset(items, book, box, words, brand);
  return "reason" in made ? made : { asset: { ...made.asset, recipe: bentRecipe(text) } };
}

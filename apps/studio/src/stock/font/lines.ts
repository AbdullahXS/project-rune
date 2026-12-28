/**
 * How far another font would move the lines of a text. Only advance widths are used, for the font
 * that is missing and for each substitute alike, so that the two are measured the same way: each
 * text is broken into lines with both and the breaks are compared.
 */

/** Advance widths of the printable ASCII characters (32 to 126), in thousandths of the size. */
export type Widths = readonly number[];

export interface Block {
  text: string;
  /** The room the lines have, in CSS pixels. */
  width: number;
  size: number;
  spacing: number;
}

const FIRST = 32;
export const COUNT = 95;
/** Lower-case letters: what a character outside ASCII is taken to be as wide as. */
const usual = (widths: Widths) => widths.slice(65, 91).reduce((a, b) => a + b, 0) / 26;

export function widthOf(text: string, widths: Widths, size: number, spacing: number): number {
  const other = usual(widths);
  let sum = 0;
  let count = 0;
  for (const char of text) {
    const at = char.codePointAt(0)! - FIRST;
    sum += at >= 0 && at < COUNT ? widths[at]! : other;
    count++;
  }
  return (sum * size) / 1000 + count * spacing;
}

/** Greedy line breaking at spaces, as browsers break; a long word has a line of its own. */
export function wrap(block: Block, widths: Widths): string[] {
  const lines: string[] = [];
  for (const paragraph of block.text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && widthOf(longer, widths, block.size, block.spacing) > block.width + 0.5) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    lines.push(line);
  }
  return lines;
}

export interface Movement {
  /** Lines that would read differently. */
  moved: number;
  /** How different the widths of the texts are, 0 for the same. */
  stretch: number;
}

export function movement(blocks: readonly Block[], from: Widths, to: Widths): Movement {
  let moved = 0;
  let stretch = 0;
  let weight = 0;
  for (const block of blocks) {
    const before = wrap(block, from);
    const after = wrap(block, to);
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      if (before[i] !== after[i]) moved++;
    }
    const a = widthOf(block.text, from, block.size, 0);
    const b = widthOf(block.text, to, block.size, 0);
    if (a > 0) {
      stretch += Math.abs(b - a);
      weight += a;
    }
  }
  return { moved, stretch: weight ? stretch / weight : 0 };
}

/** Least movement first: fewest changed lines, then the closest widths. */
export function closest<T extends { widths: Widths }>(
  blocks: readonly Block[],
  reference: Widths,
  candidates: readonly T[],
): (T & Movement)[] {
  return candidates
    .map((c) => ({ ...c, ...movement(blocks, reference, c.widths) }))
    .sort((a, b) => a.moved - b.moved || a.stretch - b.stretch);
}

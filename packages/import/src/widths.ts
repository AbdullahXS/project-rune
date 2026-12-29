/** How wide letters are, near enough, for files that do not say it and places without a canvas. */
export interface Face {
  family: string;
  size: number;
  weight: number;
  italic: boolean;
  hint?: { serif?: boolean; mono?: boolean } | undefined;
}
export type Measure = (text: string, face: Face) => number;

// Advance widths of the characters 32 to 126 in thousandths, of the two commonest designs.
const SANS =
  "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584"
    .split(" ")
    .map(Number);
const SERIF =
  "250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541"
    .split(" ")
    .map(Number);

export const isSerif = ({ family, hint }: Pick<Face, "family" | "hint">): boolean =>
  /serif|times|georgia|garamond|baskerville|caslon|bodoni|didot|palatino|cambria|minion|roman|book antiqua|playfair|merriweather|lora\b/i.test(
    family.replace(/sans[\s-]?serif/gi, ""),
  ) || Boolean(hint?.serif && !/sans|arial|helvet/i.test(family));
export const isMono = ({ family, hint }: Pick<Face, "family" | "hint">): boolean =>
  /mono|courier|consol|menlo|typewriter|\bcode\b/i.test(family) || Boolean(hint?.mono);

export const estimate: Measure = (text, face) => {
  const mono = isMono(face);
  const table = isSerif(face) ? SERIF : SANS;
  let sum = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (mono) sum += 600;
    else if (code >= 32 && code < 127) sum += table[code - 32] as number;
    // Signs that are as wide as they are high.
    else if (code >= 0x2e80) sum += 1000;
    else sum += code >= 0x300 && code < 0x370 ? 0 : 540;
  }
  return (sum / 1000) * face.size * (!mono && face.weight >= 600 ? 1.06 : 1);
};

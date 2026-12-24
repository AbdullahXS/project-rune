/** Geometric letters drawn as lines on a 4 by 6 grid, for monograms and seals. */
import { n } from "./draw.ts";

const L: Record<string, string> = {
  A: "M0 6L2 0L4 6M.8 4H3.2",
  B: "M0 0V6H2.5C4.5 6 4.5 3 2.5 3H0M0 0H2.3C4.2 0 4.2 3 2.3 3",
  C: "M4 1C3.5.3 2.8 0 2.2 0C-.7 0 -.7 6 2.2 6C2.8 6 3.5 5.7 4 5",
  D: "M0 0V6H1.5C5 6 5 0 1.5 0Z",
  E: "M4 0H0V6H4M0 3H3",
  F: "M4 0H0V6M0 3H3",
  G: "M4 1C3.5.3 2.8 0 2.2 0C-.7 0 -.7 6 2.2 6C3 6 4 5.5 4 4.5V3.2H2.4",
  H: "M0 0V6M4 0V6M0 3H4",
  I: "M2 0V6M.8 0H3.2M.8 6H3.2",
  J: "M3.5 0V4C3.5 6.7 .3 6.7 .3 4.3",
  K: "M0 0V6M4 0L0 3.6M1.4 2.6L4 6",
  L: "M0 0V6H4",
  M: "M0 6V0L2 3L4 0V6",
  N: "M0 6V0L4 6V0",
  O: "M2 0C-.7 0 -.7 6 2 6C4.7 6 4.7 0 2 0Z",
  P: "M0 6V0H2.5C4.5 0 4.5 3.2 2.5 3.2H0",
  Q: "M2 0C-.7 0 -.7 6 2 6C4.7 6 4.7 0 2 0ZM2.5 4.5L4 6",
  R: "M0 6V0H2.5C4.5 0 4.5 3.2 2.5 3.2H0M2.2 3.2L4 6",
  S: "M3.8.9C3-.3.2-.2.2 1.6C.2 3.4 3.8 2.6 3.8 4.4C3.8 6.3.9 6.3 0 5.1",
  T: "M0 0H4M2 0V6",
  U: "M0 0V4C0 6.7 4 6.7 4 4V0",
  V: "M0 0L2 6L4 0",
  W: "M0 0L1 6L2 2L3 6L4 0",
  X: "M0 0L4 6M4 0L0 6",
  Y: "M0 0L2 3L4 0M2 3V6",
  Z: "M0 0H4L0 6H4",
  "0": "M2 0C-.7 0 -.7 6 2 6C4.7 6 4.7 0 2 0ZM.8 4.5L3.2 1.5",
  "1": "M.8 1.2L2.2 0V6M.8 6H3.6",
  "2": "M.3 1.3C1-.6 3.8-.3 3.8 1.6C3.8 3 1.5 4 .2 6H4",
  "3": "M.3.8C1.5-.5 3.8-.1 3.8 1.5C3.8 2.6 2.8 3 1.6 3C2.8 3 4 3.4 4 4.5C4 6.3 1.3 6.4 0 5.2",
  "4": "M3 6V0L0 4.2H4",
  "5": "M3.7 0H.6L.3 2.8C1.5 2 4 2.2 4 4.2C4 6.3 1.2 6.5 0 5.2",
  "6": "M3.4.3C1 .6 0 2.6 0 4C0 6.7 4 6.7 4 4.2C4 2.4 1.2 2 .1 3.6",
  "7": "M0 0H4L1.5 6",
  "8": "M2 0C-.3 0 -.3 3 2 3C4.3 3 4.3 0 2 0ZM2 3C-.7 3 -.7 6 2 6C4.7 6 4.7 3 2 3Z",
  "9": "M.6 5.7C3 5.4 4 3.4 4 2C4-.7 0-.7 0 1.8C0 3.6 2.8 4 3.9 2.4",
};

export const LETTER_W = 4;
export const LETTER_H = 6;

/** Letters and digits of `value` that can be drawn, upper case. */
export const drawable = (value: string, max = 3) =>
  [...value.toUpperCase()].filter((c) => c in L).slice(0, max);

/** One letter as path data with its top left at x, y and `size` high. Unknown letters are empty. */
export function letter(char: string, x: number, y: number, size: number): string {
  const d = L[char];
  if (!d) return "";
  const s = size / LETTER_H;
  // Every command used here takes x,y pairs, except H (x) and V (y).
  return d.replace(/([MLCHVZ])([^MLCHVZ]*)/g, (_, cmd: string, rest: string) => {
    const values = (rest.match(/-?(?:\d*\.\d+|\d+)/g) ?? []).map(Number);
    const out = values.map((v, i) => {
      const vertical = cmd === "V" || (cmd !== "H" && i % 2 === 1);
      return n((vertical ? y : x) + v * s);
    });
    return cmd + out.join(" ");
  });
}

/** Letters side by side, centred on cx, cy. */
export function word(chars: readonly string[], cx: number, cy: number, size: number): string {
  const s = size / LETTER_H;
  const step = (LETTER_W + 1.6) * s;
  const width = chars.length * step - 1.6 * s;
  return chars.map((c, i) => letter(c, cx - width / 2 + i * step, cy - size / 2, size)).join("");
}

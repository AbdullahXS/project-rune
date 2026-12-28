/**
 * Rune's own single-line lettering for technical drawings: upright, evenly wide figures, in the
 * proportions of ISO 3098 type B (small letters 7/10, lines 1/10 of the height). Being plain lines
 * it needs no font file, prints at any size and looks the same in every output.
 *
 * M L Q C as in SVG but with y upwards and capitals 10 high. `E cx cy rx ry from to` is a part of an
 * ellipse in degrees, `e` the same joined to the line before it.
 */
import type { P } from "./geom.ts";

const BOWL = "E2.7 3.5 2.7 3.5 0 360";
const ARCH = "M0 4.3C.4 6 1.4 7 2.9 7C4.4 7 5.2 6 5.2 4.4L5.2 0";
const ZERO = "E3 5 3 5 0 360";
const P_BOWL = "M0 0L0 10L3.5 10e3.5 7.3 2.7 2.7 90 -90L0 4.6";

const GLYPHS: Record<string, [width: number, path: string]> = {
  " ": [2.4, ""],
  A: [7, "M0 0L3.5 10L7 0M1.2 3.4L5.8 3.4"],
  B: [6.3, "M0 0L0 10L3.5 10e3.5 7.6 2.4 2.4 90 -90L0 5.2M3.5 5.2e3.7 2.6 2.6 2.6 90 -90L0 0L0 .1"],
  C: [6.2, "E3.6 5 3.6 5 46 314"],
  D: [6.6, "M0 0L0 10L2.4 10e2.4 5 4.2 5 90 -90L0 0L0 .1"],
  E: [5.8, "M5.8 10L0 10L0 0L5.8 0M0 5.2L4.8 5.2"],
  F: [5.6, "M5.6 10L0 10L0 0M0 5.2L4.6 5.2"],
  G: [7, "E3.5 5 3.5 5 46 355L7 4.9L4.2 4.9"],
  H: [6.8, "M0 0L0 10M6.8 0L6.8 10M0 5.2L6.8 5.2"],
  I: [0, "M0 0L0 10"],
  J: [4.2, "M4.2 10L4.2 2.2e2.1 2.2 2.1 2.2 0 -165"],
  K: [6.2, "M0 0L0 10M6 10L0 3.8M2.2 6.1L6.2 0"],
  L: [5.2, "M0 10L0 0L5.2 0"],
  M: [8, "M0 0L0 10L4 3L8 10L8 0"],
  N: [6.8, "M0 0L0 10L6.8 0L6.8 10"],
  O: [7.4, "E3.7 5 3.7 5 0 360"],
  P: [6.2, P_BOWL],
  Q: [7.4, "E3.7 5 3.7 5 0 360M4.6 2.6L7.4 -.6"],
  R: [6.4, `${P_BOWL}M3.3 4.6L6.4 0`],
  S: [
    6.2,
    "M5.9 8.2C5.4 9.4 4.4 10 3.1 10C1.4 10 .3 8.9 .3 7.5C.3 4.3 6.2 5.7 6.2 2.6C6.2 1 4.9 0 3.1 0C1.6 0 .5 .7 0 2",
  ],
  T: [6.6, "M0 10L6.6 10M3.3 10L3.3 0"],
  U: [6.6, "M0 10L0 3.3e3.3 3.3 3.3 3.3 180 360L6.6 10"],
  V: [7, "M0 10L3.5 0L7 10"],
  W: [9.6, "M0 10L2.4 0L4.8 9L7.2 0L9.6 10"],
  X: [6.6, "M0 0L6.6 10M0 10L6.6 0"],
  Y: [6.8, "M0 10L3.4 4.8L6.8 10M3.4 4.8L3.4 0"],
  Z: [6.2, "M0 10L6.2 10L0 0L6.2 0"],
  "0": [6, ZERO],
  "1": [3.4, "M.4 7.9L3 10L3 0"],
  "2": [6, "M.2 7.5C.4 9.1 1.5 10 3 10C4.8 10 5.8 8.9 5.8 7.4C5.8 5 2 3 0 0L6 0"],
  "3": [
    6,
    "M.4 8.4C.9 9.4 1.9 10 3 10C4.6 10 5.6 9 5.6 7.6C5.6 6.2 4.6 5.3 3 5.3L2.3 5.3M3 5.3C4.8 5.3 6 4.3 6 2.7C6 1.1 4.7 0 3 0C1.6 0 .5 .7 0 1.9",
  ],
  "4": [6.2, "M4.6 0L4.6 10L0 3L6.2 3"],
  "5": [
    6,
    "M5.4 10L1 10L.5 5.4C1.2 6.1 2 6.4 3 6.4C4.8 6.4 6 5.1 6 3.2C6 1.3 4.8 0 3 0C1.6 0 .5 .7 0 1.8",
  ],
  "6": [6, "M5.3 8.9C4.8 9.7 4.1 10 3.4 10C1.2 10 0 7.7 0 3.1E3 3.1 3 3.1 0 360"],
  "7": [6, "M0 10L6 10L2.2 0"],
  "8": [6, "E3 7.6 2.5 2.4 0 360E3 2.6 3 2.6 0 360"],
  "9": [6, "M.7 1.1C1.2 .3 1.9 0 2.6 0C4.8 0 6 2.3 6 6.9E3 6.9 3 3.1 0 360"],
  a: [5.4, `${BOWL}M5.4 7L5.4 0`],
  b: [5.4, `${BOWL}M0 10L0 0`],
  c: [4.9, "E2.8 3.5 2.8 3.5 48 312"],
  d: [5.4, `${BOWL}M5.4 10L5.4 0`],
  e: [5.6, "M0 3.6L5.6 3.6e2.8 3.5 2.8 3.5 2 318"],
  f: [3.6, "M3.6 10C2 10 1.4 9.3 1.4 7.8L1.4 0M0 7L3.2 7"],
  g: [5.4, `${BOWL}M5.4 7L5.4 -.4C5.4 -2.1 4.3 -3 2.8 -3C1.7 -3 .9 -2.7 .3 -2`],
  h: [5.2, `M0 10L0 0${ARCH}`],
  i: [0, "M0 7L0 0M0 9.6L0 10"],
  j: [1.6, "M1.6 7L1.6 -1.2C1.6 -2.4 1 -3 0 -3M1.6 9.6L1.6 10"],
  k: [5, "M0 10L0 0M4.6 7L0 2.6M1.8 4.3L5 0"],
  l: [0, "M0 10L0 0"],
  m: [
    8.6,
    "M0 7L0 0M0 4.3C.3 6 1.2 7 2.4 7C3.7 7 4.3 6 4.3 4.6L4.3 0M4.3 4.3C4.6 6 5.5 7 6.7 7C8 7 8.6 6 8.6 4.6L8.6 0",
  ],
  n: [5.2, `M0 7L0 0${ARCH}`],
  o: [5.6, "E2.8 3.5 2.8 3.5 0 360"],
  p: [5.4, `${BOWL}M0 7L0 -3`],
  q: [5.4, `${BOWL}M5.4 7L5.4 -3`],
  r: [3.2, "M0 7L0 0M0 4C.4 6 1.5 7 3.2 7"],
  s: [
    4.7,
    "M4.5 5.6C4.1 6.5 3.3 7 2.4 7C1.1 7 .3 6.3 .3 5.3C.3 3 4.7 4.2 4.7 1.9C4.7 .7 3.7 0 2.4 0C1.3 0 .4 .4 0 1.4",
  ],
  t: [3.4, "M1.4 9.4L1.4 2C1.4 .6 2 0 3.4 0M0 7L3.2 7"],
  u: [5.2, "M0 7L0 2.6C0 1 .9 0 2.3 0C3.8 0 4.8 1 5.2 2.7M5.2 7L5.2 0"],
  v: [5.2, "M0 7L2.6 0L5.2 7"],
  w: [7.6, "M0 7L1.9 0L3.8 6.4L5.7 0L7.6 7"],
  x: [4.8, "M0 0L4.8 7M0 7L4.8 0"],
  y: [5.2, "M0 7L2.7 0M5.2 7L2.7 0C2 -2 1.4 -3 0 -3"],
  z: [4.8, "M0 7L4.8 7L0 0L4.8 0"],
  ".": [0, "M0 0L0 .3"],
  ",": [0.6, "M.6 .3L.6 0L0 -1.6"],
  ":": [0, "M0 0L0 .3M0 5.6L0 5.9"],
  ";": [0.6, "M.6 .3L.6 0L0 -1.6M.6 5.6L.6 5.9"],
  "!": [0, "M0 10L0 3M0 0L0 .3"],
  "?": [5, "M0 7.8C.3 9.2 1.2 10 2.5 10C4 10 5 9.1 5 7.6C5 5.6 2.4 5.4 2.4 2.8M2.4 0L2.4 .3"],
  "'": [0, "M0 10L0 7.6"],
  '"': [1.6, "M0 10L0 7.6M1.6 10L1.6 7.6"],
  "‘": [0.6, "M.6 10L0 7.8"],
  "’": [0.6, "M.6 10L0 7.8"],
  "“": [2.4, "M.6 10L0 7.8M2.4 10L1.8 7.8"],
  "”": [2.4, "M.6 10L0 7.8M2.4 10L1.8 7.8"],
  "`": [1.2, "M0 10L1.2 8.4"],
  "-": [3.2, "M0 4L3.2 4"],
  "–": [5, "M0 4L5 4"],
  "—": [8, "M0 4L8 4"],
  _: [6, "M0 -1L6 -1"],
  "+": [5.6, "M0 4L5.6 4M2.8 1.2L2.8 6.8"],
  "=": [5.6, "M0 5.2L5.6 5.2M0 2.8L5.6 2.8"],
  "±": [5.6, "M0 5L5.6 5M2.8 2.2L2.8 7.8M0 .6L5.6 .6"],
  "×": [4.8, "M0 1.6L4.8 6.4M0 6.4L4.8 1.6"],
  "÷": [5.6, "M0 4L5.6 4M2.8 1.2L2.8 1.5M2.8 6.5L2.8 6.8"],
  "/": [4, "M0 -1L4 11"],
  "\\": [4, "M0 11L4 -1"],
  "|": [0, "M0 -2L0 12"],
  "(": [2, "M2 11.4C-.6 8 -.6 2 2 -1.4"],
  ")": [2, "M0 11.4C2.6 8 2.6 2 0 -1.4"],
  "[": [2, "M2 11.4L0 11.4L0 -1.4L2 -1.4"],
  "]": [2, "M0 11.4L2 11.4L2 -1.4L0 -1.4"],
  "{": [2.6, "M2.6 11.4C.4 11.4 1.8 5 0 5C1.8 5 .4 -1.4 2.6 -1.4"],
  "}": [2.6, "M0 11.4C2.2 11.4 .8 5 2.6 5C.8 5 2.2 -1.4 0 -1.4"],
  "<": [5, "M5 7L0 4L5 1"],
  ">": [5, "M0 7L5 4L0 1"],
  "≤": [5, "M5 7.8L0 5L5 2.2M0 .4L5 .4"],
  "≥": [5, "M0 7.8L5 5L0 2.2M0 .4L5 .4"],
  "≈": [5.6, "M0 4.8C1.4 6.6 3.8 3.6 5.6 5.4M0 2.4C1.4 4.2 3.8 1.2 5.6 3"],
  "~": [5.6, "M0 3.4C1.6 5.4 4 2 5.6 4"],
  "^": [4, "M0 7.6L2 10L4 7.6"],
  "*": [4, "M2 10L2 6M.3 9L3.7 7M.3 7L3.7 9"],
  "#": [6.4, "M1.4 0L2.6 10M4.4 0L5.6 10M.4 6.8L6.4 6.8M0 3.4L6 3.4"],
  "%": [8, "M7 10L1 0E1.8 8 1.8 2 0 360E6.2 2 1.8 2 0 360"],
  "&": [
    7,
    "M7 0L1.6 6.6C.2 8.4 1.2 10 2.8 10C4.4 10 5.2 8.4 4 7L1.2 4.6C-.6 3 .2 0 2.8 0C5 0 6.2 1.6 6.6 4",
  ],
  "@": [
    8.6,
    "E4.3 4 1.9 2.1 0 360M6.2 6.2L6.2 3C6.2 1.6 8.6 1.6 8.6 4.6C8.6 8 6.8 9.6 4.3 9.6C1.6 9.6 0 7.2 0 4.2C0 1 1.8 -1.2 4.6 -1.2C5.8 -1.2 6.8 -.9 7.6 -.4",
  ],
  $: [
    6.2,
    "M5.9 7.8C5.4 8.8 4.4 9.2 3.1 9.2C1.4 9.2 .3 8.4 .3 7.1C.3 4.4 6.2 5.6 6.2 2.8C6.2 1.5 4.9 .8 3.1 .8C1.6 .8 .5 1.3 0 2.4M3.1 10.6L3.1 -.6",
  ],
  "€": [6.6, "E4 5 3.2 5 50 310M0 6L5 6M0 4L4.4 4"],
  "£": [
    6,
    "M5.8 8.2C5.4 9.4 4.6 10 3.6 10C2.2 10 1.4 9 1.4 7.4L1.4 2.4C1.4 1 .8 .2 0 0L6 0M0 5L4.2 5",
  ],
  "°": [2.6, "E1.3 8.7 1.3 1.3 0 360"],
  "²": [2.8, "M0 9.4C.2 10.2 .8 10.6 1.4 10.6C2.2 10.6 2.7 10 2.7 9.3C2.7 8.2 .8 7.3 0 6L2.8 6"],
  "³": [
    2.8,
    "M.1 10C.4 10.4 .9 10.6 1.4 10.6C2.1 10.6 2.6 10.1 2.6 9.5C2.6 8.8 2.1 8.4 1.3 8.4C2.2 8.4 2.8 7.9 2.8 7.2C2.8 6.5 2.2 6 1.4 6C.7 6 .2 6.3 0 6.9",
  ],
  "·": [0, "M0 4L0 4.3"],
  "…": [5, "M0 0L0 .3M2.5 0L2.5 .3M5 0L5 .3"],
  "⌀": [8, "E4 4 3.4 3.4 0 360M.4 -.8L7.6 8.8"],
  Ø: [7.4, "E3.7 5 3.7 5 0 360M.6 -.8L6.8 10.8"],
  ø: [5.6, "E2.8 3.5 2.8 3.5 0 360M.2 -.8L5.4 7.8"],
  Æ: [9.6, "M9.6 10L4.6 10L0 0M5.6 10L5.6 0L9.6 0M5.6 5.2L9 5.2M1.5 3.4L5.6 3.4"],
  æ: [9.8, "E2.5 3.5 2.5 3.5 0 360M5 7L5 0M5 3.6L9.8 3.6e7.4 3.5 2.4 3.5 2 318"],
  ß: [
    5.6,
    "M0 0L0 7.6C0 9.2 1 10 2.5 10C4 10 4.9 9.2 4.9 8C4.9 6.4 3 6.2 3 5C3 3.8 5.6 3.8 5.6 1.9C5.6 .7 4.7 0 3.4 0C2.8 0 2.3 .1 1.9 .3",
  ],
  µ: [5.2, "M0 7L0 -3M0 2.6C0 1 .9 0 2.3 0C3.8 0 4.8 1 5.2 2.7M5.2 7L5.2 0"],
  Ω: [
    7.4,
    "M0 0L2.4 0L2.4 .8C.8 1.8 0 3.6 0 5.6C0 8.2 1.5 10 3.7 10C5.9 10 7.4 8.2 7.4 5.6C7.4 3.6 6.6 1.8 5 .8L5 0L7.4 0",
  ],
  "√": [6.4, "M0 4.6L1.4 5.2L3 0L5 10.6L6.4 10.6"],
  "∅": [7.4, "E3.7 5 3.7 5 0 360M.6 -.8L6.8 10.8"],
  "⊥": [6, "M0 0L6 0M3 0L3 8"],
  "∥": [2, "M0 0L0 8M2 0L2 8"],
};
const SAME: Record<string, string> = {
  "−": "-",
  "‐": "-",
  "‑": "-",
  "′": "'",
  "″": '"',
  "⁄": "/",
  μ: "µ",
  "\t": " ",
  "\u00a0": " ",
  "\u202f": " ",
  "\u2009": " ",
};

/** Marks over or under a letter, drawn around x = 0 with the letter's top at y = 0. */
const MARKS: Record<string, [path: string, under?: true]> = {
  "\u0300": ["M-1.2 2.4L.6 .9"],
  "\u0301": ["M1.2 2.4L-.6 .9"],
  "\u0302": ["M-1.5 .9L0 2.4L1.5 .9"],
  "\u0303": ["M-1.8 1.2C-.8 2.6 .8 .6 1.8 2"],
  "\u0304": ["M-1.6 1.6L1.6 1.6"],
  "\u0306": ["M-1.5 2.4C-1 .8 1 .8 1.5 2.4"],
  "\u0307": ["M0 1.4L0 1.7"],
  "\u0308": ["M-1.3 1.4L-1.3 1.7M1.3 1.4L1.3 1.7"],
  "\u030a": ["E0 1.7 1 1 0 360"],
  "\u030b": ["M.2 2.4L-1.2 .9M2 2.4L.6 .9"],
  "\u030c": ["M-1.5 2.4L0 .9L1.5 2.4"],
  "\u0327": ["M.2 0C.2 -.8 1.2 -.8 1 -1.7C.8 -2.5 -.4 -2.5 -1 -2.1", true],
  "\u0328": ["M1 0C-.4 -1.2 .2 -2.4 1.6 -2", true],
};

const flat = new Map<string, P[][]>();
/** Straight runs of a path, fine enough that no facet shows at 10 mm letters. */
function strokes(path: string): P[][] {
  const known = flat.get(path);
  if (known) return known;
  const out: P[][] = [];
  let run: P[] = [];
  for (const [, op, args] of path.matchAll(/([MLCEe])([^MLCEe]*)/g)) {
    const n = (args?.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (op === "M") {
      run = [[n[0], n[1]]];
      out.push(run);
    } else if (op === "L") run.push([n[0], n[1]]);
    else if (op === "C") {
      const p = run.at(-1) as P;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const s = 1 - t;
        const at = (k: 0 | 1) =>
          s * s * s * p[k] +
          3 * s * s * t * n[k] +
          3 * s * t * t * n[(k + 2) as 2 | 3] +
          t * t * t * n[(k + 4) as 4 | 5];
        run.push([at(0), at(1)]);
      }
    } else {
      const [cx, cy, rx, ry, from, to] = n;
      if (op === "E") {
        run = [];
        out.push(run);
      }
      const steps = Math.max(3, Math.ceil(Math.abs(to - from) / 15));
      for (let i = 0; i <= steps; i++) {
        const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
        run.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
      }
    }
  }
  flat.set(path, out);
  return out;
}

const GAP = 1.9;
/** Distance between two lines of text, in letter heights. */
export const LINE_STEP = 1.7;

const UNKNOWN: [number, string] = [5, "M0 0L5 0L5 10L0 10L0 0"];
const glyphOf = (ch: string): [number, string] | undefined =>
  Object.hasOwn(GLYPHS, SAME[ch] ?? ch) ? GLYPHS[SAME[ch] ?? ch] : undefined;

/** Letters this lettering cannot draw; they appear as an empty box. */
export function unknownLetters(text: string): string[] {
  const out = new Set<string>();
  for (const ch of text.normalize("NFD")) {
    if (ch !== "\n" && ch !== "\r" && !glyphOf(ch) && !Object.hasOwn(MARKS, ch)) out.add(ch);
  }
  return [...out];
}

function lineOf(text: string): { width: number; runs: P[][] } {
  const runs: P[][] = [];
  let x = 0;
  let last = { x: 0, width: 0, top: 10 };
  const chars = [...text.normalize("NFD")];
  chars.forEach((ch, i) => {
    const mark = Object.hasOwn(MARKS, ch) ? MARKS[ch] : undefined;
    if (mark) {
      const [ox, oy] = [last.x + last.width / 2, mark[1] ? 0 : last.top];
      for (const run of strokes(mark[0])) runs.push(run.map(([a, b]): P => [a + ox, b + oy]));
      return;
    }
    let [width, path] = glyphOf(ch) ?? UNKNOWN;
    const over = MARKS[chars[i + 1] ?? ""];
    // The dot gives way to an accent.
    if (over && !over[1] && (ch === "i" || ch === "j")) path = path.replace(/M[\d.]+ 9\.6.*$/, "");
    for (const run of strokes(path)) runs.push(run.map(([a, b]): P => [a + x, b]));
    const low = /[acegijm-suvwxyz]/.test(ch);
    last = { x, width, top: low ? 7 : 10 };
    x += width + GAP;
  });
  return { width: Math.max(0, x - GAP), runs };
}

export interface Lettering {
  /** In letter heights. */
  width: number;
  lines: number;
  /** In letter heights, from the start of the first baseline, y upwards. */
  runs: P[][];
}

export function letter(text: string, align: "left" | "centre" | "right" = "left"): Lettering {
  const rows = text.split(/\r?\n/).map(lineOf);
  const width = Math.max(0, ...rows.map((r) => r.width));
  const runs = rows.flatMap((row, i) => {
    const dx = align === "left" ? 0 : align === "right" ? -row.width : -row.width / 2;
    const dy = -i * LINE_STEP * 10;
    return row.runs.map((run) => run.map(([x, y]): P => [(x + dx) / 10, (y + dy) / 10]));
  });
  return { width: width / 10, lines: rows.length, runs };
}

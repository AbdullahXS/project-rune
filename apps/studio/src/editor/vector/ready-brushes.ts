/** Finished brushes for lines, drawn here. All of them paint in the colour of the line. */
import type { Brush, Motif } from "@rune/document";

export interface ReadyBrush {
  name: string;
  /** What it is good for, for searching and for the hint. */
  group: "Pens" | "Strokes" | "Borders" | "Scattered";
  brush: Brush;
}

const drawn = (width: number, height: number, ...outlines: string[]): Motif => ({
  width,
  height,
  parts: outlines.map((d) => ({ d, fill: "#000000" })),
});
/** With holes where outlines lie inside each other. */
const holed = (width: number, height: number, d: string): Motif => ({
  width,
  height,
  parts: [{ d, fill: "#000000", fillRule: "evenodd" }],
});

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The same numbers every time, so a brush looks alike today and tomorrow. */
function chance(seed: number) {
  let a = seed;
  return () => {
    a = (Math.imul(a, 48271) >>> 0) % 2147483647;
    return a / 2147483647;
  };
}

/** A long stroke of 400 by 40 whose edges are torn, with streaks where the paint ran out. */
function dry(seed: number, rough: number, streaks: number, blunt: number): Motif {
  const next = chance(seed);
  const steps = 60;
  const edge = (side: 1 | -1) => {
    let drift = 0;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      drift = drift * 0.7 + (next() - 0.5) * rough;
      // Full soon after the start, thinner where the hand lifts.
      const full = Math.min(1, blunt + t * 9) * Math.min(1, 0.35 + (1 - t) * 4);
      const y = Math.min(20, Math.max(0.6, 17.5 * full + drift));
      return [r2(t * 392 + 4 + (next() - 0.5) * 3), r2(20 - side * y)] as const;
    });
  };
  const body = [...edge(1), ...edge(-1).reverse()];
  let d = `M${body.map((p) => p.join(" ")).join("L")}Z`;
  for (let i = 0; i < streaks; i++) {
    // More of them, and longer, towards the end.
    const from = 30 + 300 * next() ** 0.6;
    const long = Math.min(388 - from, 20 + next() * 110);
    const y = 6 + next() * 28;
    const thick = 0.5 + next() * 1.5;
    d += `M${r2(from)} ${r2(y)}L${r2(from + long * 0.4)} ${r2(y - thick)}L${r2(from + long)} ${r2(y - thick * 0.3)}L${r2(from + long * 0.6)} ${r2(y + thick)}Z`;
  }
  return holed(400, 40, d);
}

const art = (name: string, motif: Motif): ReadyBrush => ({
  name,
  group: "Strokes",
  brush: { kind: "art", motif, tint: true },
});
const border = (name: string, motif: Motif, gap = 0): ReadyBrush => ({
  name,
  group: "Borders",
  brush: { kind: "pattern", motif, tint: true, gap },
});
const scattered = (
  name: string,
  motif: Motif,
  look: Partial<Extract<Brush, { kind: "scatter" }>>,
): ReadyBrush => ({
  name,
  group: "Scattered",
  brush: {
    kind: "scatter",
    motif,
    tint: true,
    spacing: 1,
    turn: 0,
    follow: true,
    varySize: 0.4,
    varySpacing: 0.4,
    varyTurn: 0.3,
    spread: 0.5,
    seed: 7,
    ...look,
  },
});

const LEAF = "M0 10C8 1 22 -1 40 10C22 21 8 19 0 10Z";

export const READY_BRUSHES: readonly ReadyBrush[] = [
  { name: "Broad nib", group: "Pens", brush: { kind: "pen", angle: 40, flat: 0.14 } },
  { name: "Sign pen", group: "Pens", brush: { kind: "pen", angle: 0, flat: 0.45 } },
  art(
    "Swell",
    drawn(
      200,
      20,
      "M0 10C50 3 85 0 115 0C155 0 184 6 200 10C184 14 155 20 115 20C85 20 50 17 0 10Z",
    ),
  ),
  art(
    "Quill",
    drawn(200, 20, "M0 10C0 3 8 0 22 0C90 1 150 7 200 10C150 13 90 19 22 20C8 20 0 17 0 10Z"),
  ),
  art("Dry ink", dry(11, 5, 34, 0.55)),
  art("Crayon", dry(29, 9, 90, 0.8)),
  art("Paint", dry(53, 2.4, 9, 0.75)),
  art(
    "Reed",
    holed(
      200,
      40,
      "M0 20C40 -2 120 -8 200 20C120 48 40 42 0 20ZM14 20L176 21L14 22ZM44 18L74 7L52 18ZM84 18L116 8L92 18ZM124 19L150 12L132 19ZM44 23L74 34L52 23ZM84 23L116 33L92 23ZM124 23L150 29L132 23Z",
    ),
  ),
  art(
    "Swept arrow",
    drawn(200, 40, "M0 20C50 14 110 14 164 16L150 0L200 20L150 40L164 25C110 27 50 24 0 20Z"),
  ),
  border(
    "Rope",
    drawn(
      12,
      20,
      box(0, 0, 12, 2.2),
      box(0, 17.8, 12, 2.2),
      "M0 18C5 18 3 2 9 2H12C7 2 9 18 3 18Z",
    ),
  ),
  border(
    "Chain",
    holed(
      30,
      20,
      `M8 2H22A8 8 0 0 1 22 18H8A8 8 0 0 1 8 2ZM8 6A4 4 0 0 0 8 14H22A4 4 0 0 0 22 6Z${box(24.5, 8.5, 5.5, 3)}${box(0, 8.5, 5.5, 3)}`,
    ),
  ),
  border("Zigzag", drawn(20, 20, "M0 13L10 0L20 13V20L10 7L0 20Z")),
  border("Wave", drawn(40, 20, "M0 13C10 13 10 0 20 0S30 13 40 13V20C26 20 26 7 20 7S14 20 0 20Z")),
  border(
    "Stitches",
    drawn(26, 20, "M3.5 6.5H22.5A3.5 3.5 0 0 1 22.5 13.5H3.5A3.5 3.5 0 0 1 3.5 6.5Z"),
    0.45,
  ),
  border(
    "Meander",
    drawn(
      40,
      40,
      box(0, 35, 40, 5),
      box(2, 0, 5, 36),
      box(2, 0, 33, 5),
      box(30, 0, 5, 29),
      box(14, 24, 21, 5),
      box(14, 12, 5, 17),
      box(14, 12, 10, 5),
    ),
  ),
  border(
    "Laurel",
    drawn(
      26,
      34,
      box(0, 16, 26, 2),
      "M2 16C3 6 12 0 25 1C24 11 15 17 2 16Z",
      "M2 18C3 28 12 34 25 33C24 23 15 17 2 18Z",
    ),
  ),
  border("Scallops", drawn(20, 14, "M0 0H20V4A10 10 0 0 1 0 4Z")),
  border("Railway", drawn(14, 20, box(0, 3, 14, 2), box(0, 15, 14, 2), box(5, 0, 4, 20))),
  border("Checks", drawn(20, 20, box(0, 0, 10, 10), box(10, 10, 10, 10))),
  border("Chevrons", drawn(16, 20, "M0 0H7L16 10L7 20H0L9 10Z"), 0.25),
  scattered("Falling leaves", drawn(40, 20, LEAF), {
    spacing: 0.55,
    spread: 1.1,
    varyTurn: 0.9,
    varySize: 0.6,
  }),
  scattered(
    "Confetti",
    drawn(20, 9, "M2 0H18A2 2 0 0 1 20 2V7A2 2 0 0 1 18 9H2A2 2 0 0 1 0 7V2A2 2 0 0 1 2 0Z"),
    {
      spacing: 0.6,
      spread: 2,
      varyTurn: 1,
      varySize: 0.7,
    },
  ),
  scattered(
    "Sparks",
    drawn(20, 20, "M10 0C11 7 13 9 20 10C13 11 11 13 10 20C9 13 7 11 0 10C7 9 9 7 10 0Z"),
    { spacing: 0.9, spread: 0.9, varyTurn: 0, follow: false, varySize: 0.8 },
  ),
  scattered("Stipple", drawn(10, 10, dot(5, 5, 2.4)), {
    spacing: 0.35,
    spread: 1.3,
    varySize: 0.85,
    varyTurn: 0,
  }),
  scattered(
    "Blossoms",
    holed(
      40,
      40,
      `${[0, 1, 2, 3, 4]
        .map((i) => {
          const a = (i * 72 - 90) * (Math.PI / 180);
          return dot(r2(20 + Math.cos(a) * 11.5), r2(20 + Math.sin(a) * 11.5), 6.6);
        })
        .join("")}${dot(20, 20, 3.4)}`,
    ),
    { spacing: 1.15, spread: 0.35, varyTurn: 1, varySize: 0.45 },
  ),
];

/** The name of a ready brush when this is one, unchanged. */
export const readyName = (brush: Brush): string | undefined => {
  const now = JSON.stringify(brush);
  return READY_BRUSHES.find((b) => JSON.stringify(b.brush) === now)?.name;
};

/** Tiles that meet themselves on every side, so copies of one form an endless pattern. */
import type { Art, Ink, Part } from "../art.ts";
import { partsFor } from "../block-kit.ts";
import { LEAF, placed } from "./geometry.ts";

const part = partsFor("pattern");

const S = 240;
const steps = (step: number, from = 0, to = S) =>
  Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => from + i * step);
const cells = (step: number, from = 0, to = S) =>
  steps(step, from, to).flatMap((y) => steps(step, from, to).map((x) => [x, y] as const));

const swatch = (name: string, ground: Ink, parts: Part[]): Art => ({
  name,
  width: S,
  height: S,
  parts: [{ rect: [0, 0, S, S], fill: ground }, ...parts],
});

/** The same shape again on the far side, wherever it reaches over an edge. */
const wrapped = (x: number, y: number, reach: number, make: (x: number, y: number) => Part[]) =>
  [-S, 0, S].flatMap((dy) =>
    [-S, 0, S].flatMap((dx) => {
      const [cx, cy] = [x + dx, y + dy];
      const seen = cx > -reach && cx < S + reach && cy > -reach && cy < S + reach;
      return seen ? make(cx, cy) : [];
    }),
  );

const dots = swatch(
  "Spots",
  "surface",
  cells(60).flatMap(([x, y]): Part[] => [
    { oval: [x + 15, y + 15, 11, 11], fill: "accent" },
    { oval: [x + 45, y + 45, 5, 5], fill: "text" },
  ]),
);

const stripes = swatch(
  "Diagonal stripes",
  "surface",
  steps(60, -S, S).flatMap((x): Part[] => [
    { d: `M${x} ${S}L${x + S} 0L${x + S + 24} 0L${x + 24} ${S}Z`, fill: "accent" },
    { d: `M${x + 38} ${S}L${x + S + 38} 0L${x + S + 44} 0L${x + 44} ${S}Z`, fill: "text" },
  ]),
);

const gingham = swatch("Gingham", "bg", [
  ...steps(60).map((x): Part => ({ rect: [x, 0, 30, S], fill: "accent", opacity: 0.5 })),
  ...steps(60).map((y): Part => ({ rect: [0, y, S, 30], fill: "accent", opacity: 0.5 })),
]);

// Lower rows first, so that every scale lies over the one below it.
const scallops = swatch(
  "Scallops",
  "accent",
  steps(15, -30, S + 60)
    .reverse()
    .flatMap((y, row) =>
      steps(60, -60, S + 60).flatMap((x): Part[] => {
        const cx = x + (row % 2 ? 30 : 0);
        return [
          { oval: [cx, y, 30, 30], fill: "bg" },
          { oval: [cx, y, 27, 27], fill: "accent" },
          { oval: [cx, y, 19, 19], fill: "bg" },
          { oval: [cx, y, 16, 16], fill: "accent" },
          { oval: [cx, y, 8, 8], fill: "bg" },
        ];
      }),
    ),
);

const foliage = swatch(
  "Leaves",
  "surface",
  cells(60).flatMap(([x, y]): Part[] => {
    const even = (x + y) % 120 === 0;
    const [cx, cy] = [x + 30, y + 50];
    return [
      { d: `M${cx} ${cy}L${cx} ${cy - 21}`, stroke: "text", sw: 2.5 },
      { d: placed(LEAF, cx, cy - 18, 0, 0.56), fill: even ? "accent" : "text" },
      { d: placed(LEAF, cx, cy - 5, -56, 0.54), fill: even ? "accent" : "text" },
      { d: placed(LEAF, cx, cy - 5, 56, 0.54), fill: even ? "accent" : "text" },
    ];
  }),
);

const tiles = swatch(
  "Floor tiles",
  "bg",
  cells(120).flatMap(([x, y]): Part[] => [
    { rect: [x, y, 60, 60], fill: "accent" },
    { rect: [x + 60, y + 60, 60, 60], fill: "accent" },
    ...[0, 60].flatMap((dy) =>
      [0, 60].map((dx): Part => {
        const [a, b] = [x + dx, y + dy];
        // A leaf from corner to corner, turned in every other tile.
        const d =
          dx === dy
            ? `M${a} ${b}Q${a + 58} ${b + 2} ${a + 60} ${b + 60}Q${a + 2} ${b + 58} ${a} ${b}Z`
            : `M${a + 60} ${b}Q${a + 58} ${b + 58} ${a} ${b + 60}Q${a + 2} ${b + 2} ${a + 60} ${b}Z`;
        return { d, fill: dx === dy ? "onAccent" : "text" };
      }),
    ),
  ]),
);

const wave = (y: number) => {
  let d = `M-60 ${y}`;
  for (const x of steps(60, -60, S + 60))
    d += `Q${x + 15} ${y - 16} ${x + 30} ${y}Q${x + 45} ${y + 16} ${x + 60} ${y}`;
  return d;
};
const waves = swatch(
  "Waves",
  "surface",
  steps(30).map(
    (y, i): Part => ({ d: wave(y + 15), stroke: i % 2 ? "text" : "accent", sw: i % 2 ? 3 : 8 }),
  ),
);

const PIECES = [
  [20, 34, 20, "accent"],
  [74, 12, -50, "text"],
  [128, 40, 70, "accent"],
  [186, 18, 10, "text"],
  [230, 62, -30, "accent"],
  [50, 82, 85, "text"],
  [104, 96, 15, "accent"],
  [160, 86, -65, "text"],
  [204, 116, 40, "accent"],
  [14, 128, -20, "text"],
  [70, 142, 45, "accent"],
  [130, 150, -10, "text"],
  [178, 170, 80, "accent"],
  [232, 172, 25, "text"],
  [34, 190, 60, "accent"],
  [90, 206, -35, "text"],
  [146, 214, 30, "accent"],
  [200, 226, -75, "accent"],
] as const;
const confetti = swatch(
  "Confetti",
  "surface",
  PIECES.flatMap(([x, y, angle, ink], i) =>
    wrapped(x, y, 16, (cx, cy) =>
      i % 3 === 2
        ? [{ oval: [cx, cy, 6, 6], fill: ink }]
        : [{ d: placed("M-12 -4L12 -4L12 4L-12 4Z", cx, cy, angle), fill: ink }],
    ),
  ),
);

const zigzag = swatch(
  "Zigzag",
  "surface",
  steps(40, -40, S + 40).map((y, i): Part => {
    const top = steps(40, 0, S + 40).map((x, k) => `${x} ${y + (k % 2 ? 0 : 30)}`);
    const back = steps(40, 0, S + 40)
      .map((x, k) => `${x} ${y + (k % 2 ? 0 : 30) + 16}`)
      .reverse();
    return { d: `M${[...top, ...back].join("L")}Z`, fill: i % 2 ? "accent" : "text" };
  }),
);

const blossoms = swatch(
  "Blossoms",
  "accent",
  cells(120).flatMap(([x, y]) =>
    (
      [
        [x + 30, y + 30, 0.62],
        [x + 90, y + 90, 0.62],
      ] as const
    ).flatMap(([cx, cy, size]): Part[] => [
      ...[0, 60, 120, 180, 240, 300].map(
        (angle): Part => ({ d: placed(LEAF, cx, cy, angle, size), fill: "onAccent" }),
      ),
      { oval: [cx, cy, 5, 5], fill: "text" },
      { oval: [cx + (cx % 120 === 30 ? 60 : -60), cy, 4, 4], fill: "onAccent" },
    ]),
  ),
);

const tile = (id: string, art: Art, keywords: string) =>
  part("Repeats", id, art.name, [S, S], `${keywords} tile seamless swatch`, (t) =>
    t.root(art.name, S, { overflow: "hidden" }, [t.vector(art, "100%")]),
  );

export const PATTERN_PARTS = [
  tile("repeat-spots", dots, "dots polka"),
  tile("repeat-stripes", stripes, "lines slanted"),
  tile("repeat-gingham", gingham, "checks cloth plaid"),
  tile("repeat-scallops", scallops, "scales fan shell"),
  tile("repeat-leaves", foliage, "plants sprig botanical"),
  tile("repeat-floor", tiles, "ceramic geometric mosaic"),
  tile("repeat-waves", waves, "water ripple lines"),
  tile("repeat-confetti", confetti, "party sprinkles pieces"),
  tile("repeat-zigzag", zigzag, "chevron lines"),
  tile("repeat-blossoms", blossoms, "flowers petals"),
];

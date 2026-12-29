/** Repeating tiles, second shelf. What leaves on one side comes back on the other. */
import { type Art, at, dice, type Ink, type Part } from "../art.ts";
import type { Design, Gfx } from "./kit.ts";

const S = 600;
const tile = (name: string, parts: Part[], ground: Ink = "bg"): Art => ({
  name,
  width: S,
  height: S,
  parts: [{ rect: [0, 0, S, S], fill: ground }, ...parts],
});
const whole = (art: Art): Design => ({
  tile: (g: Gfx) => [g.art(art, { x: 0, y: 0, w: g.W, h: g.H })],
});
const f = (v: number) => Math.round(v * 10) / 10;

interface Spot {
  x: number;
  y: number;
  rotate?: number;
  scale?: number;
  flip?: boolean;
}
/** Draws a motif, and once more on the far side where it hangs over an edge. */
const wrap = (motif: readonly Part[], spot: Spot, reach: number): Part[] => {
  const xs = [0, ...(spot.x < reach ? [S] : []), ...(spot.x > S - reach ? [-S] : [])];
  const ys = [0, ...(spot.y < reach ? [S] : []), ...(spot.y > S - reach ? [-S] : [])];
  return xs.flatMap((dx) => ys.flatMap((dy) => at(motif, spot.x + dx, spot.y + dy, spot)));
};

// ── lemons ────────────────────────────────────────────────────────────────────

const lemon: Part[] = [
  {
    d: "M-62 4C-58 -34 -24 -52 8 -48C34 -46 52 -30 60 -12C70 -10 76 -4 74 4C72 12 64 14 58 14C46 36 22 48 -4 46C-36 44 -60 30 -62 4Z",
    fill: "pop",
  },
  { d: "M-44 10C-40 28 -20 38 2 37C-18 30 -34 20 -44 10Z", fill: "accent", opacity: 0.35 },
  { d: "M-20 -34C-6 -39 10 -38 22 -32", stroke: "surface", sw: 5 },
];
const half: Part[] = [
  { oval: [0, 0, 50, 50], fill: "pop" },
  { oval: [0, 0, 42, 42], fill: "surface" },
  ...Array.from({ length: 9 }, (_, i): Part => {
    const a = (i / 9) * Math.PI * 2;
    const b = ((i + 1) / 9) * Math.PI * 2;
    const p = (q: number, r: number) => `${f(Math.cos(q) * r)} ${f(Math.sin(q) * r)}`;
    return {
      d: `M${p((a + b) / 2, 7)}L${p(a + 0.09, 36)}Q${p((a + b) / 2, 41)} ${p(b - 0.09, 36)}Z`,
      fill: "pop",
    };
  }),
];
const sprig: Part[] = [
  { d: "M0 84C-4 40 4 -20 0 -80", stroke: "text", sw: 4 },
  ...[-58, -16, 26].flatMap((y, i): Part[] => [
    {
      d: `M0 ${y + 26}C-46 ${y + 24} -66 ${y - 4} -70 ${y - 30}C-34 ${y - 32} -4 ${y - 12} 0 ${y + 26}Z`,
      fill: i % 2 ? "text" : "muted",
    },
    {
      d: `M0 ${y + 8}C46 ${y + 6} 66 ${y - 22} 70 ${y - 48}C34 ${y - 50} 4 ${y - 30} 0 ${y + 8}Z`,
      fill: i % 2 ? "muted" : "text",
    },
  ]),
];
export const lemons = whole(
  tile("Lemons", [
    ...wrap(sprig, { x: 150, y: 150, rotate: 28 }, 110),
    ...wrap(sprig, { x: 450, y: 450, rotate: 28 }, 110),
    ...wrap(sprig, { x: 445, y: 130, rotate: -42, scale: 0.86 }, 110),
    ...wrap(sprig, { x: 145, y: 430, rotate: -42, scale: 0.86 }, 110),
    ...wrap(lemon, { x: 250, y: 232, rotate: -24 }, 90),
    ...wrap(lemon, { x: 550, y: 532, rotate: -24 }, 90),
    ...wrap(lemon, { x: 330, y: 30, rotate: 38, scale: 0.9, flip: true }, 90),
    ...wrap(lemon, { x: 30, y: 330, rotate: 38, scale: 0.9, flip: true }, 90),
    ...wrap(half, { x: 560, y: 250, rotate: 10 }, 60),
    ...wrap(half, { x: 260, y: 550, rotate: 30 }, 60),
    ...wrap(half, { x: 48, y: 40, rotate: 0, scale: 0.8 }, 60),
    ...wrap(half, { x: 348, y: 340, rotate: 20, scale: 0.8 }, 60),
  ]),
);

// ── shoal ─────────────────────────────────────────────────────────────────────

const sardine = (body: Ink, line: Ink): Part[] => [
  {
    d: "M-70 0C-40 -26 20 -28 58 -4L88 -24C84 -8 84 10 88 24L58 6C20 28 -40 24 -70 0Z",
    fill: body,
  },
  { d: "M-22 -20C-8 -34 14 -36 26 -30L22 -20Z", fill: body },
  { d: "M-44 -14C-36 -4 -36 6 -44 14", stroke: line, sw: 3 },
  { d: "M-26 -6L48 -3M-24 4L40 5", stroke: line, sw: 3 },
  { oval: [-54, -3, 4, 4], fill: line },
];
export const shoal = whole(
  tile("Shoal", [
    ...Array.from({ length: 6 }, (_, row) =>
      Array.from({ length: 3 }, (_, col) => {
        const odd = (row * 3 + col * 2) % 7 === 4;
        return wrap(
          sardine(odd ? "pop" : row % 2 ? "accent" : "text", "bg"),
          {
            x: 100 + col * 200 + (row % 2 ? 100 : 0),
            y: 50 + row * 100,
            rotate: row % 2 ? 6 : -6,
            flip: odd,
          },
          100,
        );
      }).flat(),
    ).flat(),
  ]),
);

// ── quarter turns ─────────────────────────────────────────────────────────────

/** Sixteen squares, each with quarter discs in a chosen corner. */
function quarters(): Art {
  const c = 150;
  const plan: [Ink, Ink, number, boolean][] = [
    ["surface", "accent", 0, true],
    ["accent", "bg", 1, false],
    ["pop", "text", 2, false],
    ["surface", "pop", 3, true],
    ["text", "pop", 2, false],
    ["surface", "text", 3, true],
    ["accent", "surface", 0, true],
    ["bg", "accent", 1, false],
    ["pop", "bg", 0, true],
    ["bg", "accent", 2, false],
    ["surface", "text", 1, false],
    ["text", "accent", 0, true],
    ["bg", "text", 3, false],
    ["accent", "pop", 0, true],
    ["bg", "pop", 2, true],
    ["surface", "accent", 1, false],
  ];
  const quarter = (r: number, ink: Ink): Part => ({
    d: `M0 0L${r} 0A${r} ${r} 0 0 1 0 ${r}Z`,
    fill: ink,
  });
  return tile(
    "Quarter turns",
    plan.flatMap(([ground, ink, turn, nested], i) => {
      const x = (i % 4) * c;
      const y = Math.floor(i / 4) * c;
      const corner = [
        [x, y],
        [x + c, y],
        [x + c, y + c],
        [x, y + c],
      ][turn] as [number, number];
      return [
        { rect: [x, y, c, c], fill: ground } as Part,
        ...at(
          [quarter(c, ink), ...(nested ? [quarter(c * 0.66, ground), quarter(c * 0.33, ink)] : [])],
          corner[0],
          corner[1],
          { rotate: turn * 90 },
        ),
      ];
    }),
  );
}
export const quarterTurns = whole(quarters());

// ── knitwear ──────────────────────────────────────────────────────────────────

const STAR = [
  "......#......#......",
  ".....##......##.....",
  "....###......###....",
  "...####......####...",
  "..#####......#####..",
  ".######......######.",
  "......##....##......",
  ".......##..##.......",
  "#######.####.#######",
  ".#####...##...#####.",
  ".#####...##...#####.",
  "#######.####.#######",
  ".......##..##.......",
  "......##....##......",
  ".######......######.",
  "..#####......#####..",
  "...####......####...",
  "....###......###....",
  ".....##......##.....",
  "......#......#......",
];
/** Stitches: each is a small V, as wool lies. */
function knit(): Art {
  const n = 40;
  const w = S / n;
  const rows = 40;
  const h = S / rows;
  const ink = (r: number, c: number): Ink | null => {
    if (r < 20) return STAR[r]?.[c % 20] === "#" ? "surface" : null;
    const k = r - 20;
    if (k === 1 || k === 18) return c % 2 ? "pop" : null;
    if (k === 3 || k === 16) return "accent";
    if (k >= 5 && k <= 14) {
      const d = Math.abs(((c + 5) % 10) - 5) + Math.abs(k - 9.5);
      return d < 2 ? "pop" : d >= 4 && d < 5.6 ? "surface" : null;
    }
    return null;
  };
  const stitch = (x: number, y: number) =>
    `M${f(x)} ${f(y)}L${f(x + w / 2)} ${f(y + h * 0.55)}L${f(x + w)} ${f(y)}L${f(x + w)} ${f(y + h * 0.75)}L${f(x + w / 2)} ${f(y + h * 1.3)}L${f(x)} ${f(y + h * 0.75)}Z`;
  const by = new Map<Ink, string[]>();
  for (let r = -1; r < rows; r++)
    for (let c = 0; c < n; c++) {
      const key = ink((r + rows) % rows, c) ?? ((r + c) % 2 ? "bg" : "text");
      if (key === "bg") continue;
      by.set(key, [...(by.get(key) ?? []), stitch(c * w, r * h)]);
    }
  return tile("Knitwear", [
    ...[...by].map(
      ([key, d]): Part => ({ d: d.join(""), fill: key, ...(key === "text" && { opacity: 0.1 }) }),
    ),
  ]);
}
export const knitwear = whole(knit());

// ── painted tiles ─────────────────────────────────────────────────────────────

/** Four painted tiles that meet in a flower. */
function painted(): Art {
  const c = 300;
  const quarter: Part[] = [
    { d: "M0 0C70 18 118 66 132 132C66 118 18 70 0 0Z", fill: "accent" },
    { d: "M26 26C64 42 92 68 108 108", stroke: "bg", sw: 5 },
    { d: "M0 0C54 -6 100 14 128 40C96 46 44 38 0 0Z", fill: "accent", opacity: 0.55 },
    { d: "M0 0C-6 54 14 100 40 128C46 96 38 44 0 0Z", fill: "accent", opacity: 0.55 },
    { d: "M150 0C150 40 128 52 104 44", stroke: "accent", sw: 9 },
    { d: "M0 150C40 150 52 128 44 104", stroke: "accent", sw: 9 },
    { d: "M150 0A150 150 0 0 1 0 150", stroke: "accent", sw: 4 },
    { d: "M150 26A152 152 0 0 1 26 150", stroke: "accent", sw: 10, opacity: 0.85 },
    { d: "M150 72A110 110 0 0 0 72 150L150 150Z", fill: "accent" },
    { d: "M150 96A80 80 0 0 0 96 150L150 150Z", fill: "bg" },
    { oval: [150, 150, 34, 34], fill: "pop" },
  ];
  const flower = (x: number, y: number): Part[] => [
    ...[0, 90, 180, 270].flatMap((rotate) => at(quarter, x, y, { rotate })),
    { oval: [x, y, 30, 30], fill: "bg" },
    { oval: [x, y, 22, 22], fill: "pop" },
    { oval: [x, y, 9, 9], fill: "accent" },
  ];
  const joints: Part[] = [0, c, S].flatMap((p): Part[] => [
    { d: `M${p} 0L${p} ${S}`, stroke: "border", sw: 5 },
    { d: `M0 ${p}L${S} ${p}`, stroke: "border", sw: 5 },
  ]);
  return tile("Painted tiles", [
    ...[150, 450].flatMap((y) => [150, 450].flatMap((x) => flower(x, y))),
    ...joints,
  ]);
}
export const paintedTiles = whole(painted());

// ── dabs ──────────────────────────────────────────────────────────────────────

/** Short strokes of a flat brush, in loose rows. */
function dabs(): Art {
  const roll = dice(21);
  const inks: Ink[] = ["accent", "pop", "text", "accent", "muted"];
  const out: Part[] = [];
  for (let r = 0; r < 10; r++)
    for (let c = 0; c < 8; c++) {
      const w = roll(24, 32);
      const a = roll(-4, 4);
      const b = roll(-4, 4);
      const h = roll(9, 13);
      const dab: Part[] = [
        {
          d: `M${f(-w)} ${f(-h + a)}C${f(-w / 2)} ${f(-h - 5)} ${f(w / 2)} ${f(-h + b)} ${f(w)} ${f(-h + 2)}C${f(w + 5)} ${f(-h / 2)} ${f(w - 3)} ${f(h / 2)} ${f(w + 1)} ${f(h)}C${f(w / 2)} ${f(h + 4)} ${f(-w / 2)} ${f(h + a)} ${f(-w + 2)} ${f(h - 1)}C${f(-w - 5)} ${f(h / 3)} ${f(-w + 3)} ${f(-h / 3)} ${f(-w)} ${f(-h + a)}Z`,
          fill: inks[Math.floor(roll(0, 5))] as Ink,
        },
      ];
      out.push(
        ...wrap(
          dab,
          {
            x: 38 + c * 75 + (r % 2 ? 37 : 0) + roll(-5, 5),
            y: 30 + r * 60 + roll(-5, 5),
            rotate: roll(-32, 32),
          },
          60,
        ),
      );
    }
  return tile("Dabs", out);
}
export const brushDabs = whole(dabs());

// ── stairs ────────────────────────────────────────────────────────────────────

/** Blocks that are read as stairs going up or coming down. */
function stairs(): Art {
  const w = 50;
  const h = 100 / 3;
  const parts: Part[] = [];
  for (let r = -1; r < 13; r++)
    for (let c = -1; c < 7; c++) {
      const x = c * w * 2 + (((r % 2) + 2) % 2 ? w : 0);
      const y = r * 50;
      const lid = (r + c * 2 + 12) % 6 === 0;
      parts.push(
        {
          d: `M${x} ${y}L${x + w} ${f(y + h / 2)}L${x} ${f(y + h)}L${x - w} ${f(y + h / 2)}Z`,
          fill: lid ? "pop" : "surface",
        },
        {
          d: `M${x - w} ${f(y + h / 2)}L${x} ${f(y + h)}L${x} ${f(y + 50 + h)}L${x - w} ${f(y + 50 + h / 2)}Z`,
          fill: "accent",
        },
        {
          d: `M${x + w} ${f(y + h / 2)}L${x} ${f(y + h)}L${x} ${f(y + 50 + h)}L${x + w} ${f(y + 50 + h / 2)}Z`,
          fill: "text",
        },
      );
    }
  return tile("Stairs", parts);
}
export const stairways = whole(stairs());

// ── moths ─────────────────────────────────────────────────────────────────────

const wing: Part[] = [
  { d: "M4 -14C30 -62 74 -74 104 -66C106 -34 84 0 50 8C28 12 12 6 4 0Z", fill: "accent" },
  { d: "M4 0C26 10 58 14 68 40C60 66 34 74 18 58C8 44 4 22 4 0Z", fill: "pop" },
  { oval: [66, -36, 13, 13], fill: "bg" },
  { oval: [66, -36, 6, 6], fill: "surface" },
  { d: "M98 -58C96 -34 80 -10 52 -2", stroke: "surface", sw: 4 },
  { oval: [40, 40, 7, 7], fill: "bg" },
];
const moth: Part[] = [
  ...wing,
  ...wing.map((p): Part => ({ ...p, at: { x: 0, y: 0, scaleX: -1 } })),
  { d: "M0 -24C10 -22 9 40 0 62C-9 40 -10 -22 0 -24Z", fill: "surface" },
  { d: "M-7 0L7 0M-7 14L7 14M-6 28L6 28", stroke: "bg", sw: 4 },
  { d: "M2 -24C6 -44 20 -54 32 -56M-2 -24C-6 -44 -20 -54 -32 -56", stroke: "surface", sw: 3 },
];
/** Mirrored wings carry a placing of their own, so whole moths are only moved and scaled. */
const flown = (x: number, y: number, k: number): Part[] =>
  moth.map((p) => ({ ...p, at: { x, y, scaleX: (p.at?.scaleX ?? 1) * k, scaleY: k } }));
const crescent = (x: number, y: number): Part => ({
  d: `M${x} ${y - 20}A20 20 0 1 0 ${x + 14} ${y + 14}A16 16 0 0 1 ${x} ${y - 20}Z`,
  fill: "surface",
});
export const moths = whole(
  tile("Night moths", [
    ...flown(150, 150, 1.06),
    ...flown(450, 450, 1.06),
    ...flown(450, 150, 0.72),
    ...flown(150, 450, 0.72),
    ...[
      [300, 300],
      [300, 66],
      [66, 300],
      [534, 300],
      [300, 534],
    ].map(([x, y]) => crescent(x as number, y as number)),
    ...[
      [20, 20],
      [580, 20],
      [20, 580],
      [580, 580],
      [230, 380],
      [370, 220],
      [380, 370],
      [220, 232],
    ].map(([x, y]): Part => ({ oval: [x as number, y as number, 4, 4], fill: "surface" })),
  ]),
);

// ── woven check ───────────────────────────────────────────────────────────────

/** A cloth check: warp and weft in bands, crossing in twill. */
function check(): Art {
  const bands: [number, number, Ink, number][] = [
    [0, 120, "accent", 0.9],
    [150, 12, "surface", 0.9],
    [186, 12, "surface", 0.9],
    [270, 60, "text", 0.85],
    [390, 12, "pop", 1],
    [450, 90, "text", 0.45],
  ];
  const up: Part[] = bands.map(([x, w, ink, o]) => ({
    rect: [x, 0, w, S],
    fill: ink,
    opacity: o * 0.62,
  }));
  const across: Part[] = bands.map(([y, h, ink, o]) => ({
    rect: [0, y, S, h],
    fill: ink,
    opacity: o * 0.5,
  }));
  const twill: string[] = [];
  for (let k = -S; k < S; k += 10) twill.push(`M${k} ${S}L${k + S} 0`);
  return tile("Woven check", [
    ...up,
    ...across,
    { d: twill.join(""), stroke: "bg", sw: 2.4, opacity: 0.4 },
  ]);
}
export const wovenCheck = whole(check());

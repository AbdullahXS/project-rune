/** Illustrations, second shelf, second half. */
import { at, dice, type Ink, type Part } from "../art.ts";
import { disc, drawing, f, sheet } from "./drawing-kit.ts";
import type { Design } from "./kit.ts";

// ── over the viaduct ──────────────────────────────────────────────────────────

const hill = (
  w: number,
  h: number,
  y: number,
  a: number,
  turns: number,
  shift: number,
  fill: Ink,
  opacity?: number,
): Part => {
  let d = `M0 ${h}`;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const v =
      y -
      Math.sin(t * Math.PI * turns + shift) * a -
      Math.sin(t * Math.PI * turns * 2.3 + shift * 2) * a * 0.32;
    d += `L${f(t * w)} ${f(v)}`;
  }
  return { d: `${d}L${w} ${h}Z`, fill, ...(opacity !== undefined && { opacity }) };
};
export const viaduct: Design = drawing("Over the viaduct", (w, h) => {
  const deck = h * 0.52;
  const span = 190;
  const count = Math.ceil(w / span) + 1;
  const off = (w - count * span) / 2;
  const foot = h * 0.86;
  let arches = `M-10 ${deck}L${w + 10} ${deck}L${w + 10} ${foot}L-10 ${foot}Z`;
  for (let i = 0; i < count; i++) {
    const x = off + i * span;
    const r = (span - 44) / 2;
    arches += `M${f(x + 22)} ${foot + 4}L${f(x + 22)} ${f(deck + 40 + r)}A${r} ${r} 0 0 1 ${f(x + span - 22)} ${f(deck + 40 + r)}L${f(x + span - 22)} ${foot + 4}Z`;
  }
  const car = (x: number, first: boolean): Part[] =>
    first
      ? [
          {
            d: `M${x} ${deck - 20}L${x} ${deck - 96}C${x + 60} ${deck - 100} ${x + 150} ${deck - 96} ${x + 186} ${deck - 48}C${x + 196} ${deck - 32} ${x + 190} ${deck - 20} ${x + 180} ${deck - 20}Z`,
            fill: "accent",
          },
          {
            d: `M${x + 112} ${deck - 82}C${x + 140} ${deck - 78} ${x + 160} ${deck - 64} ${x + 168} ${deck - 52}L${x + 112} ${deck - 52}Z`,
            fill: "surface",
          },
          { rect: [x + 14, deck - 82, 78, 28, 6], fill: "surface" },
        ]
      : [
          { rect: [x, deck - 96, 226, 76, 8], fill: "accent" },
          ...[0, 1, 2, 3].map(
            (i): Part => ({ rect: [x + 14 + i * 52, deck - 82, 40, 28, 6], fill: "surface" }),
          ),
          { rect: [x, deck - 44, 226, 7], fill: "bg" },
        ];
  const head = w * 0.66;
  const cars = Array.from({ length: Math.ceil(head / 234) + 1 }, (_, i) =>
    car(head - (i + 1) * 234, false),
  ).flat();
  const roll = dice(9);
  const fir = (x: number, y: number, s: number): Part[] =>
    at(
      [
        { d: "M0 -110L30 -50L16 -52L40 0L-40 0L-16 -52L-30 -50Z", fill: "text" },
        { d: "M0 0L0 18", stroke: "text", sw: 9 },
      ],
      x,
      y,
      { scale: s },
    );
  return [
    sheet(w, h, "bg"),
    disc(w * 0.76, h * 0.25, 118, "pop"),
    hill(w, h, h * 0.42, 70, 2.2, 0.4, "border"),
    hill(w, h, h * 0.53, 80, 2.8, 2.1, "muted", 0.7),
    ...[0, 1, 2].map(
      (i): Part => ({
        d: `M${w * (0.18 + i * 0.07)} ${h * (0.17 + (i % 2) * 0.045)}q14 -18 26 0q12 -18 26 0`,
        stroke: "text",
        sw: 5,
      }),
    ),
    hill(w, h, h * 0.75, 50, 2.4, 3.6, "muted"),
    { d: arches, fill: "surface" },
    ...Array.from(
      { length: count },
      (_, i): Part => ({
        d: `M${f(off + i * span + 22)} ${foot}L${f(off + i * span + 22)} ${f(deck + 40 + (span - 44) / 2)}`,
        stroke: "border",
        sw: 14,
      }),
    ),
    { rect: [-10, deck - 8, w + 20, 22], fill: "border" },
    ...cars,
    ...car(head, true),
    { rect: [-10, deck - 20, w + 20, 10], fill: "text" },
    hill(w, h, h * 0.86, 34, 2.1, 5, "accent"),
    ...Array.from({ length: Math.round(w / 74) }, (_, i) =>
      fir(i * 74 + roll(0, 40), h * 0.9 + roll(-10, 70), roll(0.7, 1.5)),
    ).flat(),
    hill(w, h, h * 0.97, 16, 3, 1, "text"),
  ];
});

// ── nine fish ─────────────────────────────────────────────────────────────────

/** Fish swim to the left, about 320 wide, round their middle. */
const FISH: ((a: Ink, b: Ink, line: Ink) => Part[])[] = [
  // herring
  (a, b, line) => [
    {
      d: "M-150 0C-90 -46 40 -50 110 -8L158 -44C150 -14 150 14 158 44L110 8C40 50 -90 46 -150 0Z",
      fill: a,
    },
    { d: "M-20 -42C0 -66 30 -66 48 -60L36 -36ZM-10 40C4 58 24 58 36 54L28 36Z", fill: b },
    {
      d: "M-92 -22C-80 -8 -80 8 -92 22M-60 -16L70 -10M-60 0L88 0M-60 16L70 10",
      stroke: line,
      sw: 5,
    },
    disc(-116, -6, 8, line),
  ],
  // flounder
  (a, b, line) => [
    {
      d: "M-140 6C-110 -96 30 -112 104 -20L150 -48C140 -16 140 20 150 52L104 24C30 112 -110 104 -140 6Z",
      fill: b,
    },
    { d: "M-140 6C-104 -66 26 -78 104 -8L104 12C26 80 -104 76 -140 6Z", fill: a },
    ...[
      [-50, -24],
      [-10, 22],
      [24, -26],
      [50, 14],
      [-34, 40],
      [-70, 12],
      [8, -46],
    ].map(([x, y], i): Part => disc(x as number, y as number, 7 + (i % 3) * 4, b)),
    disc(-104, -12, 8, line),
    disc(-88, 2, 8, line),
  ],
  // angelfish
  (a, b, line) => [
    {
      d: "M-120 0C-80 -50 -20 -76 20 -150C44 -120 40 -70 60 -30L112 -50C104 -16 104 16 112 50L60 30C40 70 44 120 20 150C-20 76 -80 50 -120 0Z",
      fill: a,
    },
    { d: "M-52 -44L-28 -58L-28 58L-52 44ZM10 -110L34 -96L34 96L10 110Z", fill: b },
    disc(-88, -6, 8, line),
  ],
  // pike
  (a, b, line) => [
    {
      d: "M-168 6C-130 -10 -110 -32 -60 -34C10 -38 80 -30 124 -12L162 -40C154 -12 154 14 162 42L124 16C80 34 10 42 -60 38C-110 36 -130 18 -168 6Z",
      fill: a,
    },
    { d: "M58 -30C70 -62 100 -66 114 -56L104 -20ZM56 34C70 62 98 64 110 54L100 24Z", fill: b },
    ...Array.from(
      { length: 12 },
      (_, i): Part => ({ oval: [-56 + (i % 6) * 30, i < 6 ? -10 : 14, 9, 5], fill: b }),
    ),
    { d: "M-168 8L-116 10", stroke: line, sw: 4 },
    disc(-98, -10, 8, line),
  ],
  // puffer
  (a, b, line) => [
    ...Array.from({ length: 18 }, (_, i): Part => {
      const t = (i / 18) * Math.PI * 2;
      const p = (r: number, q: number) => `${f(Math.cos(q) * r - 10)} ${f(Math.sin(q) * r)}`;
      return { d: `M${p(88, t - 0.09)}L${p(120, t)}L${p(88, t + 0.09)}Z`, fill: b };
    }),
    { d: "M74 -14L132 -44C122 -14 122 14 132 44L74 14Z", fill: b },
    disc(-10, 0, 92, a),
    { d: "M-88 34C-56 84 36 84 68 34C30 52 -50 52 -88 34Z", fill: "surface" },
    { d: "M-104 8L-88 2L-104 -4", stroke: line, sw: 5 },
    disc(-62, -26, 17, "surface"),
    disc(-64, -26, 8, line === "surface" ? "text" : line),
  ],
  // eel
  (a, b, line) => [
    {
      d: "M-146 -34C-96 -70 -60 -10 -20 -6C30 0 44 -62 88 -46C130 -30 120 40 154 48",
      stroke: a,
      sw: 38,
    },
    {
      d: "M-104 -66C-70 -58 -52 -30 -20 -28C24 -24 40 -86 90 -70C140 -54 136 20 158 32",
      stroke: b,
      sw: 9,
    },
    disc(-144, -38, 7, line),
    { d: "M-162 -26L-140 -22", stroke: line, sw: 4 },
  ],
  // bream
  (a, b, line) => [
    {
      d: "M-138 10C-110 -60 -40 -96 30 -72C70 -58 92 -34 108 -12L152 -52C144 -16 146 20 154 56L108 18C80 58 30 82 -30 76C-90 70 -124 44 -138 10Z",
      fill: a,
    },
    { d: "M-64 -72C-30 -118 40 -114 72 -52C30 -82 -20 -88 -64 -72Z", fill: b },
    ...Array.from(
      { length: 12 },
      (_, i): Part => ({
        d: `M${-48 + (i % 4) * 36} ${-34 + Math.floor(i / 4) * 32}a16 16 0 0 1 0 30`,
        stroke: b,
        sw: 5,
      }),
    ),
    { d: "M-80 -44C-64 -14 -64 24 -80 52", stroke: line, sw: 5 },
    disc(-102, -8, 9, line),
  ],
  // sole of stripes
  (a, b, line) => [
    {
      d: "M-136 0C-110 -58 10 -70 96 -10L144 -36C136 -10 136 12 144 38L96 12C10 72 -110 60 -136 0Z",
      fill: a,
    },
    ...[-68, -34, 0, 34, 66].map(
      (x, i): Part => ({
        d: `M${x} ${-46 + Math.abs(i - 1.4) * 5}C${x + 14} -14 ${x + 14} 16 ${x} ${46 - Math.abs(i - 1.4) * 5}`,
        stroke: b,
        sw: 13,
      }),
    ),
    disc(-104, -8, 8, line),
  ],
  // skeleton
  (a, _b, line) => [
    { d: "M-150 4C-136 -40 -100 -46 -76 -40L-70 44C-100 50 -138 44 -150 4Z", fill: a },
    { d: "M-76 2L112 2", stroke: a, sw: 8 },
    ...[-46, -16, 14, 44, 72].map(
      (x, i): Part => ({
        d: `M${x + 10} ${-46 + i * 6}Q${x - 6} -20 ${x} 2Q${x - 6} 24 ${x + 10} ${50 - i * 6}`,
        stroke: a,
        sw: 7,
      }),
    ),
    { d: "M108 2L156 -42C146 -12 146 16 156 46Z", fill: a },
    disc(-116, -8, 10, line),
  ],
];
export const nineFish: Design = drawing("Nine fish", (w, h) => {
  const wide = w > h * 1.2;
  const cols = wide ? 3 : h > w * 1.2 ? 2 : 3;
  const list = cols === 2 ? FISH.slice(0, 8) : FISH;
  const rows = Math.ceil(list.length / cols);
  const cw = w / cols;
  const ch = h / rows;
  const plates: [Ink, Ink, Ink, Ink][] = [
    ["bg", "text", "accent", "bg"],
    ["accent", "bg", "pop", "text"],
    ["bg", "pop", "text", "text"],
    ["pop", "text", "accent", "pop"],
    ["bg", "accent", "text", "surface"],
    ["text", "pop", "accent", "text"],
    ["surface", "accent", "pop", "surface"],
    ["bg", "pop", "accent", "text"],
    ["text", "bg", "accent", "text"],
  ];
  return [
    sheet(w, h, "bg"),
    ...list.flatMap((fish, i) => {
      const [ground, a, b, line] = plates[
        cols === 2 ? ([0, 1, 3, 2, 4, 5, 6, 7][i] as number) : i
      ] as [Ink, Ink, Ink, Ink];
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      const s = Math.min(cw / 420, ch / 330);
      return [
        { rect: [x, y, cw + 1, ch + 1], fill: ground } as Part,
        ...at(fish(a, b, line), x + cw / 2, y + ch / 2, { scale: s, rotate: (i % 3) * 7 - 8 }),
      ];
    }),
  ];
});

// ── glasshouse at night ───────────────────────────────────────────────────────

const potted = (kind: number, leaf: Ink, pot: Ink): Part[] => {
  const base: Part = { d: "M-34 0L-26 -56L26 -56L34 0Z", fill: pot };
  if (kind === 0)
    return [
      ...[-60, -38, -14, 14, 38, 60].map(
        (a, i): Part => ({
          d: `M0 -50Q${a * 0.4} ${-150 - (i % 2) * 40} ${a * 2.1} ${-190 - (2.5 - Math.abs(i - 2.5)) * 46}Q${a * 1.2} -120 0 -50Z`,
          fill: leaf,
        }),
      ),
      base,
    ];
  if (kind === 1)
    return [
      { d: "M0 -50L0 -270", stroke: leaf, sw: 7 },
      ...[0, 1, 2, 3].flatMap((i): Part[] => [
        {
          d: `M0 ${-90 - i * 46}C-40 ${-94 - i * 46} -72 ${-118 - i * 46} -76 ${-150 - i * 46}C-36 ${-150 - i * 46} -8 ${-130 - i * 46} 0 ${-90 - i * 46}Z`,
          fill: leaf,
        },
        {
          d: `M0 ${-110 - i * 46}C40 ${-114 - i * 46} 72 ${-138 - i * 46} 76 ${-170 - i * 46}C36 ${-170 - i * 46} 8 ${-150 - i * 46} 0 ${-110 - i * 46}Z`,
          fill: leaf,
        },
      ]),
      base,
    ];
  if (kind === 2)
    return [
      { rect: [-24, -250, 48, 200, 24], fill: leaf },
      {
        d: "M-24 -130L-52 -130C-62 -130 -62 -170 -62 -186M24 -160L50 -160C62 -160 62 -196 62 -216",
        stroke: leaf,
        sw: 26,
      },
      disc(0, -254, 11, "pop"),
      base,
    ];
  return [
    { d: "M0 -50C-6 -120 4 -160 0 -210", stroke: leaf, sw: 8 },
    disc(0, -230, 62, leaf),
    ...[
      [-28, -246],
      [20, -262],
      [30, -216],
      [-14, -204],
      [0, -238],
    ].map(([x, y]): Part => disc(x as number, y as number, 11, "pop")),
    base,
  ];
};
export const glasshouse: Design = drawing("Glasshouse at night", (w, h) => {
  const gw = Math.min(w * 0.76, 1240);
  const x = (w - gw) / 2;
  const floor = h * 0.8;
  const eave = floor - Math.min(h * 0.4, 520);
  const ridge = eave - gw * 0.23;
  const panes = Math.round(gw / 124);
  const pw = gw / panes;
  const roll = dice(14);
  const roof = (px: number) => ridge + (Math.abs(px - w / 2) / (gw / 2)) * (eave - ridge);
  const pots = Math.round(gw / 150);
  const plants = Array.from({ length: pots }, (_, i) => ({
    x: x + 90 + (i * (gw - 180)) / (pots - 1),
    kind: (i * 3 + 1) % 4,
  }));
  const bush = (bx: number, r: number, ink: Ink): Part[] => [
    disc(bx, h * 0.84, r, ink),
    disc(bx + r * 0.8, h * 0.88, r * 0.8, ink),
    disc(bx - r * 0.8, h * 0.88, r * 0.75, ink),
  ];
  return [
    sheet(w, h, "bg"),
    ...Array.from(
      { length: 70 },
      (): Part => disc(roll(0, w), roll(0, h * 0.6), roll(1.5, 4), "text", roll(0.3, 0.9)),
    ),
    disc(w * 0.14, h * 0.16, 52, "text"),
    disc(w * 0.14 + 22, h * 0.16 - 12, 46, "bg"),
    ...bush(w * 0.02, 190, "border"),
    ...bush(w * 0.98, 230, "border"),
    { rect: [0, floor, w, h - floor], fill: "surface" },
    // light on the lawn
    {
      d: `M${x} ${floor}L${x + gw} ${floor}L${x + gw + 170} ${h}L${x - 170} ${h}Z`,
      fill: "accent",
      opacity: 0.32,
    },
    {
      d: `M${x} ${floor}L${x} ${f(eave)}L${w / 2} ${f(ridge)}L${x + gw} ${f(eave)}L${x + gw} ${floor}Z`,
      fill: "accent",
    },
    ...plants.flatMap((p, i) =>
      at(
        potted(p.kind, i % 2 ? "border" : "muted", i % 3 ? "pop" : "surface"),
        p.x,
        floor - (i % 2 ? 96 : 0),
        { scale: i % 2 ? 0.92 : 1.24 },
      ),
    ),
    { rect: [x, floor - 100, gw, 9], fill: "bg" },
    // hanging lamps
    ...[0.3, 0.5, 0.7].flatMap((t): Part[] => {
      const lx = x + gw * t;
      return [
        { d: `M${f(lx)} ${f(roof(lx))}L${f(lx)} ${f(eave + 40)}`, stroke: "bg", sw: 4 },
        {
          d: `M${f(lx - 34)} ${f(eave + 66)}C${f(lx - 30)} ${f(eave + 36)} ${f(lx + 30)} ${f(eave + 36)} ${f(lx + 34)} ${f(eave + 66)}Z`,
          fill: "bg",
        },
        disc(lx, eave + 70, 14, "text"),
      ];
    }),
    // glazing bars
    ...Array.from({ length: panes + 1 }, (_, i): Part => {
      const px = x + i * pw;
      return {
        d: `M${f(px)} ${floor}L${f(px)} ${f(roof(px))}`,
        stroke: "bg",
        sw: i % panes ? 6 : 13,
      };
    }),
    {
      d: `M${x} ${f(eave)}L${x + gw} ${f(eave)}M${x} ${f((eave + floor) / 2)}L${x + gw} ${f((eave + floor) / 2)}`,
      stroke: "bg",
      sw: 6,
    },
    {
      d: `M${x - 16} ${f(eave + 6)}L${w / 2} ${f(ridge)}L${x + gw + 16} ${f(eave + 6)}`,
      stroke: "bg",
      sw: 15,
    },
    { d: `M${w / 2} ${f(ridge)}L${w / 2} ${f(ridge - 54)}`, stroke: "bg", sw: 9 },
    { rect: [x - 14, floor - 6, gw + 28, 20], fill: "bg" },
    // somebody waters late
    ...at(
      [
        { d: "M-26 0L-20 -92C-20 -126 24 -126 26 -92L30 0Z", fill: "bg" },
        disc(4, -142, 21, "bg"),
        { d: "M14 -100L58 -70L84 -76", stroke: "bg", sw: 13 },
        { d: "M78 -92L120 -92L116 -56L82 -56ZM118 -70L150 -96", fill: "bg", stroke: "bg", sw: 6 },
        {
          d: "M152 -94C162 -80 166 -64 168 -44M148 -92C152 -74 154 -60 154 -40",
          stroke: "text",
          sw: 3,
        },
      ],
      x + gw * 0.44,
      floor,
      { scale: 1.36 },
    ),
  ];
});

// ── the light in the storm ────────────────────────────────────────────────────

export const lighthouse: Design = drawing("Light in the storm", (w, h) => {
  const cx = w * (w > h ? 0.64 : 0.6);
  const sea = h * 0.6;
  const top = h * 0.17;
  const k = (sea - top) / 520;
  const row = (y: number, r: number, ink: Ink, line: Ink, shift: number): Part[] => {
    const out: Part[] = [];
    for (let x = -r + shift; x < w + r; x += r * 1.62) {
      const a = (q: number) =>
        `M${f(x - r * q)} ${f(y)}A${f(r * q)} ${f(r * q)} 0 0 1 ${f(x + r * q)} ${f(y)}`;
      out.push(
        { d: `${a(1)}L${f(x + r)} ${f(y + r * 1.2)}L${f(x - r)} ${f(y + r * 1.2)}Z`, fill: ink },
        { d: a(0.96), stroke: line, sw: r * 0.075 },
        { d: a(0.72), stroke: line, sw: r * 0.05 },
        { d: a(0.48), stroke: line, sw: r * 0.05 },
        { d: a(0.24), stroke: line, sw: r * 0.05 },
      );
    }
    return out;
  };
  const rain: string[] = [];
  const roll = dice(77);
  for (let i = 0; i < w / 14; i++) {
    const x = roll(0, w * 1.1);
    const y = roll(-20, sea);
    rain.push(`M${f(x)} ${f(y)}l-16 54`);
  }
  const lamp = top + 46 * k;
  return [
    sheet(w, h, "bg"),
    {
      d: `M${f(cx)} ${f(lamp)}L-20 ${f(lamp - h * 0.2)}L-20 ${f(lamp + h * 0.2)}Z`,
      fill: "pop",
      opacity: 0.9,
    },
    {
      d: `M${f(cx)} ${f(lamp)}L${w + 20} ${f(lamp - h * 0.09)}L${w + 20} ${f(lamp + h * 0.09)}Z`,
      fill: "pop",
      opacity: 0.9,
    },
    { d: rain.join(""), stroke: "surface", sw: 3, opacity: 0.45 },
    ...row(sea + 30, 92, "border", "surface", 30),
    {
      d: `M${f(cx - 250)} ${sea + 130}C${f(cx - 210)} ${sea - 10} ${f(cx - 120)} ${sea - 40} ${f(cx - 60)} ${sea - 26}L${f(cx + 80)} ${sea - 36}C${f(cx + 170)} ${sea - 20} ${f(cx + 230)} ${sea + 30} ${f(cx + 280)} ${sea + 130}Z`,
      fill: "text",
    },
    ...at(
      [
        { d: "M-66 520L-42 110L42 110L66 520Z", fill: "surface" },
        {
          d: "M-46.7 190L46.7 190L51.4 270L-51.4 270ZM-56 350L56 350L60.8 430L-60.8 430Z",
          fill: "accent",
        },
        { rect: [-58, 96, 116, 16, 3], fill: "text" },
        { rect: [-32, 16, 64, 80], fill: "pop" },
        { d: "M-32 16L-32 96M0 16L0 96M32 16L32 96", stroke: "text", sw: 6 },
        { d: "M-46 18C-40 -22 40 -22 46 18Z", fill: "accent" },
        { d: "M0 -14L0 -46", stroke: "text", sw: 6 },
        { rect: [-14, 292, 28, 40, 14], fill: "text" },
        { d: "M-20 520L-20 472C-20 448 20 448 20 472L20 520Z", fill: "text" },
      ],
      cx,
      top,
      { scale: k },
    ),
    ...row(sea + 120, 112, "accent", "surface", 0),
    // a boat that knows where it is going
    ...at(
      [
        { d: "M-92 0L104 0C92 44 70 60 40 60L-50 60C-76 58 -88 34 -92 0Z", fill: "text" },
        { rect: [-46, -54, 74, 54, 4], fill: "surface" },
        { rect: [-34, -40, 20, 20, 3], fill: "pop" },
        { rect: [-6, -40, 20, 20, 3], fill: "pop" },
        { d: "M56 0L56 -110", stroke: "text", sw: 7 },
        { d: "M56 -108L92 -96L56 -84Z", fill: "accent" },
      ],
      w * 0.24,
      sea + 96,
      { rotate: -13, scale: 1.1 },
    ),
    ...row(sea + 235, 138, "text", "surface", 70),
    ...row(sea + 370, 168, "accent", "surface", 0),
    ...row(sea + 540, 190, "text", "surface", 120),
    ...(h > 1400 ? row(sea + 720, 220, "accent", "surface", 0) : []),
  ];
});

// ── table for six ─────────────────────────────────────────────────────────────

export const longTable: Design = drawing("Long table", (w, h) => {
  const wide = w >= h;
  const L = wide ? w : h;
  const seats = Math.max(3, Math.round(L / 430));
  const step = L / seats;
  // Drawn lying down; a tall sheet is turned at the end.
  const B = wide ? h : w;
  const plate = (x: number, y: number, food: number): Part[] => {
    const foods: Part[][] = [
      // a fish and a lemon
      [
        {
          d: "M-70 0C-40 -30 26 -32 58 -4L86 -22C80 -6 80 10 86 24L58 6C26 32 -40 30 -70 0Z",
          fill: "accent",
        },
        { d: "M-36 -16C-28 -6 -28 6 -36 16M-16 -4L44 -2", stroke: "surface", sw: 4 },
        disc(-50, -4, 4, "surface"),
        disc(34, 48, 19, "pop"),
        { d: "M34 33L34 63M21 41L47 55M47 41L21 55", stroke: "surface", sw: 3 },
      ],
      // beetroot
      [
        disc(-24, -14, 34, "accent"),
        disc(26, 4, 30, "accent"),
        disc(-12, 36, 26, "accent"),
        disc(-24, -14, 20, "text", 0.25),
        disc(26, 4, 17, "text", 0.25),
        disc(-12, 36, 14, "text", 0.25),
        { d: "M36 -40C60 -56 72 -40 62 -24C50 -18 38 -24 36 -40Z", fill: "muted" },
      ],
      // noodles
      [
        ...[52, 42, 32, 22, 12].map(
          (r, i): Part => ({ oval: [i * 2 - 4, i - 2, r, r * 0.86], stroke: "pop", sw: 7 }),
        ),
        disc(20, -14, 13, "accent"),
        disc(-22, 14, 11, "accent"),
        { d: "M-10 -30C-2 -48 16 -46 18 -36C8 -26 -4 -24 -10 -30Z", fill: "muted" },
      ],
      // egg on greens
      [
        {
          d: "M-56 10C-70 -40 -20 -66 10 -50C54 -58 74 -10 54 20C48 58 -10 64 -30 46C-50 46 -58 30 -56 10Z",
          fill: "muted",
        },
        {
          d: "M-30 6C-38 -26 -4 -38 16 -28C42 -30 46 4 32 18C18 36 -26 34 -30 6Z",
          fill: "surface",
        },
        disc(4, -4, 14, "pop"),
      ],
    ];
    return [
      { oval: [x + 6, y + 9, 128, 128], fill: "text", opacity: 0.22 },
      disc(x, y, 126, "surface"),
      { oval: [x, y, 90, 90], stroke: "border", sw: 4 },
      ...at(foods[food % 4] as Part[], x, y, { rotate: food * 37 }),
    ];
  };
  const fork = (x: number, y: number, up: number): Part[] =>
    at(
      [
        {
          d: "M0 90L0 -20M-13 -84L-13 -44C-13 -24 13 -24 13 -44L13 -84M0 -84L0 -30",
          stroke: "bg",
          sw: 7,
        },
      ],
      x,
      y,
      { rotate: up },
    );
  const knife = (x: number, y: number, up: number): Part[] =>
    at([{ d: "M-5 90L-5 0C-14 -40 -4 -84 8 -90L8 90Z", fill: "bg" }], x, y, { rotate: up });
  const out: Part[] = [{ rect: [0, 0, L, B], fill: "accent" }];
  // checked cloth
  const c = 60;
  for (let x = 0; x < L; x += c * 2) out.push({ rect: [x, 0, c, B], fill: "text", opacity: 0.16 });
  for (let y = 0; y < B; y += c * 2) out.push({ rect: [0, y, L, c], fill: "text", opacity: 0.16 });
  for (let i = 0; i < seats; i++) {
    const x = step * (i + 0.5);
    out.push(...plate(x, 210, i), ...fork(x - 170, 210, 180), ...knife(x + 168, 210, 180));
    out.push(
      ...plate(x, B - 210, i * 3 + 2),
      ...fork(x + 170, B - 210, 0),
      ...knife(x - 168, B - 210, 0),
    );
    // glasses from above
    for (const [gx, gy, ink] of [
      [x + step / 2 - 30, 390, "pop"],
      [x - 100, B - 398, "text"],
    ] as [number, number, Ink][])
      if (gx < L - 40)
        out.push(
          { oval: [gx + 4, gy + 6, 45, 45], fill: "text", opacity: 0.22 },
          disc(gx, gy, 43, "surface", 0.75),
          disc(gx, gy, 33, ink),
          {
            d: `M${gx - 20} ${gy - 14}A25 25 0 0 1 ${gx - 2} ${gy - 25}`,
            stroke: "surface",
            sw: 5,
          },
        );
  }
  const m = B / 2;
  // bread, bowl and flowers down the middle
  out.push(
    ...at(
      [
        { rect: [-190, -70, 380, 140, 18], fill: "border" },
        {
          d: "M-150 0C-150 -56 -90 -60 0 -60C90 -60 150 -56 150 0C150 56 90 58 0 58C-90 58 -150 56 -150 0Z",
          fill: "pop",
        },
        { d: "M-96 -34L-72 34M-40 -38L-16 38M16 -38L40 38M72 -34L96 34", stroke: "surface", sw: 9 },
      ],
      L * 0.3,
      m,
      { rotate: -7 },
    ),
    ...at(
      [
        { oval: [6, 10, 112, 112], fill: "text", opacity: 0.22 },
        disc(0, 0, 110, "text"),
        disc(0, 0, 92, "muted"),
        ...Array.from(
          { length: 11 },
          (_, i): Part =>
            disc(
              Math.cos(i * 2.4) * (18 + i * 5.4),
              Math.sin(i * 2.4) * (18 + i * 5.4),
              17,
              i % 3 ? "pop" : "surface",
            ),
        ),
      ],
      L * 0.62,
      m,
    ),
    ...at(
      [
        ...Array.from(
          { length: 9 },
          (_, i): Part => ({
            d: "M0 0C26 -30 24 -78 0 -96C-24 -78 -26 -30 0 0Z",
            fill: i % 2 ? "surface" : "pop",
            at: { x: 0, y: 0, rotate: i * 40 },
          }),
        ),
      ],
      0,
      0,
    ).map((p, i) => ({ ...p, at: { x: L * 0.86, y: m, rotate: i * 40, scaleX: 1, scaleY: 1 } })),
    disc(L * 0.86, m, 26, "text"),
  );
  if (wide) return out;
  // Turned by a quarter: what lay at x lies at y.
  return out.map(
    (p): Part => ({
      ...p,
      at: {
        x: w - (p.at?.y ?? 0),
        y: p.at?.x ?? 0,
        rotate: (p.at?.rotate ?? 0) + 90,
        scaleX: p.at?.scaleX ?? 1,
        scaleY: p.at?.scaleY ?? 1,
      },
    }),
  );
});

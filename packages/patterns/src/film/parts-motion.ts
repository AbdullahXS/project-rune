/** Moving pieces: ways from one picture to the next, and signs that carry a beat. */
import type { Vec2 } from "@rune/document";
import { dice, type Ink } from "../art.ts";
import type { LayerPart } from "./part-kit.ts";
import { corners, curve, loops, type Reel, settle, steady } from "./reel.ts";

const both = ["motion", "video"] as const;
const only = ["motion"] as const;
const ink = (name: Ink) => ({ token: `color.${name}` }) as const;
type Ease = [number, number];
const soft: Ease = [0.7, 0];
const land: Ease = [0.2, 1];
/** Comes, covers, goes: three places at four moments. */
const pass = <T>(r: Reel, t: readonly [number, number, number, number], a: T, b: T, c: T) => ({
  v: b,
  keys: [
    { t: r.frame(t[0]), v: a, out: soft },
    { t: r.frame(t[1]), v: b, in: land },
    { t: r.frame(t[2]), v: b, out: soft },
    { t: r.frame(t[3]), v: c, in: land },
  ],
});
/** A drawn line is taken up again from where it began. */
function takeUp(r: Reel, id: string, from: number, to: number) {
  const layer = r.made().layers.find((l) => l.id === id);
  if (layer?.type === "shape" && layer.props.trim)
    layer.props.trim.start = settle(r.frame(from), 0, r.frame(to), 1);
}
const strong = (r: Reel) => Math.max(...r.theme.fonts.display.weights.filter((w) => w <= 800));

// ── from one picture to the next: the cut lies underneath, in the middle ──────

const curtain: LayerPart = {
  id: "part-curtain",
  name: "Curtain of stripes",
  group: "Changes",
  words: "transition wipe bars cover",
  suits: both,
  seconds: 2,
  build(r) {
    const { W, H } = r;
    const n = W > H ? 8 : 5;
    const w = W / n;
    const inks: Ink[] = ["accent", "text", "pop", "accent"];
    for (let i = 0; i < n; i++) {
      const lag = i * 0.055;
      const x = w * (i + 0.5);
      r.add(
        "shape",
        { name: `Stripe ${i + 1}`, in: 0 },
        { size: { v: [w + 1, H + 2] }, fill: { v: ink(inks[(i * 3) % 4] as Ink) } },
        {
          position: pass<Vec2>(
            r,
            [lag, 0.5 + lag, 1 + lag, 1.5 + lag],
            [x, -H * 0.52],
            [x, H / 2],
            [x, H * 1.52],
          ),
        },
      );
    }
  },
};

const iris: LayerPart = {
  id: "part-iris",
  name: "Three circles",
  group: "Changes",
  words: "transition iris round cover",
  suits: both,
  seconds: 2,
  build(r) {
    const k = (Math.hypot(r.W, r.H) * 1.02) / 100;
    (["pop", "accent", "text"] as Ink[]).forEach((fill, i) => {
      const t = i * 0.14;
      r.add(
        "shape",
        { name: `Circle ${i + 1}`, in: t, out: i < 2 ? 1.1 : 2 },
        { shape: "ellipse", size: { v: [100, 100] }, fill: { v: ink(fill) } },
        {
          scale:
            i < 2
              ? settle<Vec2>(r.frame(t), [0.001, 0.001], r.frame(t + 0.75), [k, k])
              : pass<Vec2>(r, [t, 0.98, 1.2, 2], [0.001, 0.001], [k, k], [0.001, 0.001]),
        },
      );
    });
  },
};

const tiles: LayerPart = {
  id: "part-tiles",
  name: "Turning tiles",
  group: "Changes",
  words: "transition grid squares mosaic",
  suits: both,
  seconds: 2,
  build(r) {
    const { W, H } = r;
    const side = Math.max(W, H) / 8;
    const [nx, ny] = [Math.ceil(W / side - 0.01), Math.ceil(H / side - 0.01)];
    const roll = dice(31);
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const lag = ((x + (ny - 1 - y)) / (nx + ny)) * 0.45 + roll(0, 0.1);
        const t = [lag, lag + 0.35, lag + 1.05, lag + 1.4] as const;
        const pick = roll();
        r.add(
          "shape",
          { name: `Tile ${y * nx + x + 1}`, in: 0 },
          {
            size: { v: [side + 1, side + 1] },
            fill: { v: ink(pick > 0.88 ? "pop" : pick > 0.76 ? "text" : "accent") },
          },
          {
            position: { v: [(x + 0.5) * side, (y + 0.5) * side] },
            scale: pass<Vec2>(r, t, [0, 0], [1, 1], [0, 0]),
            rotation: pass(r, t, -90, 0, 90),
          },
        );
      }
  },
};

const stroke: LayerPart = {
  id: "part-broad-stroke",
  name: "One broad stroke",
  group: "Changes",
  words: "transition paint brush zigzag cover",
  suits: both,
  seconds: 2.4,
  build(r) {
    const { W, H } = r;
    const rows = W > H ? 4 : 6;
    const w = H / rows;
    const points: Vec2[] = [];
    for (let i = 0; i < rows; i++) {
      const y = (i + 0.5) * w;
      const [a, b] = i % 2 ? [W + w * 0.3, -w * 0.3] : [-w * 0.3, W + w * 0.3];
      points.push([a, y + w * 0.12], [W / 2, y], [b, y - w * 0.12]);
    }
    const id = r.stroke({ name: "Stroke", in: 0 }, curve(points), {
      ink: "accent",
      width: w * 1.5,
      over: 1.1,
    });
    takeUp(r, id, 1.25, 2.35);
  },
};

// ── words ─────────────────────────────────────────────────────────────────────

const swash: LayerPart = {
  id: "part-swash",
  name: "Word with a stroke",
  group: "Words",
  words: "title underline handwritten emphasis",
  suits: both,
  seconds: 4,
  build(r) {
    const { W, H, u } = r;
    const word = "Finally";
    const size = r.most([word], W * 0.72, u * 34, 700, -0.04);
    const y = H / 2 - size * 0.55;
    const half = Math.min(W * 0.36, size * 1.55);
    r.stroke(
      { name: "Stroke", in: 0.45 },
      curve([
        [W / 2 - half, y + size * 1.02],
        [W / 2 - half * 0.2, y + size * 0.93],
        [W / 2 + half, y + size * 0.96],
        [W / 2 + half * 0.4, y + size * 1.06],
        [W / 2 - half * 0.3, y + size * 1.14],
        [W / 2 + half * 0.5, y + size * 1.17],
      ]),
      { ink: "pop", width: size * 0.07, over: 0.8 },
    );
    r.letters({ name: word, in: 0 }, word, [W / 2, y], {
      size,
      weight: 700,
      centre: true,
      ink: "accent",
      over: 0.6,
      from: [0, 0.7],
      rotate: 8,
      tracking: -0.04,
    });
  },
};

const marquee: LayerPart = {
  id: "part-bands",
  name: "Bands of words",
  group: "Words",
  words: "marquee loop text stripe running",
  suits: only,
  seconds: 6,
  build(r) {
    const { W, H, u, comp } = r;
    const size = u * 11;
    const phrase = "open late  /  ";
    // The largest size at which the phrase is one pixel wide tells its width in em.
    const long = size / r.most([phrase], 1, 1, strong(r), -0.02);
    const across = Math.hypot(W, H) * 1.3;
    const n = Math.ceil(across / long) + 1;
    for (const [i, fill, words, turn] of [
      [0, "pop", "text", 7],
      [1, "accent", "onAccent", -7],
    ] as const) {
      const base = r.add(
        "null",
        { name: `Band ${i + 1}`, in: 0 },
        {},
        { position: { v: [W / 2, H / 2 + (i ? 9 : -9) * u] }, rotation: { v: turn } },
      );
      const on = { parentId: base };
      r.add(
        "shape",
        { name: "Band", in: 0 },
        { size: { v: [across, size * 1.5] }, fill: { v: ink(fill) } },
        { position: { v: [0, 0] } },
        on,
      );
      const [a, b] = [(-n * long) / 2, (-n * long) / 2 - long];
      r.add(
        "text",
        { name: "Words", in: 0 },
        {
          text: phrase.repeat(n + 1).slice(0, -5),
          font: { token: "font.display" },
          weight: strong(r),
          size: { v: Math.round(size) },
          align: "left",
          fill: { v: ink(words) },
          tracking: { v: -0.02 },
        },
        {
          position: steady<Vec2>(0, [i ? b : a, size * 0.35], comp.duration, [
            i ? a : b,
            size * 0.35,
          ]),
        },
        on,
      );
    }
  },
};

const stamp: LayerPart = {
  id: "part-stamp",
  name: "Stamp",
  group: "Words",
  words: "seal press sold out approved mark",
  suits: both,
  seconds: 3,
  build(r) {
    const { W, H, u } = r;
    const base = r.add(
      "null",
      { name: "Stamp", in: 0 },
      {},
      {
        position: { v: [W / 2, H / 2] },
        rotation: settle(0, -24, r.frame(0.24), -9),
        scale: settle<Vec2>(0, [2.6, 2.6], r.frame(0.24), [1, 1]),
      },
    );
    const [w, h] = [u * 62, u * 25];
    const on = { parentId: base };
    for (const [name, less, line] of [
      ["Outer frame", 0, 1.5],
      ["Inner frame", 4.4, 0.45],
    ] as const)
      r.add(
        "shape",
        { name, in: 0 },
        {
          size: { v: [w - u * less, h - u * less] },
          radius: { v: u * (2.4 - less / 4) },
          fill: null,
          stroke: { v: ink("accent") },
          strokeWidth: { v: u * line },
        },
        { position: { v: [0, 0] } },
        on,
      );
    const size = r.most(["SOLD OUT"], w * 0.82, h * 0.8, strong(r), 0.01);
    r.add(
      "text",
      { name: "Words", in: 0 },
      {
        text: "SOLD OUT",
        font: { token: "font.display" },
        weight: strong(r),
        size: { v: Math.round(size) },
        align: "center",
        fill: { v: ink("accent") },
        tracking: { v: 0.01 },
      },
      { position: { v: [0, size * 0.35] } },
      on,
    );
  },
};

// ── signs with a beat ─────────────────────────────────────────────────────────

const burst: LayerPart = {
  id: "part-burst",
  name: "Burst of lines",
  group: "Accents",
  words: "pop explosion emphasis rays spark",
  suits: both,
  seconds: 1.2,
  build(r) {
    const { W, H, u } = r;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.1;
      const at = (d: number): Vec2 => [W / 2 + Math.cos(a) * d * u, H / 2 + Math.sin(a) * d * u];
      const id = r.stroke(
        { name: `Line ${i + 1}`, in: 0, out: 1 },
        corners([at(10), at(i % 2 ? 36 : 28)]),
        { ink: i % 2 ? "accent" : "pop", width: u * 1.3, over: 0.45 },
      );
      takeUp(r, id, 0.15, 0.8);
    }
  },
};

const ripple: LayerPart = {
  id: "part-ripples",
  name: "Ripples",
  group: "Accents",
  words: "rings radar signal water sonar",
  suits: both,
  seconds: 4,
  build(r) {
    const { W, H, u } = r;
    const middle: Vec2 = [W / 2, H / 2];
    for (let i = 0; i < 5; i++) {
      const t = r.frame(i * 0.5);
      const end = r.frame(t + 1.9);
      r.add(
        "shape",
        { name: `Ring ${i + 1}`, in: t, out: end },
        {
          shape: "ellipse",
          size: steady<Vec2>(t, [u * 4, u * 4], end, [u * 88, u * 88]),
          fill: null,
          stroke: { v: ink(i % 2 ? "pop" : "accent") },
          strokeWidth: steady(t, u * 2.6, end, u * 0.3),
        },
        { position: { v: middle }, opacity: steady(t, 1, end, 0) },
      );
    }
    r.add(
      "shape",
      { name: "Middle", in: 0 },
      { shape: "ellipse", size: { v: [u * 5, u * 5] }, fill: { v: ink("accent") } },
      { position: { v: middle }, scale: settle<Vec2>(0, [0.01, 0.01], r.frame(0.4), [1, 1]) },
    );
  },
};

const bars: LayerPart = {
  id: "part-bars",
  name: "Dancing bars",
  group: "Accents",
  words: "equaliser sound music audio loop",
  suits: both,
  seconds: 4,
  build(r) {
    const { W, H, u, comp } = r;
    const n = 9;
    const roll = dice(17);
    for (let i = 0; i < n; i++) {
      const tall = 1 - Math.abs(i - (n - 1) / 2) / n;
      const highs = Array.from({ length: 5 }, () => u * 60 * tall * roll(0.25, 1));
      r.add(
        "shape",
        { name: `Bar ${i + 1}`, in: 0 },
        {
          size: loops(
            comp.duration,
            2,
            highs.map((h): Vec2 => [u * 3.4, h]),
          ),
          radius: { v: u * 1.7 },
          fill: { v: ink(i % 4 === 2 ? "pop" : "accent") },
        },
        { position: { v: [W / 2 + (i - (n - 1) / 2) * u * 6, H / 2] } },
      );
    }
  },
};

const beads: LayerPart = {
  id: "part-beads",
  name: "Beads on a ring",
  group: "Accents",
  words: "loader waiting spinner dots orbit loop",
  suits: only,
  seconds: 4,
  build(r) {
    const { W, H, u, comp } = r;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const from = (i / n) * 90;
      const base = r.add(
        "null",
        { name: `Arm ${i + 1}`, in: 0 },
        {},
        {
          position: { v: [W / 2, H / 2] },
          rotation: {
            v: from,
            keys: [
              { t: 0, v: from },
              { t: r.frame(0.05 + i * 0.07), v: from, out: [0.6, 0] },
              { t: r.frame(comp.duration - 0.55 + i * 0.07), v: from + 360, in: [0.4, 1] },
              { t: comp.duration, v: from + 360 },
            ],
          },
        },
      );
      const d = u * (2.2 + i * 0.85);
      r.add(
        "shape",
        { name: `Bead ${i + 1}`, in: 0 },
        {
          shape: "ellipse",
          size: { v: [d, d] },
          fill: { v: ink(i === n - 1 ? "pop" : "accent") },
        },
        { position: { v: [0, -u * 21] } },
        { parentId: base },
      );
    }
  },
};

const paper: LayerPart = {
  id: "part-paper-rain",
  name: "Paper rain",
  group: "Accents",
  words: "confetti party celebrate falling",
  suits: both,
  seconds: 5,
  build(r) {
    const { W, H, u, comp } = r;
    const roll = dice(77);
    const inks: Ink[] = ["accent", "pop", "text", "accent", "pop"];
    for (let i = 0; i < 46; i++) {
      const x = roll(0, W);
      const t = roll(0, 1.3);
      const end = Math.min(comp.duration, t + roll(2.4, 3.6));
      const sway = roll(-14, 14) * u;
      const s = u * roll(1.6, 3.4);
      const round = roll() > 0.8;
      r.add(
        "shape",
        { name: `Paper ${i + 1}`, in: t, out: end },
        {
          shape: round ? "ellipse" : "rect",
          size: { v: [s, round ? s : s * 1.7] },
          fill: { v: ink(inks[i % 5] as Ink) },
        },
        {
          position: {
            v: [x, H],
            keys: [
              { t: r.frame(t), v: [x, -u * 6] },
              { t: r.frame((t + end) / 2), v: [x + sway, H * 0.47] },
              { t: r.frame(end), v: [x - sway * 0.4, H + u * 6] },
            ],
          },
          rotation: steady(r.frame(t), 0, r.frame(end), roll(-340, 340)),
          // Seen from the edge now and then, as paper that turns over.
          scale: {
            v: [1, 1],
            keys: Array.from({ length: 7 }, (_, k) => ({
              t: r.frame(t + ((end - t) * k) / 6),
              v: [k % 2 ? 0.15 : 1, 1] as Vec2,
            })),
          },
        },
      );
    }
  },
};

// ── grounds ───────────────────────────────────────────────────────────────────

const PLUS = [
  [-1, -3],
  [1, -3],
  [1, -1],
  [3, -1],
  [3, 1],
  [1, 1],
  [1, 3],
  [-1, 3],
  [-1, 1],
  [-3, 1],
  [-3, -1],
  [-1, -1],
] as const;
const crosses: LayerPart = {
  id: "part-crosses",
  name: "Field of crosses",
  group: "Grounds",
  words: "background pattern grid loop turning",
  suits: only,
  seconds: 6,
  build(r) {
    const { W, H, comp } = r;
    const T = comp.duration;
    const side = Math.max(W, H) / 8;
    const [nx, ny] = [Math.ceil(W / side), Math.ceil(H / side)];
    r.block({ name: "Ground", in: 0, move: "cut" }, "accent", { x: 0, y: 0, w: W, h: H });
    const shape = corners(
      PLUS.map(([a, b]): Vec2 => [a * side * 0.09, b * side * 0.09]),
      true,
    );
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const lag = 0.05 + ((x + y) / (nx + ny)) * T * 0.5;
        r.add(
          "shape",
          { name: `Cross ${y * nx + x + 1}`, in: 0 },
          {
            shape: "path",
            path: { v: shape },
            fill: { v: ink((x * 2 + y) % 5 === 0 ? "pop" : "onAccent") },
          },
          {
            position: {
              v: [W / 2 + (x - (nx - 1) / 2) * side, H / 2 + (y - (ny - 1) / 2) * side],
            },
            rotation: {
              v: 0,
              keys: [
                { t: r.frame(lag), v: 0, out: soft },
                { t: r.frame(lag + T * 0.4), v: 90, in: land },
              ],
            },
          },
        );
      }
  },
};

const swell: LayerPart = {
  id: "part-swell",
  name: "Swell",
  group: "Grounds",
  words: "background waves sea loop calm",
  suits: only,
  seconds: 8,
  build(r) {
    const { W, H, comp } = r;
    r.block({ name: "Air", in: 0, move: "cut" }, "bg", { x: 0, y: 0, w: W, h: H });
    const rows: [Ink, number, number, 1 | -1][] = [
      ["pop", 0.42, 0.05, 1],
      ["accent", 0.58, 0.045, -1],
      ["text", 0.76, 0.04, 1],
    ];
    rows.forEach(([fill, y, high, way], i) => {
      const long = W * (0.7 - i * 0.1);
      const n = Math.ceil(W / long) + 2;
      const wave = curve(
        Array.from(
          { length: n * 4 + 1 },
          (_, k): Vec2 => [(k / 4) * long, ([0, -1, 0, 1][k % 4] as number) * H * high],
        ),
      );
      const deep = H * (1 - y + high * 2);
      const points = [...wave.points, { p: [n * long, deep] }, { p: [0, deep] }];
      const from = way > 0 ? -long : 0;
      r.add(
        "shape",
        { name: `Wave ${i + 1}`, in: 0 },
        {
          shape: "path",
          path: { v: { closed: true, points: points as typeof wave.points } },
          fill: { v: ink(fill) },
        },
        { position: steady<Vec2>(0, [from, H * y], comp.duration, [from + way * long, H * y]) },
      );
    });
  },
};

export const MOTION_PARTS: readonly LayerPart[] = [
  curtain,
  iris,
  tiles,
  stroke,
  swash,
  marquee,
  stamp,
  burst,
  ripple,
  bars,
  beads,
  paper,
  crosses,
  swell,
];

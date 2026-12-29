/** Motion, second shelf: marks, signs and loops. Loops end exactly where they begin. */
import type { Vec2 } from "@rune/document";
import type { Ink } from "../art.ts";
import { KNOT } from "../graphic/knot.ts";
import { corners, curve, loops, type Reel, settle, steady } from "./reel.ts";

type Film = (r: Reel) => void;
const ink = (name: Ink) => ({ token: `color.${name}` }) as const;
type Ease = [number, number];
const soft: Ease = [0.4, 0];
const land: Ease = [0.3, 1];

// ── a mark in one line ────────────────────────────────────────────────────────

/** The pen makes a knot and the name comes out of it. */
export const oneLine: Film = (r) => {
  const { W, H, u } = r;
  const tall = H > W * 1.05;
  const s = u * (tall ? 0.24 : 0.21);
  const cx = W / 2;
  const cy = tall ? H * 0.42 : H * 0.44;
  const pt = (x: number, y: number): Vec2 => [cx + (x - 120) * s, cy + (y - 120) * s];
  const knot = curve(KNOT.map(([x, y]) => pt(x, y)));
  r.stroke({ name: "Knot", in: 0.1 }, knot, { ink: "accent", width: 25 * s, over: 2.2 });
  r.add(
    "shape",
    { name: "Pen", in: 0.1, out: 0.7 },
    { shape: "ellipse", size: { v: [25 * s, 25 * s] }, fill: { v: ink("pop") } },
    {
      position: { v: pt(120, 40) },
      scale: {
        v: [1, 1],
        keys: [
          { t: 0.1, v: [0.1, 0.1], out: soft },
          { t: 0.35, v: [1.5, 1.5], in: land, out: soft },
          { t: 0.7, v: [0.1, 0.1], in: land },
        ],
      },
    },
  );
  const size = r.most(["Loopholt"], W * 0.6, u * 17, 400, -0.03);
  r.letters({ name: "Name", in: 2 }, "Loopholt", [W / 2, cy + s * 120 + u * 5], {
    size,
    weight: 400,
    centre: true,
    over: 0.7,
    from: [0, -0.5],
    tracking: -0.03,
  });
};

// ── breathe ───────────────────────────────────────────────────────────────────

/** Rings that open and close with a calm breath; it runs on without a seam. */
export const breathe: Film = (r) => {
  const { W, H, u, comp } = r;
  const T = comp.duration;
  const c: Vec2 = [W / 2, H / 2];
  const n = 8;
  for (let i = n; i >= 1; i--) {
    const small = u * (9 + i * 1.2);
    const large = u * (10 + i * 8.6);
    const lag = i * 0.05;
    r.add(
      "shape",
      { name: `Ring ${i}`, in: 0 },
      { shape: "ellipse", size: { v: [100, 100] }, fill: { v: ink(i % 2 ? "accent" : "bg") } },
      {
        position: { v: c },
        scale: {
          v: [small / 50, small / 50],
          keys: [
            { t: 0, v: [small / 50, small / 50], out: [0.45, 0] },
            {
              t: r.frame(T * 0.42 + lag),
              v: [large / 50, large / 50],
              in: [0.4, 1],
              out: [0.45, 0],
            },
            { t: T, v: [small / 50, small / 50], in: [0.5, 1] },
          ],
        },
      },
    );
  }
  r.add(
    "shape",
    { name: "Heart", in: 0 },
    { shape: "ellipse", size: { v: [u * 17, u * 17] }, fill: { v: ink("pop") } },
    {
      position: { v: c },
      scale: loops(T, 1, [
        [1, 1],
        [1.35, 1.35],
      ] as Vec2[]),
    },
  );
  const say = (words: string, from: number, to: number) =>
    r.line({ name: words, in: from, out: to, move: "fade" }, words, [W / 2, H / 2 - u * 2.6], {
      size: u * 5.2,
      weight: 600,
      centre: true,
      ink: "text",
    });
  say("in", 0, T * 0.45);
  say("out", T * 0.47, T);
};

// ── light of a year ───────────────────────────────────────────────────────────

/** A bar for each week, as high as its daylight; summer goes through like a wave. */
export const yearWave: Film = (r) => {
  const { W, H, u } = r;
  const n = 52;
  const m = W * 0.06;
  const step = (W - m * 2) / n;
  const base = H * 0.78;
  const hours = (i: number) => 12 - 4.6 * Math.cos(((i + 1.4) / 52) * Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const h = (hours(i) / 17) * H * 0.56;
    const t = r.frame(0.2 + i * 0.045);
    const dark = i % 13 === 0;
    r.add(
      "shape",
      { name: `Week ${i + 1}`, in: t },
      {
        size: { v: [step * 0.66, h] },
        radius: { v: step * 0.16 },
        fill: { v: ink(dark ? "accent" : "pop") },
      },
      {
        anchor: { v: [0, h / 2] },
        position: { v: [m + step * (i + 0.5), base] },
        scale: {
          v: [1, 1],
          keys: [
            { t, v: [1, 0.001], out: [0.2, 1] },
            { t: r.frame(t + 0.35), v: [1, 1.14], in: land, out: soft },
            { t: r.frame(t + 0.65), v: [1, 1], in: land },
          ],
        },
      },
    );
  }
  ["January", "April", "July", "October"].forEach((t, i) => {
    r.line(
      { name: t, in: 0.3 + i * 13 * 0.045, move: "fade" },
      t,
      [m + step * 13 * i, base + u * 2.6],
      { size: Math.min(u * 4, step * 2.5), weight: 500, font: "body" },
    );
  });
  const size = r.most(["Seventeen hours"], W * 0.5, u * 11, 700, -0.04);
  r.letters({ name: "Longest", in: 2.2 }, "Seventeen hours", [m, H * 0.07], {
    size,
    weight: 700,
    unit: "letter",
    over: 0.7,
    tracking: -0.04,
  });
  r.line(
    { name: "When", in: 2.8, move: "fade" },
    "of light on 21 June",
    [m, H * 0.07 + size * 1.2],
    { size: size * 0.42, weight: 500, font: "body", ink: "muted" },
  );
};

// ── turning tiles ─────────────────────────────────────────────────────────────

/** Quarter discs that turn by a quarter, row after row, into three other patterns and back. */
export const turningTiles: Film = (r) => {
  const { W, H, comp } = r;
  const cols = W > H ? Math.round((W / H) * 4) : 4;
  const s = Math.max(W / cols, H / Math.ceil((H / W) * cols));
  const rows = Math.ceil(H / s);
  const grounds: Ink[] = ["surface", "accent", "pop", "text"];
  const papers: Ink[] = ["accent", "bg", "text", "pop"];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const k = (x * 3 + y * 5 + ((x * y) % 3)) % 4;
      const at: Vec2 = [x * s + s / 2, y * s + s / 2];
      const start = ((x + y) % 4) * 90;
      const lag = ((x + y) / (cols + rows)) * 0.5;
      const keys = [{ t: 0, v: start } as { t: number; v: number; out?: Ease; in?: Ease }];
      for (let turn = 0; turn < 4; turn++) {
        const t = r.frame((turn + 0.1 + lag) * (comp.duration / 4));
        keys.push(
          { t, v: start + turn * 90, out: [0.6, 0] },
          { t: r.frame(t + (comp.duration / 4) * 0.36), v: start + (turn + 1) * 90, in: [0.2, 1] },
        );
      }
      r.add(
        "shape",
        { name: `Square ${x + 1}, ${y + 1}`, in: 0 },
        { size: { v: [s + 1, s + 1] }, fill: { v: ink(grounds[k] as Ink) } },
        { position: { v: at } },
      );
      // Half a pixel more, so that no line shows between neighbours.
      const h = s / 2 + 0.6;
      const o = h * 1.1046;
      r.add(
        "shape",
        { name: `Quarter ${x + 1}, ${y + 1}`, in: 0 },
        {
          shape: "path",
          path: {
            v: {
              closed: true,
              points: [{ p: [-h, -h] }, { p: [h, -h], o: [0, o] }, { p: [-h, h], i: [o, 0] }],
            },
          },
          fill: { v: ink(papers[k] as Ink) },
        },
        { position: { v: at }, rotation: { v: start, keys } },
      );
    }
};

// ── eclipse ───────────────────────────────────────────────────────────────────

/** The moon goes past the sun; for a second there are stars. */
export const eclipse: Film = (r) => {
  const { W, H, u, comp } = r;
  const T = comp.duration;
  const c: Vec2 = [W / 2, H * 0.44];
  const d = u * 44;
  r.add(
    "shape",
    { name: "Day", in: 0 },
    { size: { v: [W, H] }, fill: { v: ink("accent") } },
    {
      opacity: {
        v: 1,
        keys: [
          { t: 0, v: 1 },
          { t: T * 0.32, v: 1, out: soft },
          { t: T * 0.5, v: 0, in: land },
          { t: T * 0.62, v: 0, out: soft },
          { t: T * 0.8, v: 1, in: land },
        ],
      },
    },
  );
  r.add(
    "particles",
    { name: "Stars", in: T * 0.4, out: T * 0.74 },
    {
      seed: 4,
      emitter: { shape: { kind: "box", size: { v: [W, H] } }, position: { v: [0, 0] } },
      rate: { v: 0 },
      bursts: [{ t: 0, count: 160 }],
      life: [T, T],
      speed: [0, 0],
      size: [u * 0.25, u * 0.8],
      look: { kind: "circle", softness: 0.2 },
      colorOverLife: [{ t: 0, v: ink("text") }],
    },
    {
      opacity: {
        v: 0,
        keys: [
          { t: T * 0.42, v: 0 },
          { t: T * 0.52, v: 1 },
          { t: T * 0.62, v: 1 },
          { t: T * 0.72, v: 0 },
        ],
      },
    },
  );
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * 360;
    const long = i % 2 ? u * 9 : u * 15;
    r.add(
      "shape",
      { name: `Ray ${i + 1}`, in: 0 },
      { size: { v: [u * 1.4, long] }, radius: { v: u * 0.7 }, fill: { v: ink("pop") } },
      {
        anchor: { v: [0, d / 2 + u * 4 + long / 2] },
        position: { v: c },
        rotation: steady(0, a, T, a + 30),
      },
    );
  }
  r.add(
    "shape",
    { name: "Sun", in: 0 },
    { shape: "ellipse", size: { v: [d, d] }, fill: { v: ink("pop") } },
    { position: { v: c } },
  );
  const pass: { t: number; v: Vec2; out?: Ease; in?: Ease }[] = [
    { t: 0, v: [c[0] + W * 0.5 + d, c[1] - u * 16], out: [0.3, 0.2] },
    { t: T * 0.5, v: c, in: [0.3, 1], out: [0.7, 0] },
    { t: T * 0.62, v: c, in: [0.3, 1], out: [0.7, 0] },
    { t: T, v: [c[0] - W * 0.5 - d, c[1] + u * 16], in: [0.7, 0.8] },
  ];
  r.add(
    "shape",
    { name: "Moon", in: 0 },
    { shape: "ellipse", size: { v: [d * 1.03, d * 1.03] }, fill: { v: ink("bg") } },
    { position: { v: c, keys: pass } },
  );
  const words = "Look down. Then look up.";
  r.letters({ name: "Words", in: T * 0.48, out: T * 0.7 }, words, [W / 2, H * 0.82], {
    size: r.fit(words, W * 0.84, u * 7, 0.52),
    weight: 500,
    centre: true,
    unit: "word",
    over: 0.9,
    from: [0, 0.3],
  });
};

// ── a folded paper ────────────────────────────────────────────────────────────

/** One sheet opens four times, and on every side there is one more word. */
export const unfold: Film = (r) => {
  const { W, H, u } = r;
  const steps: [string, Ink, Ink][] = [
    ["small", "pop", "text"],
    ["wide", "accent", "onAccent"],
    ["tall", "text", "bg"],
    ["open", "surface", "text"],
  ];
  let w = Math.min(W, H) * 0.3;
  let h = w * 0.72;
  const c: Vec2 = [W / 2, H / 2];
  const sides: { x: number; y: number; w: number; h: number; way: "x" | "y" }[] = [
    { x: c[0] - w / 2, y: c[1] - h / 2, w, h, way: "x" },
  ];
  // To the right, down, and at last over the whole sheet.
  const right = { x: c[0] - w, y: c[1] - h / 2, w: w * 2, h, way: "x" as const };
  sides.push(right);
  w *= 2;
  sides.push({ x: c[0] - w / 2, y: c[1] - h, w, h: h * 2, way: "y" });
  sides.push({ x: 0, y: 0, w: W, h: H, way: "x" });
  h *= 2;
  steps.forEach(([word, ground, on], i) => {
    const b = sides[i] as (typeof sides)[number];
    const t = 0.1 + i * 1.05;
    const out = i < 3 ? { out: t + 1.55 } : {};
    const flat: Vec2 = b.way === "x" ? [0.001, 1] : [1, 0.001];
    const hinge: Vec2 = b.way === "x" ? [-b.w / 2, 0] : [0, -b.h / 2];
    r.add(
      "shape",
      { name: `Side ${i + 1}`, in: t, ...out },
      { size: { v: [b.w, b.h] }, fill: { v: ink(ground) } },
      {
        anchor: { v: hinge },
        position: { v: [b.x + b.w / 2 + hinge[0], b.y + b.h / 2 + hinge[1]] },
        scale: settle(r.frame(t), flat, r.frame(t + 0.55), [1, 1]),
      },
    );
    const size = r.most([word], b.w * 0.82, b.h * 0.9, 800, -0.05);
    r.letters(
      { name: word, in: t + 0.3, ...out },
      word,
      [b.x + b.w / 2, b.y + b.h / 2 - size * 0.48],
      { size, ink: on, weight: 800, centre: true, over: 0.5, from: [0, 0.4], tracking: -0.05 },
    );
  });
  r.line({ name: "Sender", in: 4.3, move: "fade" }, "Paper mill Lindholm", [W / 2, H - u * 11], {
    size: u * 4,
    weight: 500,
    font: "body",
    centre: true,
  });
};

// ── the number in the queue ───────────────────────────────────────────────────

/** Figures that roll like a mechanical counter and stop at yours. */
export const counter: Film = (r) => {
  const { W, H, u, comp } = r;
  const size = Math.min(H * 0.52, W * 0.42);
  const cell = size * 1.04;
  const wide = size * 0.72;
  const x0 = W / 2 - wide * 1.04;
  const top = H * 0.5 - cell * 0.5;
  const window = (i: number) => ({ x: x0 + i * wide * 1.08, y: top, w: wide, h: cell });
  r.line({ name: "Label", in: 0, move: "cut" }, "Now serving", [W / 2, top - u * 13], {
    size: u * 7,
    weight: 600,
    centre: true,
  });
  const rolls: [number[], number][] = [
    [[2, 3, 4], 0],
    [[8, 9, 0, 1, 2, 3, 4, 5, 6, 7], 1],
  ];
  for (const [digits, i] of rolls) {
    const b = window(i);
    r.block({ name: `Window ${i + 1}`, in: 0, move: "cut" }, "text", b, u * 2);
    const n = digits.length;
    const keys = digits.flatMap((_, k) => {
      const t = 0.3 + (k / Math.max(1, n - 1)) * (comp.duration - 1.9);
      return k
        ? [
            { t: r.frame(t - 0.22), v: [0, -(k - 1) * cell] as Vec2, out: [0.7, 0] as Ease },
            { t: r.frame(t), v: [0, -k * cell] as Vec2, in: [0.2, 1.4] as Ease },
          ]
        : [{ t: 0, v: [0, 0] as Vec2 }];
    });
    const strip = r.add(
      "null",
      { name: `Strip ${i + 1}`, in: 0 },
      {},
      { position: { v: [0, -(n - 1) * cell], keys } },
    );
    digits.forEach((digit, k) => {
      const matte = r.add(
        "shape",
        { name: `Glass ${i + 1}`, in: 0 },
        { size: { v: [b.w, b.h] }, radius: { v: u * 2 }, fill: { v: "#ffffff" } },
        { position: { v: [b.x + b.w / 2, b.y + b.h / 2] } },
      );
      r.add(
        "text",
        { name: `Figure ${digit}`, in: 0 },
        {
          text: `${digit}`,
          font: { token: "font.display" },
          weight: 700,
          size: { v: Math.round(size) },
          align: "center",
          fill: { v: ink(k === n - 1 ? "pop" : "bg") },
        },
        { position: { v: [b.x + b.w / 2, b.y + b.h / 2 + size * 0.36 + k * cell] } },
        { parentId: strip, matte: { layerId: matte, mode: "alpha" } },
      );
    });
  }
  r.block({ name: "Gap", in: 0, move: "cut" }, "bg", {
    x: x0 - u * 2,
    y: H / 2 - u * 0.25,
    w: wide * 2.08 + u * 4,
    h: u * 0.5,
  });
  r.letters({ name: "You", in: comp.duration - 1.3 }, "That is you.", [W / 2, top + cell + u * 6], {
    size: u * 8,
    weight: 700,
    ink: "accent",
    centre: true,
    unit: "word",
    over: 0.5,
  });
};

// ── an owl ────────────────────────────────────────────────────────────────────

/** An icon that lives: it looks left, looks right, and winks at the end. */
export const owlWink: Film = (r) => {
  const { W, H, u, comp } = r;
  const T = comp.duration;
  const s = u * 0.26;
  const o: Vec2 = [W / 2 - 110 * s, H / 2 - 130 * s];
  const p = (x: number, y: number): Vec2 => [o[0] + x * s, o[1] + y * s];
  const head = r.add(
    "null",
    { name: "Owl", in: 0 },
    {},
    {
      position: {
        v: [0, 0],
        keys: [
          { t: 0, v: [0, 0], out: soft },
          { t: T * 0.5, v: [0, -u * 1.6], in: [0.6, 1], out: soft },
          { t: T, v: [0, 0], in: [0.6, 1] },
        ],
      },
    },
  );
  const on = { parentId: head };
  r.add(
    "shape",
    { name: "Body", in: 0 },
    {
      shape: "path",
      path: {
        v: {
          closed: true,
          points: [
            { p: p(0, 0), o: [34 * s, 6 * s] },
            { p: p(74, 30), i: [-18 * s, -12 * s], o: [22 * s, -6 * s] },
            { p: p(146, 30), i: [-22 * s, -6 * s], o: [16 * s, -12 * s] },
            { p: p(220, 0), i: [-34 * s, 6 * s] },
            { p: p(220, 150), o: [0, 64 * s] },
            { p: p(110, 260), i: [62 * s, 0], o: [-62 * s, 0] },
            { p: p(0, 150), i: [0, 64 * s] },
          ],
        },
      },
      fill: { v: ink("text") },
    },
    { position: { v: [0, 0] } },
    on,
  );
  const look = (x: number) => ({
    v: p(x, 88),
    keys: [
      { t: 0, v: p(x, 88) },
      { t: T * 0.14, v: p(x, 88), out: soft },
      { t: T * 0.2, v: p(x - 17, 88), in: land },
      { t: T * 0.34, v: p(x - 17, 88), out: soft },
      { t: T * 0.42, v: p(x + 17, 88), in: land },
      { t: T * 0.58, v: p(x + 17, 88), out: soft },
      { t: T * 0.64, v: p(x, 88), in: land },
      { t: T, v: p(x, 88) },
    ],
  });
  const lid = (from: number, to: number) => ({
    v: [1, 1] as Vec2,
    keys: [
      { t: 0, v: [1, 1] as Vec2 },
      { t: from * T, v: [1, 1] as Vec2, out: soft },
      { t: from * T + 0.12, v: [1, 0.08] as Vec2, in: land },
      { t: to * T, v: [1, 0.08] as Vec2, out: soft },
      { t: to * T + 0.14, v: [1, 1] as Vec2, in: land },
      { t: T, v: [1, 1] as Vec2 },
    ],
  });
  for (const x of [62, 158]) {
    const wink = x === 158;
    r.add(
      "shape",
      { name: "Eye", in: 0 },
      { shape: "ellipse", size: { v: [92 * s, 92 * s] }, fill: { v: ink("surface") } },
      { position: { v: p(x, 88) }, scale: wink ? lid(0.74, 0.86) : { v: [1, 1] } },
      on,
    );
    r.add(
      "shape",
      { name: "Pupil", in: 0 },
      { shape: "ellipse", size: { v: [44 * s, 44 * s] }, fill: { v: ink("text") } },
      {
        position: look(x),
        ...(wink && {
          opacity: {
            v: 1,
            keys: [
              { t: 0, v: 1, hold: true },
              { t: r.frame(0.74 * T + 0.06), v: 0, hold: true },
              { t: r.frame(0.86 * T + 0.08), v: 1 },
            ],
          },
        }),
      },
      on,
    );
  }
  r.add(
    "shape",
    { name: "Beak", in: 0 },
    {
      shape: "path",
      path: { v: corners([p(98, 118), p(122, 118), p(110, 146)], true) },
      fill: { v: ink("accent") },
    },
    { position: { v: [0, 0] } },
    on,
  );
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 3 - row; i++) {
      const x = 110 + (i - (2 - row) / 2) * 44;
      r.add(
        "shape",
        { name: "Feather", in: 0 },
        {
          shape: "path",
          path: {
            v: {
              closed: false,
              points: [
                { p: p(x - 16, 166 + row * 26), o: [0, 21 * s] },
                { p: p(x + 16, 166 + row * 26), i: [0, 21 * s] },
              ],
            },
          },
          fill: null,
          stroke: { v: ink("surface") },
          strokeWidth: { v: 7 * s },
          strokeCap: "round",
        },
        { position: { v: [0, 0] } },
        on,
      );
    }
};

// ── four kinds of weather ─────────────────────────────────────────────────────

/** Sun, rain, wind and snow in four fields; each runs in a loop. */
export const weather: Film = (r) => {
  const { W, H, comp } = r;
  const T = comp.duration;
  const four = W > H * 1.4;
  const cols = four ? 4 : 2;
  const cw = W / cols;
  const ch = H / (4 / cols);
  const fields: Ink[] = ["pop", "accent", "surface", "text"];
  const s = Math.min(cw, ch) / 100;
  fields.forEach((ground, i) => {
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * ch;
    const c: Vec2 = [x + cw / 2, y + ch / 2];
    r.block({ name: `Field ${i + 1}`, in: 0, move: "cut" }, ground, { x, y, w: cw + 1, h: ch + 1 });
    if (i === 0) {
      for (let k = 0; k < 12; k++)
        r.add(
          "shape",
          { name: "Ray", in: 0 },
          { size: { v: [s * 3.4, s * 11] }, radius: { v: s * 1.7 }, fill: { v: ink("text") } },
          {
            anchor: { v: [0, s * 26] },
            position: { v: c },
            rotation: steady(0, k * 30, T, k * 30 + 90),
          },
        );
      r.add(
        "shape",
        { name: "Sun", in: 0 },
        { shape: "ellipse", size: { v: [s * 32, s * 32] }, fill: { v: ink("text") } },
        {
          position: { v: c },
          scale: loops(T, 2, [
            [1, 1],
            [1.08, 1.08],
          ] as Vec2[]),
        },
      );
    }
    if (i === 1) {
      for (let k = 0; k < 9; k++) {
        const dx = (k - 4) * s * 6.4;
        const t0 = ((k * 0.37) % 1) * (T / 4);
        const keys: { t: number; v: Vec2; hold?: boolean }[] = [
          { t: 0, v: [c[0] + dx, c[1] + s * (4 + (1 - t0 / (T / 4)) * 34)] },
        ];
        for (let q = 0; q < 4; q++) {
          const a = t0 + (q * T) / 4;
          if (a > 0)
            keys.push(
              { t: a, v: [c[0] + dx, c[1] + s * 38], hold: true },
              { t: a + 0.001, v: [c[0] + dx, c[1] + s * 4] },
            );
        }
        keys.push({ t: T, v: [c[0] + dx, c[1] + s * (4 + (1 - t0 / (T / 4)) * 34)] });
        r.add(
          "shape",
          { name: "Drop", in: 0 },
          { size: { v: [s * 2.4, s * 9] }, radius: { v: s * 1.2 }, fill: { v: ink("onAccent") } },
          { position: { v: keys[0]?.v as Vec2, keys } },
        );
      }
      for (const [dx, dy, d] of [
        [-13, -9, 25],
        [3, -16, 32],
        [17, -7, 22],
      ] as [number, number, number][])
        r.add(
          "shape",
          { name: "Cloud", in: 0 },
          { shape: "ellipse", size: { v: [d * s, d * s] }, fill: { v: ink("onAccent") } },
          { position: { v: [c[0] + dx * s, c[1] + dy * s] } },
        );
      r.add(
        "shape",
        { name: "Cloud", in: 0 },
        { size: { v: [55 * s, 15 * s] }, radius: { v: 7.5 * s }, fill: { v: ink("onAccent") } },
        { position: { v: [c[0], c[1] - 2 * s] } },
      );
    }
    if (i === 2)
      [-15, 0, 15].forEach((dy, k) => {
        const line = curve(
          Array.from(
            { length: 9 },
            (_, q): Vec2 => [c[0] + (q - 4) * s * 8, c[1] + dy * s + (q % 2 ? -1 : 1) * s * 2.6],
          ),
        );
        r.add(
          "shape",
          { name: "Wind", in: 0 },
          {
            shape: "path",
            path: { v: line },
            fill: null,
            stroke: { v: ink("accent") },
            strokeWidth: { v: s * 3.4 },
            strokeCap: "round",
            trim: { start: { v: 0 }, end: { v: 0.58 }, offset: steady(0, k * 0.3, T, k * 0.3 + 2) },
          },
          { position: { v: [0, 0] } },
        );
      });
    if (i === 3)
      for (let arm = 0; arm < 6; arm++) {
        const spin = steady(0, arm * 60, T, arm * 60 + 60);
        r.add(
          "shape",
          { name: "Snow", in: 0 },
          {
            shape: "path",
            path: {
              v: corners([
                [0, 0],
                [0, -30 * s],
              ]),
            },
            fill: null,
            stroke: { v: ink("bg") },
            strokeWidth: { v: s * 3.2 },
            strokeCap: "round",
          },
          { position: { v: c }, rotation: spin },
        );
        for (const [at, w] of [
          [-13, 7],
          [-22, 6],
        ] as [number, number][])
          r.add(
            "shape",
            { name: "Snow", in: 0 },
            {
              shape: "path",
              path: {
                v: corners([
                  [-w * s, (at - w * 0.8) * s],
                  [0, at * s],
                  [w * s, (at - w * 0.8) * s],
                ]),
              },
              fill: null,
              stroke: { v: ink("bg") },
              strokeWidth: { v: s * 3.2 },
              strokeCap: "round",
              strokeJoin: "round",
            },
            { position: { v: c }, rotation: spin },
          );
      }
  });
};

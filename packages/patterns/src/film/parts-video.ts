/** Titles and signs that lie over footage. Everything keeps inside the area every screen shows. */
import type { BezierPath, Vec2 } from "@rune/document";
import { contrastRatio } from "@rune/presets";
import type { Ink } from "../art.ts";
import { lineWidth } from "../measure.ts";
import type { LayerPart } from "./part-kit.ts";
import { corners, curve, type Reel, settle, steady } from "./reel.ts";

const both = ["video", "motion"] as const;
const ink = (name: Ink) => ({ token: `color.${name}` }) as const;

/** Width of a line in the project's own typeface. */
const wide = (
  r: Reel,
  text: string,
  size: number,
  weight: number,
  font: "display" | "body",
  ls = 0,
) => lineWidth(text, r.theme.fonts[font].family, weight, ls) * size;
/** Side margin, and the line that nothing goes below. */
const edge = (r: Reel) => ({ x: r.W * 0.07, low: r.H * (r.H > r.W ? 0.8 : 0.89) });
/** What reads on a colour of the project. */
const on = (r: Reel, ground: Ink): Ink => {
  const { colors } = r.theme;
  return (["onAccent", "bg", "text"] as Ink[]).reduce((a, b) =>
    contrastRatio(colors[b], colors[ground]) > contrastRatio(colors[a], colors[ground]) ? b : a,
  );
};
/** Leaves by closing to its left edge, for shapes that came the same way. */
const slide = (r: Reel, x: number, w: number, y: number, t0: number, t1: number) => ({
  anchor: { v: [-w / 2, 0] as Vec2 },
  position: { v: [x, y] as Vec2 },
  scale: {
    v: [1, 1] as Vec2,
    keys: [
      { t: r.frame(t0), v: [0.001, 1] as Vec2, out: [0.16, 1] as Vec2 },
      { t: r.frame(t0 + 0.55), v: [1, 1] as Vec2, in: [0.3, 1] as Vec2 },
      { t: r.frame(t1 - 0.4), v: [1, 1] as Vec2, out: [0.7, 0] as Vec2 },
      { t: r.frame(t1), v: [0.001, 1] as Vec2, in: [0.84, 0] as Vec2 },
    ],
  },
});
const plate = (
  r: Reel,
  name: string,
  fill: Ink,
  b: { x: number; y: number; w: number; h: number },
  t0: number,
  t1: number,
  radius = 0,
) =>
  r.add(
    "shape",
    { name, in: t0, out: t1 },
    { size: { v: [b.w, b.h] }, radius: { v: radius }, fill: { v: ink(fill) } },
    slide(r, b.x, b.w, b.y + b.h / 2, t0, t1),
  );

// ── names ─────────────────────────────────────────────────────────────────────

const nameLine: LayerPart = {
  id: "part-name-line",
  name: "Name beside a line",
  group: "Names",
  words: "lower third person speaker title interview",
  suits: both,
  seconds: 5,
  build(r) {
    const { u } = r;
    const { x, low } = edge(r);
    const size = u * 6.4;
    const top = low - u * 14;
    const middle = low - u * 7;
    r.add(
      "shape",
      { name: "Line", in: 0 },
      { size: { v: [u * 0.7, u * 14] }, fill: { v: ink("accent") } },
      {
        position: { v: [x, middle] },
        scale: {
          v: [1, 1],
          keys: [
            { t: 0, v: [1, 0.001], out: [0.16, 1] },
            { t: r.frame(0.6), v: [1, 1], in: [0.3, 1] },
            { t: r.frame(4.6), v: [1, 1], out: [0.7, 0] },
            { t: 5, v: [1, 0.001], in: [0.84, 0] },
          ],
        },
      },
    );
    const shadow = [
      ["Marit Solheim", top + u * 0.4, size, 700, "display", "bg", 0.25],
      ["Boat builder, third generation", top + u * 9, u * 3.7, 500, "body", "bg", 0.4],
    ] as const;
    for (const [text, y, s, weight, font, fill, t] of shadow)
      r.letters({ name: text, in: t, out: 4.8 }, text, [x + u * 3.4, y], {
        size: s,
        weight,
        font,
        ink: fill,
        unit: "word",
        over: 0.6,
        from: [-0.5, 0],
        tracking: font === "display" ? -0.02 : 0,
      });
  },
};

const nameSteps: LayerPart = {
  id: "part-name-steps",
  name: "Name on two plates",
  group: "Names",
  words: "lower third person boxes news",
  suits: both,
  seconds: 5,
  build(r) {
    const { u } = r;
    const { x, low } = edge(r);
    const [name, role] = ["Tomás Arriaga", "Head gardener"];
    const [a, b] = [u * 6.6, u * 3.8];
    const upper = {
      x,
      y: low - u * 17,
      w: wide(r, name, a, 700, "display", -0.02) + u * 5,
      h: u * 10,
    };
    const lower = {
      x: x + u * 5,
      y: low - u * 7.6,
      w: wide(r, role, b, 600, "body") + u * 4.4,
      h: u * 6.8,
    };
    plate(r, "Plate", "bg", upper, 0, 4.9);
    plate(r, "Small plate", "accent", lower, 0.18, 5);
    r.line({ name, in: 0.3, out: 4.7, move: "up" }, name, [x + u * 2.5, upper.y + u * 1.5], {
      size: a,
      ink: on(r, "bg"),
    });
    r.line(
      { name: role, in: 0.5, out: 4.7, move: "up" },
      role,
      [lower.x + u * 2.2, lower.y + u * 1.4],
      {
        size: b,
        ink: on(r, "accent"),
        weight: 600,
        font: "body",
      },
    );
  },
};

const place: LayerPart = {
  id: "part-place-time",
  name: "Place and time",
  group: "Names",
  words: "location typed caption documentary where when",
  suits: both,
  seconds: 5,
  build(r) {
    const { u } = r;
    const { x, low } = edge(r);
    const words = "Fish market, Hall 4\n05:40, minus six degrees";
    const size = u * 4.6;
    const share = words.indexOf("\n") / words.length;
    const [first = 0, second = 0] = words
      .split("\n")
      .map((line) => x + u * 1.4 + wide(r, line, size, 600, "body"));
    const [one, two] = [low - u * 7.9, low - u * 1.7];
    r.add(
      "shape",
      { name: "Cursor", in: 0 },
      { size: { v: [u * 1.1, u * 5] }, fill: { v: ink("pop") } },
      {
        // It writes both lines and then waits behind the last letter.
        position: {
          v: [second, two],
          keys: [
            { t: r.frame(0.3), v: [x, one] },
            { t: r.frame(0.3 + 2 * share), v: [first, one], hold: true },
            { t: r.frame(0.3 + 2 * share) + 1, v: [x, two] },
            { t: r.frame(2.3), v: [second, two] },
          ],
        },
        opacity: {
          v: 1,
          keys: [0, 2.6, 3, 3.4, 3.8, 4.2, 4.6].map((t, i) => ({
            t: r.frame(t),
            v: i % 2 ? 0 : 1,
            hold: true,
          })),
        },
      },
    );
    r.letters({ name: "Place", in: 0.3 }, words, [x, low - u * 10.4], {
      size,
      weight: 600,
      font: "body",
      ink: "bg",
      over: 2,
      typed: true,
      from: [0, 0],
      tracking: 0,
      leading: 1.35,
    });
  },
};

// ── words ─────────────────────────────────────────────────────────────────────

const chapter: LayerPart = {
  id: "part-chapter",
  name: "Chapter",
  group: "Titles",
  words: "section number title card divider",
  suits: both,
  seconds: 4,
  build(r) {
    const { W, H, u } = r;
    const x = W * 0.07;
    r.block({ name: "Ground", in: 0, move: "cut" }, "accent", { x: 0, y: 0, w: W, h: H });
    const big = Math.min(H * 0.9, W * 0.8);
    r.letters({ name: "Number", in: 0.1 }, "2", [W - W * 0.05, H - big * 0.79], {
      size: big,
      weight: 700,
      right: true,
      ink: on(r, "accent"),
      over: 0.7,
      from: [0, 0.35],
    });
    const lines = ["What the", "river took"];
    const size = r.most(lines, W * (H > W ? 0.7 : 0.46), u * 13, 700, -0.03);
    r.letters({ name: "Title", in: 0.5 }, lines.join("\n"), [x, H * 0.12], {
      size,
      weight: 700,
      ink: on(r, "accent"),
      unit: "line",
      over: 0.7,
      tracking: -0.03,
      leading: 1.02,
    });
    r.block({ name: "Line", in: 0.8, move: "wipe" }, on(r, "accent"), {
      x,
      y: H * 0.12 + size * 2.4,
      w: u * 16,
      h: u * 0.8,
    });
  },
};

const quote: LayerPart = {
  id: "part-quote",
  name: "What somebody said",
  group: "Titles",
  words: "quotation words testimonial saying",
  suits: both,
  seconds: 6,
  build(r) {
    const { W, H, u } = r;
    const tall = H > W;
    const x = W * 0.07;
    r.add(
      "shape",
      { name: "Shade", in: 0 },
      { size: { v: [W, H] }, fill: { v: "#000000" } },
      {
        opacity: {
          v: 0.58,
          keys: [
            { t: 0, v: 0 },
            { t: r.frame(0.5), v: 0.58 },
          ],
        },
      },
    );
    const lines = tall
      ? ["“You do not", "own the sea.", "You ask it,", "every", "morning.”"]
      : ["“You do not own the sea.", "You ask it, every morning.”"];
    const size = r.most(lines, W * 0.86, u * 12, 700, -0.02);
    const top = H * 0.5 - size * lines.length * 0.62;
    r.letters({ name: "Quotation", in: 0.3 }, lines.join("\n"), [x, top], {
      size,
      weight: 700,
      ink: "bg",
      unit: "word",
      over: 1.8,
      from: [0, 0.3],
      leading: 1.12,
    });
    r.line(
      { name: "Name", in: 2.2, move: "fade" },
      "Ilse Varga, ferry pilot",
      [x, top + size * lines.length * 1.12 + u * 4],
      { size: u * 4.2, weight: 500, font: "body", ink: "pop" },
    );
  },
};

const endCard: LayerPart = {
  id: "part-end-card",
  name: "End card",
  group: "Titles",
  words: "outro next film subscribe channel youtube",
  suits: both,
  seconds: 8,
  build(r) {
    const { W, H, u } = r;
    const tall = H > W;
    const m = W * 0.07;
    r.block({ name: "Ground", in: 0, move: "wipe" }, "text", { x: 0, y: 0, w: W, h: H });
    const fw = tall ? W - m * 2 : W * 0.42;
    const fh = (fw * 9) / 16;
    const fx = tall ? m : W - m - fw;
    const fy = tall ? H * 0.46 : (H - fh) / 2;
    r.stroke(
      { name: "Room for the next film", in: 0.4 },
      corners(
        [
          [fx, fy],
          [fx + fw, fy],
          [fx + fw, fy + fh],
          [fx, fy + fh],
        ],
        true,
      ),
      { ink: "accent", width: u * 0.7, over: 1.1 },
    );
    const lines = ["Next time:", "the winter", "boat"];
    const size = r.most(lines, tall ? W - m * 2 : W * 0.38, u * 12, 700, -0.03);
    const top = tall ? H * 0.16 : (H - size * 3.1) / 2 - u * 3;
    r.letters({ name: "Next", in: 0.5 }, lines.join("\n"), [m, top], {
      size,
      weight: 700,
      ink: "bg",
      unit: "line",
      over: 0.9,
      tracking: -0.03,
      leading: 1.02,
    });
    r.line(
      { name: "When", in: 1.3, move: "fade" },
      "Every second Thursday",
      [m, top + size * 3.3],
      {
        size: u * 4,
        font: "body",
        weight: 500,
        ink: "bg",
      },
    );
  },
};

// ── pointing ──────────────────────────────────────────────────────────────────

const pointer: LayerPart = {
  id: "part-pointer",
  name: "Label with a line",
  group: "Pointing",
  words: "callout annotation product explain dot",
  suits: both,
  seconds: 5,
  build(r) {
    const { W, H, u } = r;
    const [px, py] = [W * 0.42, H * 0.58];
    const [kx, ky] = [px + u * 13, py - u * 17];
    const end = Math.min(W * 0.93, kx + u * 34);
    for (const [name, size, k] of [
      ["Ring", 5, 1],
      ["Point", 2, 0],
    ] as const)
      r.add(
        "shape",
        { name, in: 0 },
        {
          shape: "ellipse",
          size: { v: [u * size, u * size] },
          fill: k ? null : { v: ink("accent") },
          ...(k && { stroke: { v: ink("accent") }, strokeWidth: { v: u * 0.5 } }),
        },
        { position: { v: [px, py] }, scale: settle(0, [0.01, 0.01], r.frame(0.4), [1, 1]) },
      );
    r.stroke(
      { name: "Line", in: 0.25 },
      corners([
        [px + u * 1.8, py - u * 2.3],
        [kx, ky],
        [end, ky],
      ]),
      {
        ink: "accent",
        width: u * 0.5,
        over: 0.7,
      },
    );
    r.letters({ name: "Label", in: 0.7 }, "Hand-cut thread", [kx + u, ky - u * 7], {
      size: u * 5.4,
      weight: 700,
      ink: "bg",
      unit: "word",
      over: 0.5,
    });
    r.line({ name: "Detail", in: 1, move: "fade" }, "1.5 mm, left-handed", [kx + u, ky + u * 1.8], {
      size: u * 3.6,
      font: "body",
      weight: 500,
      ink: "bg",
    });
  },
};

const drawnRing = (cx: number, cy: number, a: number, b: number): BezierPath =>
  curve(
    Array.from({ length: 21 }, (_, i): Vec2 => {
      const t = i / 20;
      const angle = -2.1 + t * Math.PI * 2.24;
      const wobble = 1 + 0.05 * Math.sin(angle * 2 + 0.6) + t * 0.07;
      return [cx + Math.cos(angle) * a * wobble, cy + Math.sin(angle) * b * wobble];
    }),
  );
const ringed: LayerPart = {
  id: "part-ringed",
  name: "Drawn ring",
  group: "Pointing",
  words: "circle highlight look here hand marker",
  suits: both,
  seconds: 3,
  build(r) {
    const { W, H, u } = r;
    r.stroke({ name: "Ring", in: 0 }, drawnRing(W / 2, H / 2, u * 27, u * 17), {
      ink: "accent",
      width: u * 1.5,
      over: 0.7,
    });
  },
};

const arrow: LayerPart = {
  id: "part-arrow",
  name: "Drawn arrow",
  group: "Pointing",
  words: "hand curve point look marker",
  suits: both,
  seconds: 3,
  build(r) {
    const { W, H, u } = r;
    const at = (x: number, y: number): Vec2 => [W / 2 + x * u, H / 2 + y * u];
    r.stroke(
      { name: "Shaft", in: 0 },
      curve([
        at(-30, -18),
        at(-14, -23),
        at(-2, -15),
        at(-7, -5),
        at(-15, -9),
        at(-8, -17),
        at(8, -9),
        at(22, 14),
      ]),
      { ink: "pop", width: u * 1.4, over: 0.9 },
    );
    r.stroke({ name: "Head", in: 0.8 }, corners([at(10, 11), at(23, 15.6), at(24, 2)]), {
      ink: "pop",
      width: u * 1.4,
      over: 0.3,
    });
  },
};

// ── time and numbers ──────────────────────────────────────────────────────────

const progress: LayerPart = {
  id: "part-progress",
  name: "Progress line",
  group: "Time and numbers",
  words: "bar timeline duration chapters",
  suits: both,
  seconds: 30,
  build(r) {
    const { W, H, u, comp } = r;
    const h = u * 1.2;
    const parts = [0, 0.24, 0.55, 0.8, 1];
    const gap = u * 0.5;
    for (let i = 0; i < 4; i++) {
      const [a, b] = [(parts[i] as number) * W, (parts[i + 1] as number) * W - (i < 3 ? gap : 0)];
      const from = (parts[i] as number) * comp.duration;
      const to = (parts[i + 1] as number) * comp.duration;
      r.add(
        "shape",
        { name: `Way ${i + 1}`, in: 0 },
        { size: { v: [b - a, h] }, fill: { v: ink("bg") } },
        { position: { v: [(a + b) / 2, H - h / 2] }, opacity: { v: 0.35 } },
      );
      r.add(
        "shape",
        { name: `Done ${i + 1}`, in: 0 },
        { size: { v: [b - a, h] }, fill: { v: ink("accent") } },
        {
          anchor: { v: [-(b - a) / 2, 0] },
          position: { v: [a, H - h / 2] },
          scale: steady(r.frame(from), [0.0001, 1] as Vec2, r.frame(to), [1, 1] as Vec2),
        },
      );
    }
  },
};

const clock: LayerPart = {
  id: "part-clock",
  name: "Ten seconds",
  group: "Time and numbers",
  words: "countdown timer ring clock quiz",
  suits: both,
  seconds: 10,
  build(r) {
    const { W, u } = r;
    const d = u * 22;
    const c: Vec2 = [W - W * 0.06 - d / 2, W * 0.06 + d / 2];
    r.add(
      "shape",
      { name: "Face", in: 0 },
      { shape: "ellipse", size: { v: [d, d] }, fill: { v: ink("text") } },
      { position: { v: c } },
    );
    r.add(
      "shape",
      { name: "Time left", in: 0 },
      {
        shape: "ellipse",
        size: { v: [d * 0.82, d * 0.82] },
        fill: null,
        stroke: { v: ink("pop") },
        strokeWidth: { v: u * 1.4 },
        strokeCap: "round",
        trim: { start: { v: 0 }, end: steady(0, 1, 10, 0), offset: { v: 0 } },
      },
      { position: { v: c }, rotation: { v: -90 } },
    );
    for (let i = 0; i < 10; i++)
      r.line(
        { name: `${10 - i}`, in: i, out: i + 1, move: "cut" },
        `${10 - i}`,
        [c[0], c[1] - u * 4.2],
        { size: u * 9, ink: "bg", centre: true },
      );
  },
};

const figure: LayerPart = {
  id: "part-figure",
  name: "One number",
  group: "Time and numbers",
  words: "statistic percent fact data big",
  suits: both,
  seconds: 5,
  build(r) {
    const { W, H, u } = r;
    const { x, low } = edge(r);
    const size = Math.min(u * 40, W * 0.38);
    const w = r.most(["7 of 10"], W * 0.8, size, 700, -0.05);
    r.letters({ name: "Number", in: 0 }, "7 of 10", [x, low - w * 0.95 - u * 8], {
      size: w,
      weight: 700,
      ink: "pop",
      over: 0.6,
      from: [0, 0.5],
      tracking: -0.05,
    });
    const text = "swifts come back to the same roof";
    r.line({ name: "Meaning", in: 0.6, move: "left" }, text, [x + u, low - u * 5], {
      size: r.fit(text, W - x * 2, u * 5, 0.5),
      weight: 600,
      font: "body",
      ink: "bg",
    });
    for (let i = 0; i < 10; i++)
      r.add(
        "shape",
        { name: `Mark ${i + 1}`, in: 0.8 + i * 0.07 },
        {
          shape: "ellipse",
          size: { v: [u * 2.6, u * 2.6] },
          fill: i < 7 ? { v: ink("pop") } : null,
          ...(i >= 7 && { stroke: { v: ink("pop") }, strokeWidth: { v: u * 0.4 } }),
        },
        {
          position: { v: [x + u * 2 + i * u * 4.4, Math.min(H - u * 4, low + u * 5)] },
          scale: settle(r.frame(0.8 + i * 0.07), [0.01, 0.01], r.frame(1.1 + i * 0.07), [1, 1]),
        },
      );
  },
};

const list: LayerPart = {
  id: "part-list",
  name: "List with ticks",
  group: "Time and numbers",
  words: "ingredients steps check things needed",
  suits: both,
  seconds: 6,
  build(r) {
    const { W, H, u } = r;
    const x = W * 0.07;
    const rows = [
      "300 g rye flour",
      "One old starter",
      "Salt, more than you think",
      "Eighteen hours",
    ];
    const size = r.fit(rows[2] as string, Math.min(W * 0.72, u * 78), u * 5.6, 0.5);
    const step = size * 1.75;
    const top = (H - step * rows.length) / 2;
    const w = wide(r, rows[2] as string, size, 600, "body") + size * 4;
    plate(
      r,
      "Sheet",
      "bg",
      { x: x - size, y: top - size, w, h: step * rows.length + size * 1.4 },
      0,
      6,
      u,
    );
    rows.forEach((text, i) => {
      const y = top + step * i;
      const t = 0.5 + i * 0.7;
      const s = size / 10;
      r.line({ name: text, in: t, out: 5.7, move: "left" }, text, [x + size * 1.5, y], {
        size,
        weight: 600,
        font: "body",
        ink: on(r, "bg"),
      });
      r.stroke(
        { name: `Tick ${i + 1}`, in: t + 0.25, out: 5.7 },
        corners([
          [x, y + s * 5],
          [x + s * 3, y + s * 8],
          [x + s * 9, y + s * 0.5],
        ]),
        { ink: "accent", width: s * 1.6, over: 0.3 },
      );
    });
  },
};

// ── the picture itself ────────────────────────────────────────────────────────

const beforeAfter: LayerPart = {
  id: "part-before-after",
  name: "Before and after",
  group: "Picture",
  words: "compare split half two sides",
  suits: both,
  seconds: 5,
  build(r) {
    const { W, H, u } = r;
    r.add(
      "shape",
      { name: "Dividing line", in: 0 },
      { size: { v: [u * 0.6, H] }, fill: { v: ink("bg") } },
      {
        position: { v: [W / 2, H / 2] },
        scale: settle(0, [1, 0.001] as Vec2, r.frame(0.6), [1, 1] as Vec2),
      },
    );
    const size = u * 4;
    for (const [text, right] of [
      ["Before", false],
      ["After", true],
    ] as const) {
      const w = wide(r, text, size, 700, "body") + u * 4;
      const x = right ? W / 2 + u * 3 : W / 2 - u * 3 - w;
      const fill: Ink = right ? "accent" : "text";
      r.block(
        { name: `${text}, plate`, in: 0.3, move: "grow" },
        fill,
        { x, y: H * 0.07, w, h: u * 7 },
        u * 3.5,
      );
      r.line({ name: text, in: 0.45, move: "fade" }, text, [x + w / 2, H * 0.07 + u * 1.5], {
        size,
        ink: on(r, fill),
        font: "body",
        centre: true,
      });
    }
  },
};

const cinema: LayerPart = {
  id: "part-cinema",
  name: "Cinema bars",
  group: "Picture",
  words: "letterbox black widescreen close",
  suits: both,
  seconds: 10,
  build(r) {
    const { W, H } = r;
    const bar = Math.max(H * 0.1, (H - W / 2.39) / 2);
    for (const [name, from, to] of [
      ["Upper bar", -bar / 2, bar / 2],
      ["Lower bar", H + bar / 2, H - bar / 2],
    ] as const)
      r.add(
        "shape",
        { name, in: 0 },
        { size: { v: [W, bar] }, fill: { v: "#000000" } },
        { position: settle(0, [W / 2, from] as Vec2, r.frame(1.2), [W / 2, to] as Vec2) },
      );
  },
};

const ticker: LayerPart = {
  id: "part-ticker",
  name: "Running line",
  group: "Picture",
  words: "news ticker crawl marquee",
  suits: both,
  seconds: 12,
  build(r) {
    const { W, H, u, comp } = r;
    const h = u * 7.4;
    const y = H - h - H * 0.05;
    r.block({ name: "Band", in: 0, move: "wipe" }, "text", { x: 0, y, w: W, h });
    const news =
      "Bridge closed until six   ·   The baker has rolls again   ·   Found: one red mitten, small   ·   High water 21:14   ·   ";
    // Twice, and moved by one length: the end is where it began.
    const text = news + news.trimEnd().replace(/\s*·$/, "");
    const size = u * 4;
    const long = wide(r, news, size, 600, "body");
    r.add(
      "text",
      { name: "News", in: 0.3 },
      {
        text,
        font: { token: "font.body" },
        weight: r.theme.fonts.body.weights.includes(600) ? 600 : 400,
        size: { v: Math.round(size) },
        align: "left",
        fill: { v: ink("bg") },
      },
      {
        position: steady(
          r.frame(0.3),
          [W * 0.4, y + h * 0.5 + size * 0.34] as Vec2,
          comp.duration,
          [W * 0.4 - long, y + h * 0.5 + size * 0.34] as Vec2,
        ),
      },
    );
    const label = wide(r, "Local", size, 700, "body") + u * 5;
    r.block({ name: "Label", in: 0, move: "cut" }, "accent", { x: 0, y, w: label, h });
    r.line({ name: "Local", in: 0.1, move: "cut" }, "Local", [u * 2.5, y + h * 0.5 - size * 0.46], {
      size,
      ink: on(r, "accent"),
      font: "body",
    });
  },
};

export const VIDEO_PARTS: readonly LayerPart[] = [
  nameLine,
  nameSteps,
  place,
  chapter,
  quote,
  endCard,
  pointer,
  ringed,
  arrow,
  progress,
  clock,
  figure,
  list,
  beforeAfter,
  cinema,
  ticker,
];

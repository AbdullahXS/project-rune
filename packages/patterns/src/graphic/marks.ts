/** Logos and brand sheets, second shelf. Every mark is drawn here, for a business that does not exist. */
import type { NodeSpec } from "@rune/document";
import { type Art, at, type Ink, type Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Frame, Gfx } from "./kit.ts";
import { knotPath } from "./knot.ts";

const f = (v: number) => Math.round(v * 10) / 10;
const mark = (width: number, height: number, parts: Part[]): Art => ({
  name: "Mark",
  width,
  height,
  parts,
});

/** A drawing as high as `h`, with its middle at a point. */
const mid = (g: Gfx, a: Art, cx: number, cy: number, h: number): NodeSpec => {
  const w = (h * a.width) / a.height;
  return g.art(a, { x: cx - w / 2, y: cy - h / 2, w, h });
};
/** A whole sheet of one colour with things on it. */
const field = (g: Gfx, ink: Ink, children: NodeSpec[], name = "Field"): NodeSpec[] => [
  g.s.box(
    name,
    { ...g.place({ x: 0, y: 0, w: g.W, h: g.H }), backgroundColor: token(ink), overflow: "hidden" },
    children,
  ),
];

// ── a ferry line ──────────────────────────────────────────────────────────────

/** A boat between two waves, and the whole of it a sun going down. */
export const ferryMark = (body: Ink = "accent", gap: Ink = "bg"): Art =>
  mark(240, 240, [
    { oval: [120, 120, 120, 120], fill: body },
    { d: "M52 98L88 98L88 66L132 66L132 46L154 46L154 98L196 98L176 138L68 138Z", fill: gap },
    { d: "M0 158Q20 142 40 158T80 158T120 158T160 158T200 158T240 158", stroke: gap, sw: 13 },
    { d: "M0 194Q20 178 40 194T80 194T120 194T160 194T200 194T240 194", stroke: gap, sw: 13 },
  ]);
export const logoFerry: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const w = W * 0.74;
    const h = w * 0.27;
    const size = g.fill("Norrskerry", w - h * 1.22, { weight: 700, ls: -0.03 });
    const x = (W - w) / 2;
    return [
      g.art(ferryMark(), { x, y: (H - h) / 2, w: h, h }),
      g.put(
        "Norrskerry",
        { x: x + h * 1.22, y: (H - h) / 2 - size * 0.1, w },
        { size, font: "display", weight: 700, lh: 1, ls: -0.03, nowrap: true },
      ),
      g.put(
        "Ferries to eleven islands",
        { x: x + h * 1.24, y: (H + h) / 2 - u * 4.2, w },
        { size: Math.min(u * 3.4, h * 0.17), ink: "muted", lh: 1.1, nowrap: true },
      ),
    ];
  },
  "on-colour": (g) =>
    field(g, "accent", [mid(g, ferryMark("onAccent", "accent"), g.W / 2, g.H / 2, g.short * 0.52)]),
  flag: (g) => {
    const { W, H } = g;
    // The two waves run on across a whole flag.
    const y = H * 0.56;
    const s = W / 8;
    const line = (yy: number) => {
      let d = `M${-s} ${f(yy)}`;
      for (let i = 0; i < 10; i++)
        d += `q${f(s / 2)} ${f(-s * 0.42)} ${f(s)} 0`.replace(/-(\d)/, i % 2 ? "$1" : "-$1");
      return d;
    };
    return field(g, "pop", [
      g.art(
        {
          name: "Waves",
          width: W,
          height: H,
          parts: [0, 1, 2].map(
            (i): Part => ({ d: line(y + i * s * 0.62), stroke: "accent", sw: s * 0.24 }),
          ),
        },
        { x: 0, y: 0, w: W, h: H },
      ),
      mid(g, ferryMark("accent", "pop"), W * 0.5, H * 0.28, g.short * 0.32),
    ]);
  },
};

// ── a bakery ──────────────────────────────────────────────────────────────────

/** A loaf whose cuts are a row of ears of corn. */
export const loafMark = (crust: Ink = "text", cut: Ink = "bg"): Art =>
  mark(300, 200, [
    {
      d: "M0 128C0 48 64 0 150 0C236 0 300 48 300 128C300 176 276 200 236 200L64 200C24 200 0 176 0 128Z",
      fill: crust,
    },
    ...[-1, 0, 1].flatMap((i): Part[] =>
      at(
        [
          { d: "M0 60L0 -54", stroke: cut, sw: 7 },
          ...[-30, -4, 22].flatMap((y): Part[] => [
            {
              d: `M0 ${y + 24}C-24 ${y + 20} -30 ${y} -26 ${y - 14}C-10 ${y - 8} 0 ${y + 4} 0 ${y + 24}Z`,
              fill: cut,
            },
            {
              d: `M0 ${y + 24}C24 ${y + 20} 30 ${y} 26 ${y - 14}C10 ${y - 8} 0 ${y + 4} 0 ${y + 24}Z`,
              fill: cut,
            },
          ]),
        ],
        150 + i * 84,
        104 + Math.abs(i) * 10,
        { rotate: i * 14 },
      ),
    ),
  ]);
export const logoBakery: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const w = W * 0.62;
    const size = g.fill("Early Oven", w, { weight: 400 });
    const loaf = Math.min(H * 0.3, w * 0.36);
    const top = (H - loaf - size * 1.5 - u * 7) / 2;
    return [
      mid(g, loafMark(), W / 2, top + loaf / 2, loaf),
      g.put(
        "Early Oven",
        { x: (W - w) / 2, y: top + loaf + u * 3, w: w * 1.02 },
        { size, font: "display", weight: 400, lh: 1.2, nowrap: true },
      ),
      g.put(
        "Bread from four in the morning",
        { x: 0, y: top + loaf + u * 5 + size * 1.2, w: W },
        { size: u * 3, ink: "muted", align: "center" },
      ),
    ];
  },
  bag: (g) =>
    field(g, "accent", [
      mid(g, loafMark("onAccent", "accent"), g.W / 2, g.H * 0.46, g.short * 0.34),
      g.put(
        "Early Oven",
        { x: 0, y: g.H * 0.72, w: g.W },
        { size: g.u * 8, font: "display", weight: 400, align: "center", ink: "onAccent", lh: 1.1 },
      ),
    ]),
  wrap: (g) => {
    const step = g.short / 3.4;
    const cols = Math.ceil(g.W / step) + 1;
    return field(
      g,
      "surface",
      Array.from({ length: cols * (Math.ceil(g.H / (step * 0.72)) + 1) }, (_, i) => {
        const r = Math.floor(i / cols);
        return mid(
          g,
          loafMark(i % 5 === 2 ? "accent" : "text", "surface"),
          (i % cols) * step + (r % 2 ? step / 2 : 0),
          r * step * 0.72 + step * 0.2,
          step * 0.42,
        );
      }),
      "Paper",
    );
  },
};

// ── a stencil ─────────────────────────────────────────────────────────────────

/** H O L M, cut so that no part of the plate falls out. */
export const holmWord = (ink: Ink = "text", dot: Ink = "accent"): Art => ({
  name: "Mark",
  width: 1000,
  height: 240,
  parts: [
    { d: "M0 0H64V240H0ZM136 0H200V240H136ZM76 92H124V148H76Z", fill: ink },
    {
      d: "M352 0A120 120 0 0 0 352 240L352 176A56 56 0 0 1 352 64ZM368 0A120 120 0 0 1 368 240L368 176A56 56 0 0 0 368 64Z",
      fill: ink,
    },
    { d: "M520 0H584V240H520ZM596 176H684V240H596Z", fill: ink },
    {
      d: "M720 0H784V240H720ZM936 0H1000V240H936ZM796 0L852 118V206L796 92ZM924 0L868 118V206L924 92Z",
      fill: ink,
    },
    { oval: [360, 120, 26, 26], fill: dot },
  ],
});
export const logoStencil: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const w = W * 0.7;
    return [
      g.art(holmWord(), { x: (W - w) / 2, y: (H - w * 0.24) / 2, w, h: w * 0.24 }),
      g.put(
        "Timber yard",
        { x: (W - w) / 2, y: (H + w * 0.24) / 2 + u * 3.4, w: w / 2 },
        { size: u * 3, weight: 500 },
      ),
      g.put(
        "Est. on the river, 1922",
        { x: W / 2, y: (H + w * 0.24) / 2 + u * 3.4, w: w / 2 },
        { size: u * 3, weight: 500, align: "right" },
      ),
    ];
  },
  crate: (g) =>
    field(g, "pop", [
      g.art(
        holmWord("text", "text"),
        { x: -g.W * 0.08, y: g.H * 0.5 - g.W * 0.19, w: g.W * 1.56, h: g.W * 0.375 },
        { transform: { rotate: -7 } },
      ),
    ]),
  "short-form": (g) => {
    // Only the O, for the end of a plank.
    const o: Art = mark(240, 240, [
      {
        d: "M112 0A120 120 0 0 0 112 240L112 176A56 56 0 0 1 112 64ZM128 0A120 120 0 0 1 128 240L128 176A56 56 0 0 0 128 64Z",
        fill: "bg",
      },
      { oval: [120, 120, 26, 26], fill: "pop" },
    ]);
    return field(g, "text", [mid(g, o, g.W / 2, g.H / 2, g.short * 0.5)]);
  },
};

// ── one line ──────────────────────────────────────────────────────────────────

/** A knot that is drawn without lifting the pen; one strand passes over, the other under. */
export const knotMark = (ink: Ink = "accent", gap: Ink = "bg"): Art =>
  mark(240, 240, [
    { d: `${knotPath()}Z`, stroke: ink, sw: 24 },
    { rect: [86, 101, 68, 38], fill: gap },
    { d: knotPath(15, 18), stroke: ink, sw: 24 },
    { d: knotPath(3, 6), stroke: ink, sw: 24 },
  ]);
export const logoLine: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const h = g.short * 0.34;
    const size = g.fill("Loopholt", W * 0.4, { weight: 400, ls: -0.03, max: h * 0.9 });
    const total = h * 1.24 + (size / g.fill("Loopholt", 100, { weight: 400, ls: -0.03 })) * 100;
    const x = (W - total) / 2;
    return [
      g.art(knotMark(), { x, y: (H - h) / 2, w: h, h }),
      g.put(
        "Loopholt",
        { x: x + h * 1.24, y: H / 2 - size * 0.62, w: W },
        { size, font: "display", weight: 400, lh: 1.1, ls: -0.03, nowrap: true },
      ),
      g.put(
        "Climbing walls and the people on them",
        { x: 0, y: H - u * 12, w: W },
        { size: u * 2.8, ink: "muted", align: "center" },
      ),
    ];
  },
  "on-colour": (g) =>
    field(g, "text", [mid(g, knotMark("pop", "text"), g.W / 2, g.H / 2, g.short * 0.58)]),
  sizes: (g) => {
    const { W, H, u } = g;
    const sizes = [40, 22, 12, 6];
    let x = (W - u * (80 + 21)) / 2;
    return sizes.flatMap((s) => {
      const h = u * s;
      const out = [
        g.art(knotMark("text"), { x, y: H * 0.62 - h, w: h, h }),
        g.put(
          `${Math.round(s * 4)} mm`,
          { x, y: H * 0.62 + u * 3, w: Math.max(h, u * 9) },
          { size: u * 2.2, ink: "muted", nowrap: true },
        ),
      ];
      x += h + u * 7;
      return out;
    });
  },
};

// ── an animal ─────────────────────────────────────────────────────────────────

/** An owl from seven circles, one eye still asleep. */
export const owlMark = ([body, face, beak]: [Ink, Ink, Ink] = ["text", "bg", "accent"]): Art =>
  mark(220, 260, [
    {
      d: "M0 0C34 6 58 18 74 30C96 24 124 24 146 30C162 18 186 6 220 0L220 150C220 214 172 260 110 260C48 260 0 214 0 150Z",
      fill: body,
    },
    { oval: [62, 88, 46, 46], fill: face },
    { oval: [158, 88, 46, 46], fill: face },
    { oval: [62, 88, 22, 22], fill: body },
    { d: "M124 92C134 114 182 114 192 92", stroke: body, sw: 11 },
    { d: "M98 118L122 118L110 146Z", fill: beak },
    ...[0, 1, 2].flatMap((r) =>
      Array.from({ length: 3 - r }, (_, i): Part => {
        const x = 110 + (i - (2 - r) / 2) * 44;
        return {
          d: `M${x - 16} ${166 + r * 26}A16 16 0 0 0 ${x + 16} ${166 + r * 26}`,
          stroke: face,
          sw: 7,
        };
      }),
    ),
  ]);
export const logoOwl: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const h = g.short * 0.42;
    const size = Math.min(h * 0.38, W * 0.13);
    const w = h * 0.85 + u * 6 + size * 3.6;
    const x = (W - w) / 2;
    return [
      g.art(owlMark(), { x, y: (H - h) / 2, w: h * 0.846, h }),
      g.put(
        "Late\nReader",
        { x: x + h * 0.846 + u * 6, y: H / 2 - size * 1.04, w: W },
        { size, font: "display", weight: 600, lh: 1, ls: -0.02 },
      ),
      g.put(
        "A bookshop open until one",
        { x: x + h * 0.846 + u * 6.4, y: H / 2 + size * 1.06, w: W },
        { size: u * 2.7, ink: "muted", nowrap: true },
      ),
    ];
  },
  bookplate: (g) => {
    const { W, H, u, s } = g;
    const w = g.short * 0.62;
    const h = g.short * 0.8;
    return field(g, "accent", [
      g.stack(
        { x: (W - w) / 2, y: (H - h) / 2, w, h },
        [
          g.text("This book belongs to", { size: u * 3, align: "center" }),
          s.vec(owlMark(), Math.round(h * 0.4), Math.round(h * 0.47)),
          s.box("Line", { width: Math.round(w * 0.7), height: 1, backgroundColor: token("text") }),
        ],
        {
          justify: "space-between",
          align: "center",
          name: "Bookplate",
          style: { ...padding(Math.round(u * 6)), backgroundColor: token("bg") },
        },
      ),
    ]);
  },
  night: (g) =>
    field(g, "text", [
      mid(g, owlMark(["pop", "text", "text"]), g.W / 2, g.H * 0.72, g.short * 1.05),
    ]),
};

// ── water ─────────────────────────────────────────────────────────────────────

/** A drop with a mountain standing in it. */
export const springMark = (ink: Ink = "accent", hole: Ink = "bg"): Art =>
  mark(200, 260, [
    {
      d: "M100 0C120 50 200 100 200 162C200 218 155 260 100 260C45 260 0 218 0 162C0 100 80 50 100 0Z",
      fill: ink,
    },
    {
      d: "M14 178L74 104L102 140L128 112L186 178C182 212 150 238 100 238C50 238 20 212 14 178Z",
      fill: hole,
    },
    { d: "M74 104L102 140L88 152L74 138L60 150L48 136Z", fill: ink },
    { d: "M40 196Q60 184 80 196T120 196T160 196M62 216Q80 206 98 216T138 216", stroke: ink, sw: 7 },
  ]);
export const logoSpring: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const h = g.short * 0.36;
    const size = g.fill("Hochquell", W * 0.6, { weight: 300, ls: 0.02, max: u * 15 });
    const top = (H - h - size * 1.2 - u * 11) / 2;
    return [
      mid(g, springMark(), W / 2, top + h / 2, h),
      g.put(
        "Hochquell",
        { x: 0, y: top + h + u * 6, w: W },
        { size, font: "display", weight: 300, ls: 0.02, align: "center", lh: 1.2, nowrap: true },
      ),
      g.put(
        "Water from 1,840 metres",
        { x: 0, y: top + h + u * 8 + size * 1.2, w: W },
        { size: u * 2.8, ink: "muted", align: "center" },
      ),
    ];
  },
  bottle: (g) => {
    const { W, H, u } = g;
    const w = u * 34;
    return field(g, "accent", [
      g.art(
        {
          name: "Bottle",
          width: 340,
          height: 1000,
          parts: [
            {
              d: "M128 0L212 0L212 150C212 230 340 250 340 370L340 960C340 984 324 1000 300 1000L40 1000C16 1000 0 984 0 960L0 370C0 250 128 230 128 150Z",
              fill: "bg",
            },
            { rect: [120, 0, 100, 74, 8], fill: "pop" },
          ],
        },
        { x: (W - w) / 2, y: H * 0.08, w, h: w * 2.94 },
      ),
      mid(g, springMark("accent", "bg"), W / 2, H * 0.08 + w * 1.66, w * 0.86),
    ]);
  },
  icon: (g) => {
    const t = g.short * 0.54;
    return [
      g.block("accent", { x: (g.W - t) / 2, y: (g.H - t) / 2, w: t, h: t }, t * 0.23),
      mid(g, springMark("onAccent", "accent"), g.W / 2, g.H / 2, t * 0.66),
    ];
  },
};

// ── one logo, four rooms ──────────────────────────────────────────────────────

/** Three beams of a loom, over and under. */
export const loomMark = (a: Ink = "accent", b: Ink = "text"): Art => {
  const parts: Part[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) {
      const over = (r + c) % 2 === 0;
      const x = c * 70;
      const y = r * 70;
      parts.push(
        over
          ? { rect: [x - (c ? 6 : 0), y + 4, c === 1 ? 72 : 66, 52], fill: a }
          : { rect: [x + 4, y - (r ? 6 : 0), 52, r === 1 ? 72 : 66], fill: b },
      );
    }
  return mark(200, 200, parts);
};
export const logoResponsive: Design = {
  logo: (g) => {
    const { W, H, u, s } = g;
    const cell = (
      x: number,
      y: number,
      w: number,
      h: number,
      ink: Ink,
      children: NodeSpec[],
      name: string,
    ) =>
      s.box(
        name,
        { ...g.place({ x, y, w, h }), backgroundColor: token(ink), overflow: "hidden" },
        children,
      );
    const a = W * 0.62;
    const b = H * 0.56;
    const size = g.fill("Thrum & Heddle", a * 0.6, { weight: 600, ls: -0.03 });
    const small = g.fill("Thrum", (W - a) * 0.56, { weight: 600, ls: -0.03 });
    const m = u * 6;
    return [
      cell(
        0,
        0,
        a,
        b,
        "bg",
        [
          g.art(loomMark(), { x: m, y: b / 2 - size * 0.62, w: size * 1.24, h: size * 1.24 }),
          g.put(
            "Thrum & Heddle",
            { x: m + size * 1.6, y: b / 2 - size * 0.8, w: a },
            { size, font: "display", weight: 600, lh: 1.1, ls: -0.03, nowrap: true },
          ),
          g.put(
            "Weaving mill, Biella",
            { x: m + size * 1.64, y: b / 2 + size * 0.34, w: a },
            { size: u * 2.6, ink: "muted", nowrap: true },
          ),
        ],
        "Large",
      ),
      cell(
        a,
        0,
        W - a,
        b,
        "surface",
        [
          g.art(loomMark(), {
            x: a * 0 + (W - a) * 0.22,
            y: b / 2 - small * 1.4,
            w: small * 1.3,
            h: small * 1.3,
          }),
          g.put(
            "Thrum\n& Heddle",
            { x: (W - a) * 0.22, y: b / 2 + small * 0.16, w: W },
            { size: small * 0.92, font: "display", weight: 600, lh: 0.98, ls: -0.03 },
          ),
        ],
        "Medium",
      ),
      cell(
        0,
        b,
        a * 0.5,
        H - b,
        "accent",
        [mid(g, loomMark("onAccent", "text"), a * 0.25, (H - b) / 2, (H - b) * 0.44)],
        "Small",
      ),
      cell(
        a * 0.5,
        b,
        a * 0.5,
        H - b,
        "text",
        [mid(g, loomMark("pop", "bg"), a * 0.25, (H - b) / 2, (H - b) * 0.16)],
        "Tiny",
      ),
      cell(
        a,
        b,
        W - a,
        H - b,
        "pop",
        [
          ...Array.from({ length: 24 }, (_, i) => {
            const st = (W - a) / 3;
            return mid(
              g,
              loomMark("text", "accent"),
              (i % 4) * st,
              Math.floor(i / 4) * st + (i % 2 ? st / 2 : 0),
              st * 0.6,
            );
          }),
        ],
        "Cloth",
      ),
    ];
  },
};

// ── guidelines ────────────────────────────────────────────────────────────────

/** Two halves of a pebble, a little apart. */
export const pebbleMark = (a: Ink = "accent", b: Ink = "pop"): Art =>
  mark(240, 200, [
    { d: "M112 0C40 -4 0 52 0 104C0 160 46 200 112 200Z", fill: a },
    { d: "M128 24C196 20 240 64 240 116C240 166 196 196 128 194Z", fill: b },
  ]);
const page = (g: Gfx, title: string, no: string, note: string): NodeSpec[] => {
  const m = g.u * 6;
  return [
    g.put(
      title,
      { x: m, y: m, w: g.W * 0.24 },
      { size: g.u * 4.4, font: "display", weight: 600, lh: 1.1 },
    ),
    g.put(
      note,
      { x: m, y: g.H - m - g.u * 17, w: g.W * 0.22 },
      { size: g.u * 2.1, ink: "muted", lh: 1.5 },
    ),
    g.put(
      no,
      { x: g.W - m - g.u * 10, y: m, w: g.u * 10 },
      { size: g.u * 2.1, align: "right", ink: "muted" },
    ),
  ];
};
export const guidelines: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const size = Math.min(H * 0.27, g.fill("Dabchick", W * 0.62, { weight: 700, ls: -0.05 }));
    return field(g, "accent", [
      mid(g, pebbleMark("onAccent", "pop"), W * 0.74, H * 0.3, H * 0.72),
      g.put(
        "Dabchick",
        { x: m, y: H - m - size * 0.92, w: W },
        { size, font: "display", weight: 700, lh: 0.9, ls: -0.05, ink: "onAccent", nowrap: true },
      ),
      g.put(
        "How we look, speak and stay out of the way",
        { x: m, y: m, w: W * 0.3 },
        { size: u * 2.6, ink: "onAccent", lh: 1.4 },
      ),
    ]);
  },
  mark: (g) => {
    const { W, H, u, s } = g;
    const h = H * 0.42;
    const w = h * 1.2;
    const x = W * 0.33;
    const box: Frame & { h: number } = { x, y: u * 6 + u * 6, w: W * 0.67 - u * 6, h: H - u * 18 };
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const q = h / 4;
    const guide = (x1: number, y1: number, x2: number, y2: number): Part => ({
      d: `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`,
      stroke: "accent",
      sw: 1.5,
      opacity: 0.7,
    });
    return [
      ...page(
        g,
        "The mark",
        "2",
        "Leave a quarter of its height free on every side. Never smaller than 6 mm in print and 20 px on a screen.",
      ),
      s.box("Plate", { ...g.place(box), backgroundColor: token("surface") }),
      g.art(
        {
          name: "Guides",
          width: W,
          height: H,
          parts: [
            guide(cx - w / 2 - q, box.y, cx - w / 2 - q, box.y + box.h),
            guide(cx + w / 2 + q, box.y, cx + w / 2 + q, box.y + box.h),
            guide(cx - w / 2, box.y, cx - w / 2, box.y + box.h),
            guide(cx + w / 2, box.y, cx + w / 2, box.y + box.h),
            guide(box.x, cy - h / 2 - q, box.x + box.w, cy - h / 2 - q),
            guide(box.x, cy + h / 2 + q, box.x + box.w, cy + h / 2 + q),
            guide(box.x, cy - h / 2, box.x + box.w, cy - h / 2),
            guide(box.x, cy + h / 2, box.x + box.w, cy + h / 2),
          ],
        },
        { x: 0, y: 0, w: W, h: H },
      ),
      mid(g, pebbleMark(), cx, cy, h),
    ];
  },
  colours: (g) => {
    const { W, H, u, s } = g;
    const x = W * 0.33;
    const w = W - x;
    const rows: [Ink, string, string, number][] = [
      ["accent", "Lake", "Half of everything", 0.44],
      ["bg", "Mist", "What it lies on", 0.24],
      ["text", "Night", "Words", 0.18],
      ["pop", "Coral", "One thing on a page", 0.14],
    ];
    let y = 0;
    return [
      ...page(
        g,
        "Colours",
        "3",
        "The heights are the shares. If coral covers more than a hand, it is no longer coral but a red page.",
      ),
      ...rows.map(([ink, name, use, share]) => {
        const h = H * share;
        const on = s.readable(ink);
        const out = g.strip(
          { x, y, w, h: h + 1 },
          [
            g.text(name, {
              size: u * 5,
              font: "display",
              weight: 600,
              ink: on,
              style: { width: Math.round(w * 0.3) },
            }),
            g.text(use, { size: u * 2.4, ink: on, style: { flexGrow: 1 } }),
            g.text(s.hex(ink).toUpperCase(), { size: u * 2.4, font: "mono", ink: on }),
          ],
          { name, style: { ...padding(0, Math.round(u * 5)), backgroundColor: token(ink) } },
        );
        y += h;
        return out;
      }),
    ];
  },
  type: (g) => {
    const { W, H, u, s } = g;
    const x = W * 0.33;
    const w = W - x - u * 6;
    return [
      ...page(
        g,
        "Type",
        "4",
        "Headlines are short enough to say in one breath. Body text is never centred.",
      ),
      g.lines(
        ["Say it once,", "then stop."],
        { x, y: u * 5, w: w - u * 7, h: H * 0.46 },
        { weight: 700, ls: -0.045, lh: 0.95 },
      ),
      g.block("text", { x, y: H * 0.57, w, h: Math.max(1, u * 0.18) }),
      g.put(
        s.theme.fonts.display.family,
        { x, y: H * 0.61, w: w * 0.4 },
        { size: u * 3, font: "display", weight: 600 },
      ),
      g.put(
        "Bold for headlines and numbers, set tight",
        { x, y: H * 0.61 + u * 4.6, w: w * 0.36 },
        { size: u * 2.2, ink: "muted", lh: 1.45 },
      ),
      g.put(
        s.theme.fonts.body.family,
        { x: x + w * 0.5, y: H * 0.61, w: w * 0.5 },
        { size: u * 3, weight: 600 },
      ),
      g.put(
        "Regular for reading. Between forty five and seventy five letters in a line, and half as much air again between the lines as you would give them at first.",
        { x: x + w * 0.5, y: H * 0.61 + u * 4.6, w: w * 0.5 },
        { size: u * 2.2, ink: "muted", lh: 1.5 },
      ),
    ];
  },
  "in-use": (g) => {
    const { W, H, u, s } = g;
    const x = W * 0.33;
    const w = W - x;
    const card = (
      cx: number,
      cy: number,
      cw: number,
      ch: number,
      ink: Ink,
      children: NodeSpec[],
      name: string,
      turn = 0,
    ) =>
      s.box(
        name,
        {
          ...g.place({ x: cx, y: cy, w: cw, h: ch }),
          backgroundColor: token(ink),
          overflow: "hidden",
          transform: { rotate: turn },
          boxShadow: [
            {
              x: 0,
              y: Math.round(u * 1.6),
              blur: Math.round(u * 4),
              spread: 0,
              color: "#00000030",
            },
          ],
        },
        children,
      );
    return [
      ...page(
        g,
        "In use",
        "5",
        "Crop the mark as boldly as you like, as long as both halves can be seen.",
      ),
      s.box("Table", { ...g.place({ x, y: 0, w, h: H }), backgroundColor: token("border") }),
      card(
        x + w * 0.09,
        H * 0.1,
        H * 0.52,
        H * 0.74,
        "accent",
        [
          mid(g, pebbleMark("onAccent", "pop"), H * 0.34, H * 0.57, H * 0.56),
          g.put(
            "Skim\nstones",
            { x: u * 4, y: u * 4, w: H * 0.5 },
            { size: u * 10, font: "display", weight: 700, lh: 0.92, ls: -0.04, ink: "onAccent" },
          ),
        ],
        "Poster",
      ),
      card(
        x + w * 0.52,
        H * 0.16,
        H * 0.5,
        H * 0.29,
        "bg",
        [
          g.art(pebbleMark(), { x: u * 4, y: u * 4, w: u * 9.6, h: u * 8 }),
          g.put(
            "Aino Salo\nLake warden",
            { x: u * 4, y: H * 0.29 - u * 10, w: H * 0.4 },
            { size: u * 2.3, weight: 500, lh: 1.45 },
          ),
        ],
        "Card",
      ),
      card(
        x + w * 0.58,
        H * 0.52,
        H * 0.36,
        H * 0.36,
        "pop",
        [mid(g, pebbleMark("accent", "bg"), H * 0.18, H * 0.18, H * 0.19)],
        "Sticker",
      ),
    ];
  },
};

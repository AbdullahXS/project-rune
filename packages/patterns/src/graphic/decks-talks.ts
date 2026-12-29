/** Presentations, second shelf: a talk, a field report, a lesson, a product and a portfolio. */
import type { NodeSpec } from "@rune/document";
import type { Art, Ink, Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { type Design, type Gfx, WHITE } from "./kit.ts";

const f = (v: number) => Math.round(v * 10) / 10;
const drawn = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width: f(width),
  height: f(height),
  parts,
});
/** A slide of one colour; what lies on it is part of it, so that contrast can be measured. */
const on = (g: Gfx, ink: Ink, children: NodeSpec[]): NodeSpec[] => [
  g.s.box(
    "Slide",
    { ...g.place({ x: 0, y: 0, w: g.W, h: g.H }), backgroundColor: token(ink), overflow: "hidden" },
    children,
  ),
];

// ── a talk in one sentence per slide ──────────────────────────────────────────

/** People standing in line, seen from above: heads and shoulders. */
const queue = (w: number, h: number, ink: Ink, last: Ink): Art => {
  const n = 11;
  const step = w / n;
  return drawn(
    "Queue from above",
    w,
    h,
    Array.from({ length: n }, (_, i): Part[] => {
      const x = step * (i + 0.5);
      const y = h / 2 + Math.sin(i * 1.7) * h * 0.1;
      const c = i === n - 1 ? last : ink;
      return [
        { oval: [x, y, step * 0.2, step * 0.4], fill: c, opacity: 0.45 },
        { oval: [x + step * 0.03, y, step * 0.17, step * 0.19], fill: c },
      ];
    }).flat(),
  );
};
export const talk: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return [
      g.lines(
        ["Why every", "queue is the", "slow one"],
        { x: m, y: m, w: W - m * 2, h: H * 0.62 },
        { weight: 800, lh: 1.02, ls: -0.04 },
      ),
      g.art(queue(W, u * 16, "text", "accent"), { x: 0, y: H * 0.72, w: W, h: u * 16 }),
      g.put(
        "Mina Okafor, behavioural economist",
        { x: m, y: H - m - u * 2.6, w: W * 0.6 },
        { size: u * 2.6, weight: 500 },
      ),
    ];
  },
  claim: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return on(g, "accent", [
      g.lines(
        ["You remember", "only the lines", "you lost."],
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        { weight: 800, lh: 0.95, ls: -0.04, ink: "onAccent", to: "bottom" },
      ),
    ]);
  },
  evidence: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const w = W - m * 2;
    const h = H * 0.4;
    const real = [6, 5, 7, 6, 5, 6];
    const felt = [6, 6, 9, 11, 12, 15];
    const gw = w / 6;
    const chart = drawn(
      "Minutes waited and felt",
      w,
      h,
      real.flatMap((v, i): Part[] => {
        const bar = gw * 0.34;
        const a = (v / 15) * h;
        const b = ((felt[i] as number) / 15) * h;
        return [
          { rect: [i * gw, h - a, bar, a], fill: "text" },
          { rect: [i * gw + bar + u * 0.6, h - b, bar, b], fill: "accent" },
        ];
      }),
    );
    return [
      g.head(
        "Waited six minutes. Felt like fifteen.",
        { x: m, y: m, w: w * 0.86 },
        { size: u * 8.4, weight: 800, lh: 1, ls: -0.035 },
      ),
      g.art(chart, { x: m, y: H - m - u * 7 - h, w, h }),
      ...["Bank", "Baker", "Airport", "Clinic", "Post office", "Passport"].map((t, i) =>
        g.put(
          t,
          { x: m + i * gw, y: H - m - u * 5, w: gw },
          { size: u * 2.5, weight: 600, nowrap: true },
        ),
      ),
      g.put(
        "Dark: by the clock. Colour: when asked at the exit. 1,204 people, six places, one rainy week.",
        { x: m, y: H - m - u * 0.8, w },
        { size: u * 2.1, ink: "muted" },
      ),
    ];
  },
  turn: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return on(g, "text", [
      g.lines(
        ["A mirror by", "the lift ended", "the complaints."],
        { x: m, y: m, w: W - m * 2 - u * 21, h: H * 0.66 },
        { weight: 800, lh: 0.95, ls: -0.04, ink: "bg" },
      ),
      g.put(
        "The lift was exactly as slow as before. People had something to look at.",
        { x: m, y: H - m - u * 7, w: W * 0.5 },
        { size: u * 2.8, ink: "bg", lh: 1.35 },
      ),
      g.art(
        drawn("Mirror", 100, 170, [
          { rect: [0, 0, 100, 170, 50], fill: "pop" },
          { d: "M24 96L70 34M30 124L80 58", stroke: "bg", sw: 5 },
        ]),
        { x: W - m - u * 17, y: H - m - u * 29, w: u * 17, h: u * 29 },
      ),
    ]);
  },
  close: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const row = (no: string, text: string) =>
      g.s.row(
        text,
        u * 4,
        [
          g.text(no, {
            size: u * 10,
            font: "display",
            weight: 800,
            ink: g.s.readable("bg", "accent", 3),
            lh: 1,
            style: { width: Math.round(u * 9) },
          }),
          g.text(text, { size: u * 4.4, weight: 600, lh: 1.15 }),
        ],
        { alignItems: "center" },
      );
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H * 0.66 },
        [
          row("1", "Say how long it takes, and say a little more"),
          row("2", "Give the hands or the eyes something to do"),
          row("3", "One line for everybody, never five"),
        ],
        { gap: u * 4 },
      ),
      g.art(queue(W, u * 16, "border", "accent"), { x: 0, y: H * 0.68, w: W, h: u * 16 }),
      g.put(
        "Questions, one at a time",
        { x: m, y: H - m - u * 3, w: W * 0.6 },
        { size: u * 3, weight: 600 },
      ),
    ];
  },
};

// ── a report from the field ───────────────────────────────────────────────────

const RINGS = [3, 5, 4, 6, 5, 7, 4, 3, 2, 2, 3, 5, 6, 6, 4, 5, 7, 6, 3, 2, 4, 6, 5, 5];
/** Rings of a tree: one for each year, thin in dry ones. */
const treeRings = (dry: Ink): Art => {
  const parts: Part[] = [];
  let r = 250;
  const total = RINGS.reduce((a, b) => a + b, 0);
  for (let i = RINGS.length - 1; i >= 0; i--) {
    const v = RINGS[i] as number;
    parts.push({
      oval: [250 - (250 - r) * 0.14, 250 + (250 - r) * 0.08, r, r * 0.965],
      fill: i % 2 ? "surface" : "border",
    });
    if (v <= 2)
      parts.push({
        oval: [250 - (250 - r) * 0.14, 250 + (250 - r) * 0.08, r - 1, r * 0.965 - 1],
        stroke: dry,
        sw: 6,
      });
    r -= (v / total) * 244;
  }
  return drawn("Rings of an oak", 500, 500, parts);
};
export const field: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    return [
      g.cover(
        "forest",
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("Woodland survey, third year", { size: u * 2.6, style: { color: WHITE } }),
          g.title("What the oaks\nwrote down", {
            size: u * 17,
            weight: 300,
            lh: 0.95,
            ls: -0.035,
            style: { color: WHITE },
          }),
        ],
        {
          pad: u * 7,
          justify: "space-between",
          keep: "center",
          shade: [
            ["#0A1A12b0", 0],
            ["#0A1A1233", 45],
            ["#0A1A12d0", 100],
          ],
        },
      ),
    ];
  },
  finding: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const d = Math.min(H * 1.16, W * 0.66);
    return [
      g.art(treeRings("accent"), { x: W - d * 0.72, y: (H - d) / 2, w: d, h: d }),
      g.stack(
        { x: m, y: m, w: W * 0.4, h: H - m * 2 },
        [
          g.title("Two droughts, two thin rings", {
            size: u * 8,
            weight: 300,
            lh: 1.02,
            ls: -0.025,
          }),
          g.text(
            "A core taken at breast height shows every summer since 2002. The marked years, 2010 and 2021, grew less than half of the others.",
            { size: u * 2.7, lh: 1.5, ink: "muted" },
          ),
        ],
        { justify: "space-between" },
      ),
    ];
  },
  counts: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const rows: [string, string, number, string][] = [
      ["Oak", "Quercus robur", 412, "+3"],
      ["Beech", "Fagus sylvatica", 388, "−41"],
      ["Hornbeam", "Carpinus betulus", 176, "+12"],
      ["Ash", "Fraxinus excelsior", 64, "−97"],
      ["Field maple", "Acer campestre", 58, "+9"],
    ];
    return [
      g.head(
        "Beech is leaving. Ash has almost gone.",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 6.6, weight: 300, lh: 1.05, ls: -0.02 },
      ),
      g.stack(
        { x: m, y: H * 0.3, w: W - m * 2, h: H * 0.7 - m },
        rows.map(([name, latin, n, change]) =>
          s.row(
            name,
            u * 3,
            [
              g.text(name, {
                size: u * 3.6,
                font: "display",
                weight: 400,
                style: { width: Math.round(W * 0.15) },
              }),
              g.text(latin, {
                size: u * 2.2,
                ink: "muted",
                style: { width: Math.round(W * 0.15) },
              }),
              s.box("Bar", {
                height: Math.round(u * 2.4),
                width: Math.round((n / 412) * (W * 0.34)),
                backgroundColor: token(change.startsWith("−") ? "accent" : "text"),
              }),
              g.text(`${n}`, { size: u * 2.6, font: "mono", style: { flexGrow: 1 } }),
              g.text(change, {
                size: u * 2.6,
                font: "mono",
                ink: change.startsWith("−") ? g.s.readable("bg", "accent") : "text",
              }),
            ],
            {
              alignSelf: "stretch",
              flexGrow: 1,
              borderTopWidth: 1,
              borderTopStyle: "solid",
              borderTopColor: token("border"),
            },
          ),
        ),
        { name: "Trees per hectare" },
      ),
    ];
  },
  place: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return [
      g.photo("road", { x: 0, y: 0, w: W * 0.58, h: H }),
      g.stack(
        { x: W * 0.58 + m * 0.8, y: m, w: W * 0.42 - m * 1.8, h: H - m * 2 },
        [
          g.title("Plot 9, where the\u00a0road\u00a0is", {
            size: u * 6.4,
            weight: 300,
            lh: 1.05,
            ls: -0.02,
          }),
          g.text(
            "Closest to the salt, furthest from the stream, and against every forecast the plot with most young trees. Light seems to count for more than we thought.",
            { size: u * 2.6, lh: 1.55, ink: "muted" },
          ),
        ],
        { justify: "space-between" },
      ),
    ];
  },
  ask: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const col = (when: string, what: string, cost: string) =>
      s.col(
        when,
        u * 2,
        [
          g.text(when, { size: u * 2.6, ink: "onAccent", weight: 600 }),
          g.text(what, {
            size: u * 3.8,
            font: "display",
            weight: 400,
            lh: 1.2,
            ink: "onAccent",
            style: { flexGrow: 1 },
          }),
          g.text(cost, { size: u * 2.6, font: "mono", ink: "onAccent" }),
        ],
        {
          width: 10,
          flexGrow: 1,
          paddingTop: Math.round(u * 2.4),
          borderTopWidth: Math.max(1, Math.round(u * 0.25)),
          borderTopStyle: "solid",
          borderTopColor: token("onAccent"),
          alignSelf: "stretch",
        },
      );
    return on(g, "accent", [
      g.head(
        "What we ask for",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 9, weight: 300, lh: 1, ls: -0.025, ink: "onAccent" },
      ),
      g.strip(
        { x: m, y: H * 0.42, w: W - m * 2, h: H * 0.58 - m },
        [
          col("This winter", "Fence plots 4 and 9 against deer", "€11,200"),
          col("Next spring", "Plant 600 hornbeams where ash stood", "€7,450"),
          col("Every year", "Three days for eight volunteers with tape measures", "€1,900"),
        ],
        { gap: u * 5, align: "stretch" },
      ),
    ]);
  },
};

// ── a lesson ──────────────────────────────────────────────────────────────────

/** Earth with its two bulges of water, and the moon that pulls. */
const tides = (labels: boolean): Art =>
  drawn("Earth, water, moon", 900, 420, [
    { oval: [300, 210, 268, 176], fill: "accent", opacity: 0.35 },
    { oval: [300, 210, 268, 176], stroke: "accent", sw: 5 },
    { oval: [300, 210, 150, 150], fill: "accent" },
    {
      d: "M214 128C250 96 300 104 312 134C330 160 286 170 300 204C290 236 236 232 220 204C196 190 190 150 214 128ZM340 220C376 206 410 226 402 258C388 300 350 316 336 290C322 262 318 236 340 220Z",
      fill: "surface",
    },
    { oval: [800, 210, 56, 56], fill: "pop" },
    { oval: [784, 194, 11, 11], fill: "text", opacity: 0.2 },
    { oval: [816, 226, 15, 15], fill: "text", opacity: 0.2 },
    ...(labels
      ? ([{ d: "M720 210L596 210M622 192L596 210L622 228", stroke: "text", sw: 6 }] as Part[])
      : []),
  ]);
export const lesson: Design = {
  question: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return on(g, "pop", [
      g.lines(
        ["Why does", "the sea come", "twice a day?"],
        { x: m, y: m, w: W - m * 2, h: H * 0.68 },
        { weight: 700, lh: 0.98, ls: -0.035, ink: g.s.readable("pop", "text") },
      ),
      g.put(
        "Think for one minute. Then tell the person on your left.",
        { x: m, y: H - m - u * 4, w: W * 0.7 },
        { size: u * 3.2, weight: 500, ink: g.s.readable("pop", "text") },
      ),
    ]);
  },
  picture: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const w = Math.min(W - m * 2, H * 1.34);
    const h = w * (420 / 900);
    return [
      g.head(
        "The moon pulls. The water follows.",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 7, weight: 700, lh: 1.05, ls: -0.03 },
      ),
      g.art(tides(true), { x: (W - w) / 2, y: H * 0.53 - h / 2, w, h }),
      g.put(
        "One bulge towards the moon, one on the far side. The earth turns underneath both.",
        { x: m, y: H - m - u * 4, w: W - m * 2 },
        { size: u * 3, ink: "muted", align: "center" },
      ),
    ];
  },
  curve: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const w = W - m * 2;
    const h = H * 0.42;
    let d = "";
    for (let i = 0; i <= 96; i++) {
      const t = i / 96;
      const y = h / 2 - Math.cos(t * Math.PI * 4 - 0.7) * h * 0.4 * (i > 48 ? 0.9 : 1);
      d += `${i ? "L" : "M"}${f(t * w)} ${f(y)}`;
    }
    return [
      g.head(
        "A day at Saltburn pier",
        { x: m, y: m, w },
        { size: u * 7, weight: 700, lh: 1.05, ls: -0.03 },
      ),
      g.art(
        drawn("Height of the water", w, h, [
          { d: `${d}L${f(w)} ${f(h)}L0 ${f(h)}Z`, fill: "accent", opacity: 0.25 },
          { d, stroke: "accent", sw: u * 0.8 },
          { d: `M0 ${f(h)}L${f(w)} ${f(h)}`, stroke: "text", sw: 3 },
        ]),
        { x: m, y: H * 0.3, w, h },
      ),
      ...["Midnight", "6:00", "Noon", "18:00", "Midnight"].map((t, i) =>
        g.put(
          t,
          { x: m + (w - u * 20) * (i / 4), y: H * 0.72 + u * 2, w: u * 20 },
          {
            size: u * 2.6,
            align: i === 0 ? "left" : i === 4 ? "right" : "center",
            name: `${t} ${i}`,
          },
        ),
      ),
      g.put(
        "When would you go looking for crabs? Mark two times.",
        { x: m, y: H - m - u * 3.4, w },
        { size: u * 3.2, weight: 600 },
      ),
    ];
  },
  try: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const step = (no: string, text: string, ink: Ink) =>
      s.col(
        text,
        u * 3,
        [
          g.text(no, { size: u * 14, font: "display", weight: 700, lh: 0.9, ink: s.readable(ink) }),
          g.text(text, { size: u * 3, weight: 500, lh: 1.35, ink: s.readable(ink) }),
        ],
        {
          width: 10,
          flexGrow: 1,
          alignSelf: "stretch",
          justifyContent: "space-between",
          backgroundColor: token(ink),
          ...padding(Math.round(u * 4)),
        },
      );
    return [
      g.head(
        "Make a tide in a tray",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 7, weight: 700, lh: 1.05, ls: -0.03 },
      ),
      g.strip(
        { x: 0, y: H * 0.28, w: W, h: H * 0.72 },
        [
          step("1", "Fill the tray two fingers deep. Put the ball in the middle.", "accent"),
          step("2", "Tilt towards you, slowly. Watch the ball, then both ends.", "surface"),
          step("3", "Draw where the water stood highest. How many places?", "pop"),
        ],
        { gap: 0, align: "stretch" },
      ),
    ];
  },
  homework: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const d = H * 0.8;
    return on(g, "text", [
      g.art(
        drawn("Moon", 200, 200, [
          { oval: [100, 100, 100, 100], fill: "pop" },
          { oval: [70, 62, 16, 16], fill: "text", opacity: 0.16 },
          { oval: [130, 120, 26, 26], fill: "text", opacity: 0.16 },
          { oval: [60, 134, 11, 11], fill: "text", opacity: 0.16 },
        ]),
        { x: W - d * 0.72, y: H * 0.1, w: d, h: d },
      ),
      g.lines(
        ["Look up", "tonight."],
        { x: m, y: m, w: W * 0.6, h: H * 0.46 },
        { weight: 700, lh: 0.98, ls: -0.035, ink: "bg" },
      ),
      g.put(
        "Draw the moon at eight o’clock on three evenings, and write down where you stood.",
        { x: m, y: H - m - u * 9, w: W * 0.42 },
        { size: u * 3.2, lh: 1.4, ink: "bg" },
      ),
    ]);
  },
};

// ── a lamp ────────────────────────────────────────────────────────────────────

/** A desk lamp with one joint; `lit` shows its light. */
const lamp = (lit: boolean): Art =>
  drawn("Lamp", 600, 700, [
    ...(lit
      ? ([{ d: "M168 214L-120 700L520 700L330 250Z", fill: "pop", opacity: 0.9 }] as Part[])
      : []),
    { d: "M424 664L488 360L300 176", stroke: "accent", sw: 16 },
    { oval: [488, 360, 22, 22], fill: "text" },
    {
      d: "M330 664L520 664C536 664 540 690 540 700L310 700C310 690 314 664 330 664Z",
      fill: "accent",
    },
    {
      d: "M352 128C300 76 208 92 172 154L150 206C148 214 152 218 160 220L330 262C340 264 346 260 348 252L366 190C372 168 368 144 352 128Z",
      fill: "accent",
    },
    { d: "M168 221L322 259C300 292 200 268 168 221Z", fill: lit ? "bg" : "muted" },
  ]);
export const nightLamp: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const h = H * 0.96;
    return [
      g.art(lamp(true), { x: W * 0.94 - h * 0.857, y: H - h, w: h * 0.857, h }),
      g.lines(
        ["Night", "shift"],
        { x: m, y: m, w: W * 0.5, h: H * 0.5 },
        { weight: 300, lh: 1, ls: -0.04 },
      ),
      g.put(
        "A lamp for people who are not finished yet",
        { x: m, y: H - m - u * 8, w: W * 0.3 },
        { size: u * 2.8, lh: 1.4, ink: "muted" },
      ),
    ];
  },
  one: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const d = H * 1.3;
    return [
      g.art(drawn("Beam", 400, 400, [{ oval: [200, 200, 200, 200], fill: "pop" }]), {
        x: W * 0.5,
        y: -H * 0.15,
        w: d,
        h: d,
      }),
      g.lines(
        ["It knows", "what time", "it is."],
        { x: m, y: m, w: W * 0.44, h: H * 0.62 },
        { weight: 300, lh: 1.04, ls: -0.04 },
      ),
      g.put(
        "Cool at two in the afternoon, candle at two in the morning. There is no app and nothing to set.",
        { x: m, y: H - m - u * 12, w: W * 0.32 },
        { size: u * 2.7, lh: 1.5, ink: "muted" },
      ),
    ];
  },
  parts: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const h = H * 0.8;
    const w = h * 0.857;
    const x = (W - w) / 2;
    const y = H - h - m;
    const at = (fx: number, fy: number) => [x + w * fx, y + h * fy] as const;
    const call = (
      fx: number,
      fy: number,
      side: "l" | "r",
      title: string,
      note: string,
    ): NodeSpec[] => {
      const [px, py] = at(fx, fy);
      const tw = W * 0.2;
      const tx = side === "l" ? m : W - m - tw;
      const from = side === "l" ? tx + tw + u * 2 : px;
      const to = side === "l" ? px : tx - u * 2;
      return [
        g.block("muted", { x: from, y: py, w: Math.max(2, to - from), h: Math.max(1, u * 0.14) }),
        g.put(
          title,
          { x: tx, y: py - u * 2.2, w: tw },
          { size: u * 3.2, font: "display", weight: 400, lh: 1.2 },
        ),
        g.put(note, { x: tx, y: py + u * 2.4, w: tw }, { size: u * 2.2, ink: "muted", lh: 1.45 }),
      ];
    };
    return [
      g.art(lamp(false), { x, y, w, h }),
      ...call(0.27, 0.26, "l", "Spun aluminium", "1.2 mm, painted in the harbour"),
      ...call(0.62, 0.95, "l", "Iron foot", "Heavy enough to stretch out over a drawing board"),
      ...call(0.82, 0.51, "r", "One joint", "Tightened with a coin, once a decade"),
    ];
  },
  numbers: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const cell = (v: string, unit: string, note: string) =>
      s.col(note, u * 1.4, [
        s.row(
          "Value",
          u * 1.4,
          [
            g.text(v, { size: u * 15, font: "display", weight: 300, lh: 1, ls: -0.05 }),
            g.text(unit, {
              size: u * 3,
              ink: g.s.readable("bg", "accent"),
              style: { paddingBottom: Math.round(u * 1.8) },
            }),
          ],
          { alignItems: "flex-end" },
        ),
        g.text(note, { size: u * 2.4, ink: "muted", lh: 1.45 }),
      ]);
    return [
      s.grid(
        "Numbers",
        2,
        u * 8,
        [
          cell("4.5", "watts", "At its brightest, less than a router"),
          cell("25", "years", "Until the light is half as bright as today"),
          cell("7", "parts", "Each can be ordered by itself"),
          cell("0", "screws", "You cannot lose what is not there"),
        ],
        { ...g.place({ x: m, y: m, w: W - m * 2, h: H - m * 2 }), alignContent: "space-between" },
      ),
    ];
  },
  price: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return on(g, "accent", [
      g.lines(
        ["€189, from", "1 October"],
        { x: m, y: m, w: W - m * 2, h: H * 0.6 },
        { weight: 300, lh: 1.04, ls: -0.05, ink: "onAccent" },
      ),
      g.put(
        "First to the 212 people who asked for it.\nThen to everybody.",
        { x: m, y: H - m - u * 8, w: W * 0.6 },
        { size: u * 3, lh: 1.4, ink: "onAccent" },
      ),
    ]);
  },
};

// ── a portfolio ───────────────────────────────────────────────────────────────

/** Floor plan of a small house round a yard. */
const plan = (): Art =>
  drawn("Plan", 620, 460, [
    { rect: [0, 0, 620, 460], fill: "surface" },
    { rect: [226, 150, 200, 170], fill: "border" },
    {
      d: "M10 10L610 10L610 450L360 450M290 450L10 450L10 10M226 10L226 60M226 118L226 320L426 320L426 262M426 206L426 150L226 150M426 150L426 10M426 320L426 450M226 320L226 366M226 420L226 450M10 236L120 236M182 236L226 236",
      stroke: "text",
      sw: 13,
    },
    { d: "M290 450A70 70 0 0 1 360 380L360 450", stroke: "text", sw: 3 },
    {
      d: "M226 60A58 58 0 0 0 168 118L226 118M426 206A56 56 0 0 1 482 262L426 262",
      stroke: "text",
      sw: 3,
    },
    { oval: [326, 235, 46, 46], fill: "accent" },
    {
      d: "M326 190L326 280M282 235L370 235M296 204L356 266M356 204L296 266",
      stroke: "surface",
      sw: 3,
    },
    { rect: [40, 40, 84, 120, 6], stroke: "text", sw: 4 },
    { rect: [40, 270, 150, 60, 6], stroke: "text", sw: 4 },
    { rect: [480, 330, 90, 90, 45], stroke: "text", sw: 4 },
    { d: "M460 30L590 30L590 74L460 74Z", stroke: "text", sw: 4 },
  ]);
export const portfolio: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    const size = g.fill("Ostrander Lind", W - m * 2, { weight: 400, ls: -0.045 });
    return [
      g.photo(
        "shutters",
        { x: W * 0.42, y: 0, w: W * 0.58, h: H - size * 1.25 - m },
        { alt: "House front with shutters" },
      ),
      g.put(
        "Architects for old houses\nand the people who move in",
        { x: m, y: m, w: W * 0.34 },
        { size: u * 2.6, lh: 1.45 },
      ),
      g.put(
        "Selected work, 2019 to 2026",
        { x: m, y: H - m - size * 1.25 - u * 4, w: W * 0.34 },
        { size: u * 2.2, ink: "muted" },
      ),
      g.head(
        "Ostrander Lind",
        { x: m, y: H - m - size * 1.08, w: W },
        { size, weight: 400, lh: 1.05, ls: -0.045, nowrap: true },
      ),
    ];
  },
  project: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    const pw = W * 0.46;
    return [
      g.head(
        "House round a lemon tree",
        { x: m, y: m, w: W * 0.4 },
        { size: u * 9, weight: 400, lh: 0.98, ls: -0.035 },
      ),
      g.put(
        "The tree was there first. We drew four rooms round it, and one door to each. In summer the yard is the fifth.",
        { x: m, y: H - m - u * 25, w: W * 0.32 },
        { size: u * 2.5, lh: 1.55 },
      ),
      g.put(
        "Vejer, 118 m², finished 2024",
        { x: m, y: H - m - u * 2.4, w: W * 0.36 },
        { size: u * 2.2, ink: "muted" },
      ),
      g.art(plan(), { x: W - m - pw, y: (H - pw * 0.742) / 2, w: pw, h: pw * 0.742 }),
    ];
  },
  photograph: (g) => {
    const { W, H, u } = g;
    return [
      g.cover(
        "pinkwall",
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("The street side, repainted by the neighbours’ vote", {
            size: u * 2.6,
            weight: 500,
            style: { color: WHITE },
          }),
        ],
        {
          pad: u * 5,
          justify: "flex-end",
          shade: [
            ["#2A101800", 60],
            ["#2A1018cc", 100],
          ],
        },
      ),
    ];
  },
  pair: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    const h = H - m * 2 - u * 8;
    return [
      g.photo("pots", { x: m, y: m, w: W * 0.36, h }),
      g.photo("ridges", {
        x: m + W * 0.36 + u * 3,
        y: m + h * 0.3,
        w: W * 0.64 - m * 2 - u * 3,
        h: h * 0.7,
      }),
      g.put(
        "What we keep: thresholds, wells, handles, the smell of the stairs.",
        { x: m + W * 0.36 + u * 3, y: m, w: W * 0.44 },
        { size: u * 4.2, font: "display", weight: 400, lh: 1.2, ls: -0.02 },
      ),
      g.put(
        "Kitchen wall, Vejer",
        { x: m, y: m + h + u * 2, w: W * 0.36 },
        { size: u * 2.2, ink: "muted" },
      ),
      g.put(
        "The view that decided the windows, Alto Lario",
        { x: m + W * 0.36 + u * 3, y: m + h + u * 2, w: W * 0.5 },
        { size: u * 2.2, ink: "muted" },
      ),
    ];
  },
  contact: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    return on(g, "text", [
      g.lines(
        ["Come and", "see the stairs."],
        { x: m, y: m, w: W - m * 2, h: H * 0.6 },
        { weight: 400, lh: 1, ls: -0.04, ink: "bg" },
      ),
      g.put(
        "Ostrander Lind\nCalle del Agua 4, Cádiz",
        { x: m, y: H - m - u * 7.4, w: W * 0.4 },
        { size: u * 2.6, lh: 1.45, ink: "bg" },
      ),
      g.put(
        "studio@ostranderlind.example\nMondays, without an appointment",
        { x: W * 0.5, y: H - m - u * 7.4, w: W * 0.5 - m },
        { size: u * 2.6, lh: 1.45, ink: "bg", align: "right" },
      ),
    ]);
  },
};
export { drawn, f, on };

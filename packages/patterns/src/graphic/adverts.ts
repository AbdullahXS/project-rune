/** Banner campaigns: one idea each, drawn anew for a strip, a column and a block. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art, Ink, Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { BLACK, type Design, type Gfx, WHITE } from "./kit.ts";

type Shape = "strip" | "column" | "block";
const shapeOf = (g: Gfx): Shape =>
  g.W / g.H >= 2.2 ? "strip" : g.H / g.W >= 1.8 ? "column" : "block";
/** A campaign says how it looks in each shape. */
const campaign = (by: Record<Shape, (g: Gfx) => NodeSpec[]>): Design => ({
  artwork: (g) => by[shapeOf(g)](g),
});
const art = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width,
  height,
  parts,
});

interface Call {
  x: number;
  y: number;
  /** Height of the button. */
  h: number;
  fill?: Ink;
  ink?: Ink;
  round?: number;
  /** Measured from the right edge. */
  right?: boolean;
  style?: StyleProps;
}
const call = (g: Gfx, label: string, o: Call): NodeSpec =>
  g.s.button(label, {
    fill: o.fill ?? "text",
    ink: o.ink ?? "bg",
    height: Math.round(o.h),
    size: Math.max(11, Math.round(o.h * 0.38)),
    padX: Math.round(o.h * 0.5),
    radius: o.round ?? 9999,
    style: {
      position: "absolute",
      top: Math.round(o.y),
      ...(o.right ? { right: Math.round(o.x) } : { left: Math.round(o.x) }),
      whiteSpace: "nowrap",
      ...o.style,
    },
  });

// ── night train ───────────────────────────────────────────────────────────────

/** Carriages with lit windows; in one of them somebody is already asleep. */
function carriages(count: number): Art {
  const w = 460;
  const parts: Part[] = [];
  for (let c = 0; c < count; c++) {
    const x = c * (w + 14);
    parts.push(
      { rect: [x, 0, w, 150, 22], fill: "surface" },
      { rect: [x, 112, w, 10], fill: "pop" },
      { rect: [x + w - 4, 60, 22, 60], fill: "border" },
    );
    for (let i = 0; i < 4; i++) {
      const wx = x + 26 + i * 106;
      const dark = (c * 4 + i) % 5 === 3;
      parts.push({ rect: [wx, 30, 86, 58, 14], fill: dark ? "bg" : "accent" });
      if ((c * 4 + i) % 7 === 1)
        parts.push(
          { rect: [wx + 8, 66, 70, 22, 8], fill: "pop" },
          { oval: [wx + 24, 62, 10, 10], fill: "bg" },
          {
            d: `M${wx + 38} 74Q${wx + 56} 52 ${wx + 78} 70L${wx + 78} 88L${wx + 38} 88Z`,
            fill: "text",
          },
        );
      else if (!dark)
        parts.push({
          d: `M${wx + 62} 30L${wx + 86} 30L${wx + 86} 74Q${wx + 66} 60 ${wx + 62} 30Z`,
          fill: "pop",
          opacity: 0.55,
        });
    }
    parts.push(
      { oval: [x + 90, 158, 16, 16], fill: "border" },
      { oval: [x + 132, 158, 16, 16], fill: "border" },
      { oval: [x + w - 90, 158, 16, 16], fill: "border" },
      { oval: [x + w - 132, 158, 16, 16], fill: "border" },
    );
  }
  return art("Night train", count * (w + 14) + 4, 174, parts);
}
const train = (g: Gfx, x: number, y: number, h: number, count = 3) => {
  const a = carriages(count);
  return g.art(a, { x, y, w: (a.width * h) / a.height, h });
};

export const nightTrain = campaign({
  strip: (g) => {
    const { W, H } = g;
    const low = H < 130;
    const m = H * 0.14;
    if (W < 500)
      return [
        // The window of the sleeper, cut close: the words need the rest.
        train(g, W * 0.56 - H * 0.81, H * 0.1, H * 1.5),
        g.block("bg", { x: 0, y: 0, w: W * 0.56, h: H }),
        g.lines(
          ["Asleep in Vienna,", "awake by the sea"],
          { x: m, y: m, w: W * 0.56 - m * 2, h: H - m * 2 },
          { weight: 600, lh: 1.08 },
        ),
      ];
    return [
      low
        ? train(g, W * 0.38, H * 0.18, (W * 0.44 * 174) / 952, 2)
        : train(g, W * 0.52, H * 0.42, H * 0.7),
      g.lines(
        low
          ? ["Asleep in Vienna,", "awake by the sea"]
          : ["Fall asleep in Vienna.", "Wake up by the sea."],
        {
          x: m,
          y: m,
          w: W * (low ? 0.36 : 0.47),
          h: low ? H - m * 2 : H * 0.42,
        },
        { weight: 600, lh: 1.06 },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Every night at 21:40, from €39",
              { x: m, y: H - m - H * 0.09, w: W * 0.4 },
              {
                size: H * 0.066,
                ink: "muted",
              },
            ),
          ]),
      call(g, "Berths", {
        x: low ? H * 0.2 : m,
        y: low ? H * 0.32 : m,
        h: low ? H * 0.38 : H * 0.18,
        right: true,
        fill: "pop",
        ink: g.s.readable("pop", "bg"),
      }),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    const a = carriages(3);
    const h = W * 0.42;
    const w = (a.width * h) / a.height;
    return [
      // The train climbs along the edge.
      g.art(
        a,
        { x: W - m * 0.6 - w / 2 - h / 2, y: H * 0.36 + w / 2 - h / 2, w, h },
        { transform: { rotate: -90 } },
      ),
      g.lines(
        ["Fall", "asleep", "in", "Vienna."],
        { x: m, y: m, w: W - m * 2, h: H * 0.3 },
        { weight: 600, lh: 1.02 },
      ),
      g.stack(
        { x: m, y: H * 0.4, w: W * 0.4, h: H * 0.6 - m },
        [
          g.text("Wake up by the sea.", {
            size: W * 0.085,
            font: "display",
            weight: 500,
            lh: 1.15,
          }),
          g.s.col(
            "Offer",
            W * 0.05,
            [
              g.text("21:40\nfrom €39", { size: Math.max(12, W * 0.055), ink: "muted", lh: 1.4 }),
              g.s.button("Berths", {
                fill: "pop",
                ink: g.s.readable("pop", "bg"),
                height: Math.round(Math.max(30, W * 0.14)),
                size: Math.round(Math.max(12, W * 0.05)),
                padX: Math.round(W * 0.06),
                radius: 9999,
              }),
            ],
            { alignItems: "flex-start" },
          ),
        ],
        { justify: "space-between" },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return [
      train(g, -u * 46, H - u * 38, u * 34),
      g.block("border", { x: 0, y: H - u * 5, w: W, h: u * 5 }),
      g.lines(
        ["Fall asleep in Vienna.", "Wake up by the sea."],
        { x: m, y: m, w: W - m * 2, h: H * 0.4 },
        { weight: 600, lh: 1.05 },
      ),
      g.put(
        "Every night at 21:40, from €39",
        { x: m, y: H * 0.5, w: W * 0.6 },
        { size: Math.max(12, u * 4), ink: "muted" },
      ),
      call(g, "Berths", {
        x: m,
        y: H * 0.47,
        h: Math.max(26, u * 10),
        right: true,
        fill: "pop",
        ink: g.s.readable("pop", "bg"),
      }),
    ];
  },
});

// ── bicycle repair ────────────────────────────────────────────────────────────

/** A wheel with one bent spoke. */
function wheel(): Art {
  const c = 300;
  const parts: Part[] = [
    { oval: [c, c, 286, 286], stroke: "text", sw: 24 },
    { oval: [c, c, 262, 262], stroke: "text", sw: 5 },
  ];
  for (let i = 0; i < 28; i++) {
    if (i === 20) continue;
    const a = (i / 28) * Math.PI * 2;
    const t = a + (i % 2 ? 0.55 : -0.55);
    const p = (r: number, q: number) =>
      `${(c + Math.cos(q) * r).toFixed(1)} ${(c + Math.sin(q) * r).toFixed(1)}`;
    parts.push({ d: `M${p(30, t)}L${p(258, a)}`, stroke: "text", sw: 3 });
  }
  parts.push(
    { d: "M286 274C250 220 300 190 262 150S300 90 268 46", stroke: "accent", sw: 11 },
    { oval: [c, c, 36, 36], fill: "text" },
    { oval: [c, c, 12, 12], fill: "bg" },
  );
  return art("Wheel with a bent spoke", 600, 600, parts);
}

export const repair = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    const d = low ? H * 2.3 : H * 1.8;
    return [
      g.art(wheel(), {
        x: low && W < 500 ? W * 0.55 : W - d * (low ? 0.86 : 0.8),
        y: H * 0.5 - d * 0.27,
        w: d,
        h: d,
      }),
      g.lines(
        ["Bent by nine.", "Riding by five."],
        { x: m, y: m, w: W * (low ? (W < 500 ? 0.47 : 0.48) : 0.52), h: low ? H - m * 2 : H * 0.6 },
        { weight: 800, lh: 0.98, ls: -0.035 },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Spoke & Sons, repairs while you work",
              { x: m, y: H - m - H * 0.1, w: W * 0.5 },
              { size: H * 0.07, weight: 500 },
            ),
          ]),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const d = W * 1.55;
    return [
      g.art(wheel(), { x: W * 0.12, y: H * 0.42, w: d, h: d }),
      g.lines(
        ["Bent by", "nine.", "Riding", "by five."],
        { x: m, y: m, w: W - m * 2, h: H * 0.36 },
        { weight: 800, lh: 0.95, ls: -0.04 },
      ),
      g.stack(
        { x: 0, y: H - W * 0.36, w: W, h: W * 0.36 },
        [
          g.text("Spoke & Sons", { size: W * 0.085, weight: 700, ink: "onAccent" }),
          g.text("Repairs while you work", { size: Math.max(11.5, W * 0.058), ink: "onAccent" }),
        ],
        {
          justify: "center",
          gap: W * 0.015,
          style: { backgroundColor: token("accent"), paddingLeft: Math.round(m) },
        },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const d = u * (W > H * 1.5 ? 118 : 86);
    return [
      g.art(wheel(), { x: W - d * (W > H * 1.5 ? 0.66 : 0.62), y: H - d * 0.62, w: d, h: d }),
      g.lines(
        ["Bent by nine.", "Riding by five."],
        { x: m, y: m, w: Math.min(W - m * 2, u * 104), h: u * 40 },
        { weight: 800, lh: 0.96, ls: -0.04 },
      ),
      g.stack(
        { x: m, y: H - m - u * 20, w: u * 50, h: u * 20 },
        [
          g.text("Spoke & Sons", { size: u * 5.4, weight: 700 }),
          g.text(W > H * 1.5 ? "Repairs while you work" : "Repairs while\nyou work", {
            size: Math.max(11.5, u * 4),
            lh: 1.3,
          }),
        ],
        { justify: "flex-end", gap: u },
      ),
    ];
  },
});

// ── opera ─────────────────────────────────────────────────────────────────────

/** An O that is also a singer in the last bar. */
const singer = (): Art =>
  art("Open mouth", 400, 520, [
    { oval: [200, 260, 200, 260], fill: "text" },
    { oval: [200, 268, 140, 196], fill: "bg" },
    { d: "M84 158C120 60 280 60 316 158C280 190 120 190 84 158Z", fill: "accent" },
    {
      d: "M92 384C120 320 164 304 200 322C236 304 280 320 308 384C280 440 244 464 200 464S120 440 92 384Z",
      fill: "pop",
    },
    { d: "M200 322L200 420", stroke: "bg", sw: 6 },
  ]);

export const opera = campaign({
  strip: (g) => {
    const { W, H, s } = g;
    const m = H * 0.13;
    const low = H < 130;
    const h = H - m * 1.2;
    const o = (h * 400) / 520;
    const size = Math.min(h * 0.96, g.fill("LUD", W * 0.42, { weight: 400 }));
    return [
      s.row(
        "Loud",
        H * 0.02,
        [
          g.text("L", { size, font: "display", weight: 400, lh: 0.8 }),
          s.vec(singer(), Math.round(o * 0.9), Math.round(h * 0.9)),
          g.text("UD", { size, font: "display", weight: 400, lh: 0.8 }),
        ],
        { ...g.place({ x: m, y: 0, w: W * 0.6, h: H }), alignItems: "center" },
      ),
      g.stack(
        { x: W * (low && W < 500 ? 0.68 : 0.66), y: m, w: W * 0.34 - m, h: H - m * 2 },
        [
          g.text("Salt and Fire", {
            size: low ? Math.min(H * 0.2, W * 0.046) : H * 0.12,
            weight: 700,
            lh: 1.15,
          }),
          g.text(low ? "Stadtoper, 9 May" : "An opera in three storms\nStadtoper, from 9 May", {
            size: Math.max(10.5, low ? Math.min(H * 0.14, W * 0.034) : H * 0.075),
            lh: 1.4,
          }),
        ],
        { justify: low ? "center" : "flex-end", gap: H * 0.02 },
      ),
    ];
  },
  column: (g) => {
    const { W, H, s } = g;
    const m = W * 0.08;
    const w = W - m * 2;
    const letter = (t: string) =>
      g.text(t, { size: w * 0.52, font: "display", weight: 400, lh: 0.78, align: "center" });
    return [
      g.stack(
        { x: m, y: m, w, h: H * 0.72 },
        [
          letter("L"),
          s.vec(singer(), Math.round(w * 0.74), Math.round(w * 0.74 * 1.3)),
          letter("UD"),
        ],
        { align: "center", justify: "space-between" },
      ),
      g.stack(
        { x: m, y: H * 0.8, w, h: H * 0.2 - m },
        [
          g.text("Salt and Fire", { size: W * 0.09, weight: 700 }),
          g.text("Stadtoper\nfrom 9 May", { size: Math.max(12, W * 0.062), lh: 1.4 }),
        ],
        { justify: "flex-end", gap: W * 0.02 },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const h = u * 58;
    const size = Math.min(h * 1.06, g.fill("LUDO", W - m * 2 - u * 6, { weight: 400 }));
    return [
      s.row(
        "Loud",
        u * 1.4,
        [
          g.text("L", { size, font: "display", weight: 400, lh: 0.8 }),
          s.vec(singer(), Math.round(size * 0.68), Math.round(size * 0.68 * 1.3)),
          g.text("UD", { size, font: "display", weight: 400, lh: 0.8 }),
        ],
        { ...g.place({ x: m, y: m * 0.8, w: W - m * 2, h: u * 62 }), alignItems: "center" },
      ),
      g.put(
        "Salt and Fire",
        { x: m, y: H - m - u * 13, w: W * 0.6 - m },
        { size: u * 6, weight: 700, lh: 1.1 },
      ),
      g.put(
        "An opera in three storms",
        { x: m, y: H - m - u * 5.4, w: W * 0.6 - m },
        { size: Math.max(11, u * 3.8) },
      ),
      g.put(
        "From 9 May",
        { x: W * 0.6, y: H - m - u * 5.4, w: W * 0.4 - m },
        { size: Math.max(11, u * 3.8), align: "right" },
      ),
    ];
  },
});

// ── seeds ─────────────────────────────────────────────────────────────────────

const plate = (g: Gfx, f: { x: number; y: number; w: number; h: number }, y = 35) =>
  g.photo("tulip", f, { y, alt: "Tulip, drawn by Redouté", style: { mixBlendMode: "multiply" } });

export const seeds = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    if (W < 500)
      return [
        plate(g, { x: W * 0.66, y: 0, w: W * 0.34, h: H }, 24),
        g.lines(
          ["Plant it in October.", "Forget it until April."],
          { x: m, y: m, w: W * 0.66 - m * 2, h: H - m * 2 },
          { weight: 500, lh: 1.04, ls: -0.02 },
        ),
      ];
    return [
      plate(g, { x: W * 0.6, y: low ? -H * 0.1 : -H * 0.05, w: W * 0.2, h: H * 1.2 }, 26),
      g.lines(
        ["Plant it in October.", "Forget it until April."],
        { x: m, y: m, w: W * 0.54, h: low ? H - m * 2 : H * 0.62 },
        { weight: 500, lh: 1, ls: -0.02 },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Wren & Daughters, bulbs by post",
              { x: m, y: H - m - H * 0.1, w: W * 0.5 },
              { size: H * 0.07, ink: "muted" },
            ),
          ]),
      call(g, "See bulbs", {
        x: m,
        y: H * 0.5 - (low ? H * 0.19 : H * 0.09),
        h: low ? H * 0.38 : H * 0.18,
        right: true,
        fill: "accent",
        ink: "onAccent",
        round: 0,
      }),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    return [
      plate(g, { x: 0, y: H * 0.35, w: W, h: H * 0.45 }, 22),
      g.lines(
        ["Plant it in", "October.", "Forget it", "until April."],
        { x: m, y: m, w: W - m * 2, h: H * 0.27 },
        { weight: 500, lh: 0.96, ls: -0.02 },
      ),
      g.stack(
        { x: m, y: H * 0.82, w: W - m * 2, h: H * 0.18 - m },
        [
          g.text("Wren & Daughters", { size: Math.max(12, W * 0.062), ink: "muted" }),
          g.s.button("See bulbs", {
            fill: "accent",
            ink: "onAccent",
            height: Math.round(Math.max(32, W * 0.15)),
            size: Math.round(Math.max(13, W * 0.055)),
            radius: 0,
            style: { alignSelf: "stretch" },
          }),
        ],
        { justify: "flex-end", gap: W * 0.04 },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const wide = W > H * 1.5;
    return [
      plate(
        g,
        { x: W * (wide ? 0.56 : 0.52), y: -u * 4, w: W * (wide ? 0.44 : 0.5), h: H + u * 8 },
        30,
      ),
      g.lines(
        ["Plant it in", "October.", "Forget it", "until April."],
        { x: m, y: m, w: W * (wide ? 0.46 : 0.4), h: H * 0.6 },
        { weight: 500, lh: 0.96, ls: -0.025 },
      ),
      call(g, "See bulbs", {
        x: m,
        y: H - m - Math.max(28, u * 11),
        h: Math.max(28, u * 11),
        fill: "accent",
        ink: "onAccent",
        round: 0,
      }),
    ];
  },
});

// ── swimming ──────────────────────────────────────────────────────────────────

/** Water with a live surface: what lies behind it is still seen. */
function water(W: number, H: number, waves: number, deep: number): Art {
  const s = W / waves;
  const a = s * 0.16;
  const wave = (top: number, up: number) => {
    let d = `M0 ${top.toFixed(1)}`;
    for (let i = 0; i < waves; i++)
      d += `q${(s / 4).toFixed(1)} ${(-up).toFixed(1)} ${(s / 2).toFixed(1)} 0t${(s / 2).toFixed(1)} 0`;
    return `${d}L${W} ${H}L0 ${H}Z`;
  };
  // A little wider than asked, so that no edge shows on a rounded pixel.
  return art("Water", W - 1, H, [
    { d: wave(a, a), fill: "accent", opacity: 0.8 },
    { d: wave(deep, -a), fill: "accent" },
  ]);
}

export const swim = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    const size = Math.min(
      H * (low ? 0.72 : 0.5),
      g.fill("Swim at forty", W < 500 ? W - m * 2 : W * 0.72, { weight: 700, ls: -0.04 }),
    );
    const top = H * (low ? 0.12 : 0.14);
    const level = top + size * 0.56;
    return [
      g.head(
        "Swim at forty",
        { x: m, y: top, w: W },
        { size, weight: 700, lh: 1, ls: -0.04, nowrap: true },
      ),
      g.art(water(W, H - level, low ? 12 : 9, size * 0.72), { x: 0, y: level, w: W, h: H - level }),
      ...(low
        ? []
        : [
            g.put(
              "Six evenings, four people, one patient teacher",
              { x: m, y: H - m - H * 0.09, w: W * 0.6 },
              {
                size: H * 0.072,
                weight: 500,
                ink: "onAccent",
                style: { backgroundColor: token("accent"), width: "auto" },
              },
            ),
          ]),
      // The smallest banner is all words: there the whole of it is the button.
      ...(W < 500
        ? []
        : [
            call(g, "Begin", {
              x: m,
              y: low ? H * 0.12 : m,
              h: low ? H * 0.38 : H * 0.2,
              right: true,
              fill: "pop",
              ink: g.s.readable("pop", "text"),
            }),
          ]),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const w = W - m * 2;
    const size = g.fill("Swim", w, { weight: 700, ls: -0.05 });
    const two = g.fill("at forty", w, { weight: 700, ls: -0.04 });
    const top = H * 0.2;
    const level = top + size * 0.95 + two * 0.62;
    return [
      g.put("Lido 29", { x: m, y: m, w }, { size: Math.max(13, W * 0.07), weight: 600 }),
      g.head("Swim", { x: m, y: top, w: W }, { size, weight: 700, lh: 1, ls: -0.05, nowrap: true }),
      g.put(
        "at forty",
        { x: m, y: top + size * 0.95, w: W },
        { size: two, font: "display", weight: 700, lh: 1, ls: -0.04, nowrap: true },
      ),
      g.art(water(W, H - level, 3, W * 0.4), { x: 0, y: level, w: W, h: H - level }),
      g.stack(
        { x: m, y: H - m - W * 0.62, w, h: W * 0.62 },
        [
          g.text("Six evenings, four people, one patient teacher.", {
            size: Math.max(13, W * 0.066),
            weight: 500,
            ink: "onAccent",
            lh: 1.35,
            style: { backgroundColor: token("accent") },
          }),
          g.s.button("Begin", {
            fill: "pop",
            ink: g.s.readable("pop", "text"),
            height: Math.round(Math.max(34, W * 0.15)),
            size: Math.round(Math.max(13, W * 0.06)),
            radius: 9999,
            style: { alignSelf: "stretch" },
          }),
        ],
        { justify: "flex-end", gap: W * 0.06 },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const w = W - m * 2;
    const one = W > H * 1.5;
    const size = one
      ? g.fill("Swim at forty", w, { weight: 700, ls: -0.045 })
      : g.fill("at forty", w, { weight: 700, ls: -0.045 });
    const top = H * (one ? 0.17 : 0.06);
    const level = top + size * (one ? 0.6 : 1.5);
    return [
      g.head(
        one ? "Swim at forty" : "Swim\nat forty",
        { x: m, y: top, w: W },
        { size, weight: 700, lh: 0.94, ls: -0.045 },
      ),
      g.art(water(W, H - level, 5, size * 0.72), { x: 0, y: level, w: W, h: H - level }),
      g.put(
        "Six evenings, four people,\none patient teacher.",
        { x: m, y: H - m - u * 11, w: W * 0.56 },
        {
          size: Math.max(11.5, u * 4),
          weight: 500,
          ink: "onAccent",
          lh: 1.35,
          style: { backgroundColor: token("accent") },
        },
      ),
      call(g, "Begin", {
        x: m,
        y: H - m - Math.max(28, u * 11),
        h: Math.max(28, u * 11),
        right: true,
        fill: "pop",
        ink: g.s.readable("pop", "text"),
      }),
    ];
  },
});

// ── paint ─────────────────────────────────────────────────────────────────────

const DAWN: [string, string, string][] = [
  ["#20304F", "Last star", "white"],
  ["#4B5C86", "Milk lorry", "white"],
  ["#8C86A8", "First bird", "black"],
  ["#CFA0A4", "Kettle on", "black"],
  ["#F0B48F", "Ten to six", "black"],
  ["#FBD9A5", "Window open", "black"],
];
const chips = (
  g: Gfx,
  f: { x: number; y: number; w: number; h: number },
  down: boolean,
  size: number,
) =>
  DAWN.map(([color, name, ink], i) => {
    const n = DAWN.length;
    return g.stack(
      down
        ? { x: f.x, y: f.y + (f.h / n) * i, w: f.w, h: f.h / n + 1 }
        : { x: f.x + (f.w / n) * i, y: f.y, w: f.w / n + 1, h: f.h },
      size > 0
        ? [
            g.text(name, {
              size,
              weight: 500,
              lh: 1.15,
              style: { color: ink === "white" ? WHITE : BLACK },
            }),
          ]
        : [],
      {
        name,
        justify: "flex-end",
        style: {
          backgroundColor: color,
          ...padding(Math.round(size * 0.7), Math.round(size * 0.8)),
        },
      },
    );
  });

export const paint = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    const x = W * 0.46;
    return [
      ...chips(g, { x, y: 0, w: W - x, h: H }, false, low ? 0 : H * 0.056),
      g.lines(
        ["The colour", "of six o’clock"],
        { x: m, y: m, w: x - m * 2, h: low ? H - m * 2 : H * 0.6 },
        { weight: 300, lh: 1.05, ls: -0.03 },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Farbe Nord mixes it from €24 a tin",
              { x: m, y: H - m - H * 0.09, w: x - m },
              { size: H * 0.066, ink: "muted" },
            ),
          ]),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    return [
      ...chips(g, { x: 0, y: 0, w: W, h: H * 0.62 }, true, Math.max(12, W * 0.055)),
      g.lines(
        ["The colour", "of six", "o’clock"],
        { x: m, y: H * 0.65, w: W - m * 2, h: H * 0.21 },
        { weight: 300, lh: 1.04, ls: -0.03 },
      ),
      g.put(
        "Farbe Nord, from €24",
        { x: m, y: H - m - Math.max(13, W * 0.055) * 1.3, w: W - m },
        { size: Math.max(12, W * 0.055), ink: "muted" },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return [
      ...chips(g, { x: 0, y: 0, w: W, h: H * 0.5 }, false, W > 600 ? u * 3 : 0),
      g.lines(
        ["The colour", "of six o’clock"],
        { x: m, y: H * 0.5 + m, w: W * 0.72, h: H * 0.34 - m * 0.4 },
        { weight: 300, lh: 1.04, ls: -0.03 },
      ),
      g.put(
        "Farbe Nord, from €24 a tin",
        { x: m, y: H - m - u * 4, w: W * 0.7 },
        { size: Math.max(11.5, u * 3.8), ink: "muted" },
      ),
    ];
  },
});

// ── museum by night ───────────────────────────────────────────────────────────

export const late = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    return [
      g.photo(
        "shells",
        { x: W * 0.5, y: 0, w: W * 0.5, h: H },
        { y: 30, alt: "Shells of single cells, drawn by Ernst Haeckel" },
      ),
      g.block("bg", { x: 0, y: 0, w: W * 0.5, h: H }),
      g.lines(
        ["The shells", "are awake"],
        { x: m, y: m, w: W * 0.46 - m, h: low ? H - m * 2 : H * 0.6 },
        { weight: 400, lh: 0.96, ls: -0.025 },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Thursdays until midnight, €6",
              { x: m, y: H - m - H * 0.09, w: W * 0.4 },
              { size: H * 0.072, ink: g.s.readable("bg", "accent"), weight: 500 },
            ),
          ]),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    return [
      g.photo(
        "shells",
        { x: 0, y: 0, w: W, h: H * 0.62 },
        { y: 40, alt: "Shells of single cells, drawn by Ernst Haeckel" },
      ),
      g.lines(
        ["The shells", "are awake"],
        { x: m, y: H * 0.64, w: W - m * 2, h: H * 0.2 },
        { weight: 400, lh: 0.96, ls: -0.025 },
      ),
      g.stack(
        { x: m, y: H * 0.84, w: W - m * 2, h: H * 0.16 - m },
        [
          g.text("Thursdays\nuntil midnight, €6", {
            size: Math.max(13, W * 0.065),
            ink: g.s.readable("bg", "accent"),
            weight: 500,
            lh: 1.35,
          }),
        ],
        { justify: "flex-end" },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    return [
      g.photo(
        "shells",
        { x: 0, y: 0, w: W, h: H },
        { y: 22, alt: "Shells of single cells, drawn by Ernst Haeckel" },
      ),
      g.stack(
        { x: 0, y: H * 0.5, w: W, h: H * 0.5 },
        [
          g.title("The shells are awake", {
            size: g.fill("The shells are awake", W - m * 2, {
              weight: 400,
              ls: -0.025,
              max: u * 22,
            }),
            weight: 400,
            lh: 1,
            ls: -0.025,
            nowrap: true,
          }),
          g.text("Museum of Shells and Stones\nThursdays until midnight", {
            size: Math.max(11.5, u * 4),
            ink: g.s.readable("bg", "accent"),
            weight: 500,
            lh: 1.3,
          }),
        ],
        {
          justify: "center",
          gap: u * 3.4,
          style: {
            backgroundColor: token("bg"),
            paddingLeft: Math.round(m),
            paddingRight: Math.round(m),
          },
        },
      ),
    ];
  },
});

// ── savings ───────────────────────────────────────────────────────────────────

/** The point in 3.1 has begun to grow. */
const sprout = (): Art =>
  art("Seedling", 120, 300, [
    { oval: [60, 280, 20, 20], fill: "text" },
    { d: "M60 270C58 200 66 150 58 86", stroke: "accent", sw: 9 },
    { d: "M59 120C16 118 0 84 2 50C42 50 62 80 59 120Z", fill: "accent" },
    { d: "M59 96C62 46 88 20 118 18C122 62 100 96 59 96Z", fill: "pop" },
  ]);
const rate = (g: Gfx, x: number, y: number, size: number): NodeSpec[] => {
  const three = (size * g.fill("3", 100)) / g.fill("3", 100);
  return [
    g.s.row(
      "Rate",
      Math.round(size * 0.015),
      [
        g.title("3", { size: three, weight: 700, lh: 0.8, ls: -0.04 }),
        g.s.vec(sprout(), Math.round(size * 0.27), Math.round(size * 0.675), {
          marginBottom: Math.round(size * 0.05),
        }),
        g.text("1%", { size, font: "display", weight: 700, lh: 0.8, ls: -0.05 }),
      ],
      { ...g.place({ x, y, w: size * 2.6 }), alignItems: "flex-end" },
    ),
  ];
};

export const savings = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    if (W < 500) {
      // One number, one short line below it, and the button free beside them.
      const big = H * 0.56;
      return [
        ...rate(g, m, H * 0.13, big),
        g.put(
          "a year on savings",
          { x: m, y: H * 0.68, w: W * 0.6 },
          { size: 15, weight: 600, lh: 1.1, nowrap: true },
        ),
        call(g, "Join", {
          x: m,
          y: H * 0.29,
          h: H * 0.42,
          right: true,
          fill: "accent",
          ink: "onAccent",
          round: 6,
        }),
      ];
    }
    const size = Math.min(H * 0.86, W * 0.2);
    return [
      ...rate(g, m, (H - size * 0.76) / 2, size),
      g.lines(
        low ? ["Money that", "likes staying in"] : ["Money that likes", "staying at home"],
        {
          x: m + size * 2.35,
          y: m,
          w: W - m * 2 - size * 2.35 - (low ? H * 1.1 : 0),
          h: low ? H - m * 2 : H * 0.5,
        },
        { weight: 600, lh: 1.08, to: low ? "middle" : "top" },
      ),
      ...(low
        ? []
        : [
            g.put(
              "Old Slipway Credit Union, east bank",
              { x: m + size * 2.35, y: H - m - H * 0.09, w: W * 0.5 },
              { size: H * 0.066, ink: "muted" },
            ),
          ]),
      call(g, "Join", {
        x: m,
        y: low ? H * 0.31 : H - m - H * 0.2,
        h: low ? H * 0.38 : H * 0.2,
        right: true,
        fill: "accent",
        ink: "onAccent",
        round: 6,
      }),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const size = (W - m * 2) / 2.12;
    return [
      ...rate(g, m, m, size),
      g.lines(
        ["Money", "that likes", "staying", "at home"],
        { x: m, y: H * 0.36, w: W - m * 2, h: H * 0.34 },
        { weight: 600, lh: 1.02 },
      ),
      g.stack(
        { x: m, y: H * 0.72, w: W - m * 2, h: H * 0.28 - m },
        [
          g.text("Old Slipway Credit Union", {
            size: Math.max(12, W * 0.06),
            ink: "muted",
            lh: 1.35,
          }),
          g.s.button("Join", {
            fill: "accent",
            ink: "onAccent",
            height: Math.round(Math.max(34, W * 0.15)),
            size: Math.round(Math.max(13, W * 0.06)),
            radius: 6,
            style: { alignSelf: "stretch" },
          }),
        ],
        { justify: "flex-end", gap: W * 0.05 },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const size = u * 38;
    return [
      ...rate(g, m, m, size),
      g.lines(
        ["Money that likes", "staying at home"],
        { x: m, y: H * 0.46, w: Math.min(W - m * 2, u * 110), h: u * 28 },
        { weight: 600, lh: 1.06 },
      ),
      g.put(
        "Old Slipway Credit Union",
        { x: m, y: H - m - u * 7, w: W * 0.6 },
        { size: Math.max(12, u * 4.2), ink: "muted" },
      ),
      call(g, "Join", {
        x: m,
        y: H - m - Math.max(28, u * 11),
        h: Math.max(28, u * 11),
        right: true,
        fill: "accent",
        ink: "onAccent",
        round: 6,
      }),
    ];
  },
});

// ── on the lake ───────────────────────────────────────────────────────────────

const lake = (
  g: Gfx,
  lines: string[],
  note: string,
  pad: number,
  size: number,
  keep: "center" | "bottom",
) =>
  g.cover(
    "kayak",
    { x: 0, y: 0, w: g.W, h: g.H },
    [
      g.title(lines.join("\n"), {
        size,
        weight: 600,
        lh: 1.02,
        ls: -0.03,
        style: { color: WHITE },
      }),
      ...(note
        ? [
            g.text(note, {
              size: Math.max(12, size * 0.3),
              lh: 1.35,
              weight: 500,
              style: { color: WHITE },
            }),
          ]
        : []),
    ],
    {
      pad,
      keep,
      justify: "space-between",
      gap: 4,
      shade: [
        ["#04263Ad9", 0],
        ["#04263A22", 60],
        ["#04263A99", 100],
      ],
      angle: g.W > g.H * 2 ? 90 : 180,
    },
  );
export const kayaks = campaign({
  strip: (g) => {
    const low = g.H < 130;
    const m = g.H * 0.14;
    const text = low ? ["Nobody can", "call you here"] : ["Nobody can", "call you here"];
    const size = Math.min(
      g.H * (low ? 0.36 : 0.3),
      g.fill("call you here", g.W * 0.56, { weight: 600, ls: -0.03 }),
    );
    return [
      lake(g, text, low ? "" : "Kayaks by the hour, North Jetty, €14", m, size, "center"),
      call(g, "Hire one", {
        x: m,
        y: low ? g.H * 0.31 : g.H - m - g.H * 0.2,
        h: low ? g.H * 0.38 : g.H * 0.2,
        right: true,
        fill: "accent",
        ink: "onAccent",
      }),
    ];
  },
  column: (g) => {
    const m = g.W * 0.09;
    const size = g.fill("Nobody", g.W - m * 2, { weight: 600, ls: -0.03 });
    return [
      lake(
        g,
        ["Nobody", "can", "call you", "here"],
        "Kayaks by the hour\nNorth Jetty, €14",
        m,
        size,
        "center",
      ),
    ];
  },
  block: (g) => {
    const m = g.u * 7;
    const size = Math.min(
      g.u * 17,
      g.fill("call you here", g.W - m * 2, { weight: 600, ls: -0.03 }),
    );
    return [
      lake(g, ["Nobody can", "call you here"], "Kayaks by the hour, €14", m, size, "center"),
      call(g, "Hire one", {
        x: m,
        y: g.H - m - Math.max(28, g.u * 11),
        h: Math.max(28, g.u * 11),
        right: true,
        fill: "accent",
        ink: "onAccent",
      }),
    ];
  },
});

// ── a job ─────────────────────────────────────────────────────────────────────

/** Four in the morning. */
const clock = (): Art => {
  const parts: Part[] = [{ oval: [200, 200, 192, 192], fill: "text" }];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const p = (r: number) =>
      `${(200 + Math.sin(a) * r).toFixed(1)} ${(200 - Math.cos(a) * r).toFixed(1)}`;
    parts.push({ d: `M${p(i % 3 ? 160 : 146)}L${p(174)}`, stroke: "bg", sw: i % 3 ? 7 : 14 });
  }
  parts.push(
    { d: "M200 200L200 74", stroke: "bg", sw: 13 },
    { d: "M200 200L276 244", stroke: "pop", sw: 20 },
    { oval: [200, 200, 15, 15], fill: "pop" },
  );
  return art("Clock at four", 400, 400, parts);
};

export const baker = campaign({
  strip: (g) => {
    const { W, H } = g;
    const m = H * 0.14;
    const low = H < 130;
    const d = low ? H - m * 1.4 : H * 1.3;
    return [
      g.art(clock(), { x: low ? m : W - d * 0.86, y: low ? m * 0.7 : -H * 0.12, w: d, h: d }),
      g.lines(
        ["Wanted: somebody who", "thinks this is morning"],
        {
          x: low ? m * 2 + d : m,
          y: m,
          w: low ? W * (W > 500 ? 0.56 : 0.62) : W * 0.6,
          h: low ? H - m * 2 : H * 0.5,
        },
        { weight: 700, lh: 1.04, ls: -0.03, to: low ? "middle" : "top" },
      ),
      ...(low
        ? W > 500
          ? [call(g, "Bake here", { x: m, y: H * 0.31, h: H * 0.38, right: true, round: 0 })]
          : []
        : [
            g.put(
              "Baker, full time, two loaves a day are yours",
              { x: m, y: H - m - H * 0.1, w: W * 0.6 },
              { size: H * 0.07, weight: 500 },
            ),
          ]),
    ];
  },
  column: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const d = W * 1.2;
    return [
      g.art(clock(), {
        x: -W * 0.1,
        // On a short column only the upper half of it comes up behind the line.
        y: Math.max(H * 0.4, H - d * 0.86 - W * 0.24),
        w: d,
        h: d,
      }),
      g.lines(
        ["Wanted:", "somebody", "who thinks", "this is", "morning"],
        { x: m, y: m, w: W - m * 2, h: H * 0.34 },
        { weight: 700, lh: 1, ls: -0.035 },
      ),
      g.stack(
        { x: 0, y: H - W * 0.26, w: W, h: W * 0.26 },
        [
          g.text(W < 200 ? "Baker wanted" : "Baker, full time. Oven 5", {
            size: Math.max(13, W * 0.065),
            weight: 600,
          }),
        ],
        { justify: "center", style: { backgroundColor: token("bg"), paddingLeft: Math.round(m) } },
      ),
    ];
  },
  block: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const d = u * 82;
    return [
      g.art(clock(), { x: W - d * 0.78, y: H - d * 0.74, w: d, h: d }),
      g.lines(
        W > H * 1.5
          ? ["Wanted: somebody who", "thinks this is morning"]
          : ["Wanted: somebody", "who thinks this", "is morning"],
        { x: m, y: m, w: W - m * 2, h: H * 0.42 },
        { weight: 700, lh: 1.02, ls: -0.035 },
      ),
      g.put(
        "Baker, full time.\nTwo loaves a day\nare yours.",
        { x: m, y: H - m - u * 18, w: u * 46 },
        { size: Math.max(11.5, u * 4.2), weight: 500, lh: 1.35 },
      ),
    ];
  },
});

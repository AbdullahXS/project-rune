/** Packaging, second shelf: ten things from ten shops, each with its own idea for the front. */
import type { NodeSpec } from "@rune/document";
import { type Art, at, type Ink, type Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { barcode } from "./brand.ts";
import type { Design, Gfx } from "./kit.ts";

const f = (v: number) => Math.round(v * 10) / 10;
const drawn = (name: string, width: number, height: number, parts: Part[]): Art => ({
  name,
  width: f(width),
  height: f(height),
  parts,
});
const full = (g: Gfx, a: Art) => g.art(a, { x: 0, y: 0, w: g.W, h: g.H });
/** A panel of one colour; its words lie inside it, so their contrast can be measured. */
const panel = (
  g: Gfx,
  ink: Ink,
  box: { x: number; y: number; w: number; h: number },
  children: NodeSpec[],
  pad: number,
  o: {
    name?: string;
    justify?: "flex-start" | "center" | "flex-end" | "space-between";
    align?: "flex-start" | "center" | "flex-end" | "stretch";
    gap?: number;
  } = {},
) =>
  g.stack(box, children, {
    name: o.name ?? "Panel",
    justify: o.justify ?? "space-between",
    align: o.align ?? "flex-start",
    gap: o.gap ?? 0,
    style: { ...padding(Math.round(pad)), backgroundColor: token(ink) },
  });
const code = (g: Gfx, w: number, h: number): NodeSpec =>
  g.s.box(
    "Quiet zone",
    {
      ...padding(Math.round(h * 0.12), Math.round(w * 0.08)),
      backgroundColor: "#FFFFFF",
      flexShrink: 0,
    },
    [
      g.s.vec(
        { ...barcode(), parts: barcode().parts.map((p) => ({ ...p, fill: "text" as const })) },
        Math.round(w),
        Math.round(h),
      ),
    ],
  );

// ── tea ───────────────────────────────────────────────────────────────────────

/** Terraces going up into the fog. */
const terraces = (w: number, h: number): Art => {
  const parts: Part[] = [
    { rect: [0, 0, w, h], fill: "bg" },
    { oval: [w * 0.66, h * 0.2, w * 0.2, w * 0.2], fill: "pop" },
  ];
  const n = 13;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = h * (0.2 + 0.8 * t ** 1.15);
    const a = h * (0.018 + 0.02 * t);
    const s = i % 2 ? 1 : -1;
    parts.push({
      d: `M0 ${f(y + a * s)}C${f(w * 0.25)} ${f(y - a * 2 * s)} ${f(w * 0.45)} ${f(y + a * 2.4 * s)} ${f(w * 0.62)} ${f(y)}S${f(w * 0.9)} ${f(y - a * 2 * s)} ${f(w)} ${f(y + a * s)}L${f(w)} ${f(h)}L0 ${f(h)}Z`,
      fill: i % 3 === 0 ? "accent" : i % 3 === 1 ? "muted" : "border",
      opacity: f(0.35 + 0.65 * t),
    });
  }
  return drawn("Terraces", w, h, parts);
};
export const teaTin: Design = {
  front: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    const w = Math.min(W * 0.62, H * 0.3);
    return [
      full(g, terraces(W, H)),
      panel(
        g,
        "surface",
        { x: (W - w) / 2, y: H * 0.36, w, h: w * 1.32 },
        [
          g.text("Third fog", {
            size: w * 0.2,
            font: "display",
            weight: 400,
            lh: 1,
            align: "center",
            style: { alignSelf: "stretch" },
          }),
          g.text("Green tea, picked before the sun reaches the slope", {
            size: w * 0.082,
            lh: 1.35,
            align: "center",
            ink: "muted",
            style: { alignSelf: "stretch" },
          }),
          g.text("80 g", {
            size: w * 0.09,
            weight: 600,
            align: "center",
            style: { alignSelf: "stretch" },
          }),
        ],
        m * 0.8,
        { name: "Label" },
      ),
    ];
  },
  back: (g) => {
    const { W, H } = g;
    const m = W * 0.1;
    const k = Math.min(W / 227, H / 567);
    const step = (a: string, b: string) =>
      g.s.row(
        a,
        6,
        [
          g.text(a, {
            size: 11 * k,
            ink: g.s.readable("accent", "onAccent"),
            style: { flexGrow: 1 },
          }),
          g.text(b, { size: 11 * k, ink: g.s.readable("accent", "onAccent"), weight: 600 }),
        ],
        {
          alignSelf: "stretch",
          borderTopWidth: 1,
          borderTopStyle: "solid",
          borderTopColor: token("muted"),
          paddingTop: Math.round(7 * k),
          paddingBottom: Math.round(7 * k),
        },
      );
    return [
      panel(
        g,
        "accent",
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("Pour, wait, look out of the window.", {
            size: 21 * k,
            font: "display",
            weight: 400,
            lh: 1.15,
            ink: g.s.readable("accent", "onAccent"),
          }),
          g.s.col(
            "Brewing",
            0,
            [
              step("Leaves", "2 spoons"),
              step("Water", "75 °C"),
              step("First cup", "90 seconds"),
              step("Third cup", "3 minutes"),
            ],
            { alignSelf: "stretch" },
          ),
          g.s.col("Facts", Math.round(9 * k), [
            g.text("Camellia sinensis, nothing else. Keep dry, dark and away from coffee.", {
              size: 10 * k,
              lh: 1.45,
              ink: g.s.readable("accent", "onAccent"),
            }),
            code(g, 110 * k, 40 * k),
          ]),
        ],
        m,
        { name: "Back" },
      ),
    ];
  },
};

// ── chocolate ─────────────────────────────────────────────────────────────────

export const chocolate: Design = {
  front: (g) => {
    const { W, H } = g;
    const m = W * 0.075;
    // A hundred pieces; seventy two of them are cocoa.
    const cols = 10;
    const s = (W - m * 2) / cols;
    const parts: Part[] = Array.from(
      { length: 100 },
      (_, i): Part => ({
        rect: [(i % cols) * s, Math.floor(i / cols) * s, s * 0.88, s * 0.88, s * 0.1],
        fill: i < 72 ? "text" : i < 98 ? "pop" : "accent",
      }),
    );
    return [
      g.art(drawn("A hundred pieces", s * cols, s * 10, parts), {
        x: m,
        y: m,
        w: s * cols,
        h: s * 10,
      }),
      g.stack(
        { x: m, y: m + s * 10 + m * 0.4, w: W - m * 2, h: H - m * 2 - s * 10 - m * 0.4 },
        [
          g.title("72 cocoa,\n26 sugar, 2 salt", {
            size: W * 0.082,
            weight: 800,
            lh: 1.06,
            ls: -0.025,
          }),
          g.s.row(
            "Foot",
            0,
            [
              g.text("Sum of Parts, dark chocolate", {
                size: Math.max(11, W * 0.034),
                weight: 500,
                style: { flexGrow: 1 },
              }),
              g.text("90 g", { size: Math.max(11, W * 0.034), weight: 700 }),
            ],
            { alignSelf: "stretch" },
          ),
        ],
        { justify: "space-between" },
      ),
    ];
  },
  back: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    const k = W / 378;
    return [
      panel(
        g,
        "text",
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("What is missing: vanilla, soy, a story about a monk.", {
            size: 29 * k,
            font: "display",
            weight: 800,
            lh: 1.08,
            ls: -0.02,
            ink: "bg",
          }),
          g.text(
            "Cocoa beans from the cooperative at Akwapim, raw cane sugar, sea salt. May contain traces of hazelnut, because we eat them while we work.",
            { size: 13 * k, lh: 1.5, ink: "bg" },
          ),
          g.s.row("Foot", 0, [code(g, 130 * k, 46 * k)], {}),
        ],
        m,
        { name: "Back" },
      ),
    ];
  },
};

// ── coffee ────────────────────────────────────────────────────────────────────

/** Contour lines of a hill, the innermost filled. */
const contours = (w: number, h: number): Art => {
  const parts: Part[] = [];
  const cx = w * 0.56;
  const cy = h * 0.4;
  for (let i = 13; i >= 0; i--) {
    const r = w * (0.07 + i * 0.075);
    let d = "";
    for (let k = 0; k <= 60; k++) {
      const a = (k / 60) * Math.PI * 2;
      const q =
        r *
        (1 +
          0.16 * Math.sin(a * 2 + 0.6) +
          0.09 * Math.sin(a * 3 - i * 0.12) +
          0.05 * Math.cos(a * 5));
      d += `${k ? "L" : "M"}${f(cx + Math.cos(a) * q)} ${f(cy + Math.sin(a) * q * 1.12)}`;
    }
    parts.push(
      i
        ? { d: `${d}Z`, stroke: "text", sw: i % 4 ? w * 0.004 : w * 0.009 }
        : { d: `${d}Z`, fill: "accent" },
    );
  }
  return drawn("Hill", w, h, parts);
};
export const coffeeBag: Design = {
  front: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const size = g.fill("1,950", W - m * 2, { weight: 500, ls: -0.06 });
    return [
      full(g, contours(W, H)),
      panel(
        g,
        "bg",
        { x: 0, y: H - size * 1.05 - W * 0.31, w: W, h: size * 1.05 + W * 0.31 },
        [
          g.title("1,950", { size, weight: 500, lh: 0.9, ls: -0.06, nowrap: true }),
          g.text("metres above the sea, where these cherries take two months longer to ripen", {
            size: W * 0.041,
            lh: 1.35,
            style: { marginTop: W * 0.05 },
          }),
          g.s.row(
            "Foot",
            0,
            [
              g.text("Hachure Coffee", {
                size: Math.max(11, W * 0.036),
                weight: 700,
                style: { flexGrow: 1 },
              }),
              g.text("Whole beans, 250 g", { size: Math.max(11, W * 0.036) }),
            ],
            { alignSelf: "stretch", marginTop: Math.round(W * 0.035) },
          ),
        ],
        m,
        { name: "Altitude" },
      ),
    ];
  },
  side: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    const k = Math.min(W / 378, H / 567);
    const dial = (label: string, v: number) =>
      g.s.col(
        label,
        5 * k,
        [
          g.s.row("Row", 0, [
            g.text(label, { size: 14 * k, ink: "onAccent", style: { flexGrow: 1 } }),
            g.text(`${v} of 10`, { size: 14 * k, ink: "onAccent", font: "mono" }),
          ]),
          g.s.row(
            "Scale",
            3,
            Array.from({ length: 10 }, (_, i) =>
              g.s.box(`Step ${i + 1}`, {
                flexGrow: 1,
                height: Math.round(10 * k),
                backgroundColor: token("onAccent"),
                opacity: i < v ? 1 : 0.28,
              }),
            ),
          ),
        ],
        { alignSelf: "stretch", alignItems: "stretch" },
      );
    return [
      panel(
        g,
        "accent",
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("Black tea, apricot, a little burnt toast", {
            size: 34 * k,
            font: "display",
            weight: 500,
            lh: 1.08,
            ls: -0.03,
            ink: "onAccent",
          }),
          g.s.col(
            "Taste",
            16 * k,
            [dial("Fruit", 8), dial("Bitter", 3), dial("Body", 5), dial("Roast", 4)],
            { alignSelf: "stretch", alignItems: "stretch" },
          ),
          g.text("Washed lot 14 from Nyeri. Roasted on Tuesdays, best from the second week.", {
            size: 13 * k,
            lh: 1.5,
            ink: "onAccent",
          }),
        ],
        m,
        { name: "Side" },
      ),
    ];
  },
};

// ── beer ──────────────────────────────────────────────────────────────────────

export const beerCan: Design = {
  wrap: (g) => {
    const { W, H } = g;
    const parts: Part[] = [
      { rect: [0, 0, W, H], fill: "pop" },
      { oval: [W * 0.44, H * 0.52, H * 0.34, H * 0.34], fill: "accent" },
    ];
    const s = W / 9;
    for (let r = 0; r < 6; r++) {
      const y = H * (0.5 + r * 0.095);
      let d = `M${f(-s)} ${f(y)}`;
      for (let i = 0; i < 11; i++) d += `q${f(s / 4)} ${f(-H * 0.055)} ${f(s / 2)} 0t${f(s / 2)} 0`;
      const shift = r % 2 ? s / 2 : 0;
      parts.push(
        ...at(
          [{ d: `${d}L${f(W + s * 2)} ${H}L${f(-s)} ${H}Z`, fill: r % 2 ? "text" : "surface" }],
          shift,
          0,
        ),
      );
    }
    // a bather, far out
    parts.push(
      { oval: [W * 0.405, H * 0.455, H * 0.028, H * 0.032], fill: "text" },
      {
        d: `M${f(W * 0.405)} ${f(H * 0.5)}C${f(W * 0.42)} ${f(H * 0.46)} ${f(W * 0.43)} ${f(H * 0.42)} ${f(W * 0.437)} ${f(H * 0.39)}`,
        stroke: "text",
        sw: H * 0.02,
      },
    );
    const px = W * 0.7;
    const k = H / 348;
    const size = g.fill("Late Ebb", W * 0.3, { weight: 800, ls: -0.035 });
    return [
      full(g, drawn("Bather and waves", W, H, parts)),
      g.put(
        "Late Ebb",
        { x: W * 0.05, y: H * 0.07, w: W * 0.4 },
        { size, font: "display", weight: 800, lh: 1, ls: -0.035, nowrap: true },
      ),
      g.put(
        "Pale beer, 4.2%",
        { x: W * 0.05, y: H * 0.07 + size * 1.08, w: W * 0.4 },
        { size: 15 * k, weight: 600 },
      ),
      panel(
        g,
        "text",
        { x: px, y: 0, w: W - px, h: H },
        [
          g.text("For after the swim, not before.", {
            size: 24 * k,
            font: "display",
            weight: 800,
            lh: 1.1,
            ls: -0.02,
            ink: "bg",
          }),
          g.text("Water, barley, oats, hops, yeast and a pinch of salt from the bay.", {
            size: 12.5 * k,
            lh: 1.45,
            ink: "bg",
          }),
          g.s.col("Foot", 10 * k, [
            code(g, 100 * k, 40 * k),
            g.text("330 ml. Groyne Brewery, Whitby", { size: 11 * k, ink: "bg" }),
          ]),
        ],
        18 * k,
        { name: "Facts" },
      ),
    ];
  },
};

// ── olive oil ─────────────────────────────────────────────────────────────────

/** A hanging twig in a field of 300 × 380: long leaves in pairs, olives on short stalks. */
const twig = ((): Part[] => {
  const leaf = "M0 0C26 -22 66 -30 104 -16C70 6 30 12 0 0Z";
  const spots = [340, 282, 224, 166, 110].map((y): [number, number] => [
    150 + Math.sin(((350 - y) / 300) * 2.4) * 24,
    y,
  ]);
  const [first, ...rest] = spots as [[number, number], ...[number, number][]];
  const stem = `M${first[0]} ${first[1] + 24}L${[first, ...rest].map((p) => p.map(f).join(" ")).join("L")}L176 56`;
  const olives: [number, number, number, number][] = [
    [168, 254, 214, 296],
    [173, 196, 128, 246],
    [176, 138, 222, 186],
  ];
  return [
    { d: stem, stroke: "text", sw: 5 },
    ...spots.flatMap(([x, y], i): Part[] => [
      ...at([{ d: leaf, fill: "text" }], f(x), y, { rotate: -30 + i * 3 }),
      ...at([{ d: leaf, fill: "text" }], f(x), y - 14, { rotate: 30 - i * 3, flip: true }),
    ]),
    ...at([{ d: leaf, fill: "text" }], 176, 58, { rotate: -62 }),
    ...olives.flatMap(([x, y, ox, oy]): Part[] => [
      { d: `M${x} ${y}Q${(x + ox) / 2} ${y} ${ox} ${oy - 20}`, stroke: "text", sw: 3 },
      { oval: [ox, oy, 19, 25], fill: "accent" },
    ]),
  ];
})();
export const oliveOil: Design = {
  label: (g) => {
    const { W, H } = g;
    const m = W * 0.09;
    const k = W / 340;
    const size = g.fill("Row", W * 0.52, { weight: 600, ls: -0.05 });
    return [
      g.art(drawn("Twig", 300, 380, twig), {
        x: W * 0.4,
        y: 0,
        w: W * 0.575,
        h: W * 0.73,
      }),
      g.head(
        "Row\nNine",
        { x: m, y: H - m - size * 1.72 - 58 * k, w: W },
        { size, weight: 600, lh: 0.86, ls: -0.05 },
      ),
      g.put(
        "Olive oil from the last row before the wall",
        { x: m, y: m, w: W * 0.34 },
        { size: 13 * k, lh: 1.4 },
      ),
      g.strip(
        { x: m, y: H - m - 34 * k, w: W - m * 2, h: 34 * k },
        [
          g.text("Pressed 6 November\nbefore midnight", {
            size: 11.5 * k,
            lh: 1.4,
            style: { flexGrow: 1 },
          }),
          g.text("500 ml", { size: 15 * k, weight: 700 }),
        ],
        { align: "flex-end", name: "Facts" },
      ),
    ];
  },
};

// ── candle ────────────────────────────────────────────────────────────────────

export const candle: Design = {
  lid: (g) => {
    const { W, H } = g;
    const s = Math.min(W, H);
    const c = 200;
    const rays = Array.from({ length: 48 }, (_, i): Part => {
      const a = (i / 48) * Math.PI * 2;
      const p = (r: number) => `${f(c + Math.cos(a) * r)} ${f(c + Math.sin(a) * r)}`;
      return { d: `M${p(i % 2 ? 158 : 146)}L${p(184)}`, stroke: "pop", sw: 5 };
    });
    return [
      g.art(
        drawn("Flame in a ring", 400, 400, [
          { oval: [c, c, 200, 200], fill: "accent" },
          ...rays,
          {
            d: "M200 70C238 116 250 142 236 168C228 186 172 186 164 168C150 142 176 122 200 70Z",
            fill: "pop",
          },
          {
            d: "M200 118C216 140 220 152 212 164C206 172 194 172 188 164C180 152 188 140 200 118Z",
            fill: "accent",
          },
        ]),
        { x: (W - s) / 2, y: (H - s) / 2, w: s, h: s },
      ),
      g.stack(
        { x: (W - s * 0.6) / 2, y: H / 2 - s * 0.01, w: s * 0.6, h: s * 0.27 },
        [
          g.text("Power cut", {
            size: s * 0.105,
            font: "display",
            weight: 500,
            lh: 1,
            ink: "onAccent",
            align: "center",
          }),
          g.text("Beeswax and cedar\n40 hours", {
            size: s * 0.046,
            lh: 1.35,
            ink: "onAccent",
            align: "center",
          }),
        ],
        {
          align: "center",
          justify: "center",
          gap: s * 0.018,
          name: "Words",
          style: { backgroundColor: token("accent") },
        },
      ),
    ];
  },
};

// ── honey ─────────────────────────────────────────────────────────────────────

export const honey: Design = {
  label: (g) => {
    const { W, H } = g;
    const wide = W > H * 2.4;
    const front = wide ? W * 0.42 : W;
    const k = H / 265;
    const r = H * 0.115;
    const hex = (x: number, y: number, q: number) =>
      `M${Array.from({ length: 6 }, (_, i) => `${f(x + Math.cos((i / 6) * Math.PI * 2 + Math.PI / 6) * q)} ${f(y + Math.sin((i / 6) * Math.PI * 2 + Math.PI / 6) * q)}`).join("L")}Z`;
    const cells: Part[] = [];
    const cw = r * Math.sqrt(3);
    for (let row = -1; row < 7; row++)
      for (let c = -1; c * cw < W + cw; c++) {
        const x = c * cw + (row % 2 ? cw / 2 : 0);
        const v = (row * 7 + c * 5 + 40) % 9;
        cells.push({
          d: hex(x, row * r * 1.5, r * 0.93),
          fill: v < 3 ? "accent" : v < 5 ? "pop" : "border",
        });
      }
    const x = wide ? (W - front) / 2 : 0;
    const month = (name: string, share: number, what: string) =>
      g.s.row(name, 6 * k, [
        g.text(name, { size: 11 * k, weight: 600, style: { width: Math.round(32 * k) } }),
        g.s.box("Share", {
          width: Math.round(share * W * 0.075),
          height: Math.round(9 * k),
          backgroundColor: token("text"),
        }),
        g.text(what, { size: 11 * k }),
      ]);
    return [
      full(g, drawn("Comb", W, H, cells)),
      panel(
        g,
        "text",
        { x, y: 0, w: front, h: H },
        [
          g.text("Mrs Amsel’s bees", {
            size: 13 * k,
            ink: "bg",
            align: "center",
            style: { alignSelf: "stretch" },
          }),
          g.title("June", {
            size: Math.min(H * 0.44, front * 0.34),
            weight: 500,
            lh: 0.9,
            ls: -0.03,
            ink: g.s.readable("text", "pop", 3),
            align: "center",
            style: { alignSelf: "stretch" },
          }),
          g.text("Lime tree honey, 500 g", {
            size: 14 * k,
            ink: "bg",
            align: "center",
            style: { alignSelf: "stretch" },
          }),
        ],
        H * 0.1,
        { name: "Front" },
      ),
      ...(wide
        ? [
            panel(
              g,
              "surface",
              { x: W * 0.03, y: H * 0.14, w: W * 0.22, h: H * 0.72 },
              [
                g.text("Where they flew", { size: 14 * k, weight: 700 }),
                month("Apr", 0.5, "Cherry"),
                month("May", 0.7, "Rapeseed"),
                month("Jun", 1, "Lime"),
                month("Jul", 0.35, "Clover"),
              ],
              H * 0.07,
              { name: "Flowers" },
            ),
            panel(
              g,
              "surface",
              { x: W * 0.75, y: H * 0.14, w: W * 0.22, h: H * 0.72 },
              [
                g.text("Goes hard in winter. Stand it in warm water, never in a microwave.", {
                  size: 11 * k,
                  lh: 1.4,
                }),
                code(g, 96 * k, 36 * k),
              ],
              H * 0.07,
              { name: "Care" },
            ),
          ]
        : []),
    ];
  },
};

// ── wine ──────────────────────────────────────────────────────────────────────

export const wine: Design = {
  label: (g) => {
    const { W, H } = g;
    const m = W * 0.1;
    const k = W / 340;
    const said = (text: string, struck: boolean) =>
      g.text(text, {
        size: 28 * k,
        font: "display",
        weight: 400,
        lh: 1.24,
        ink: struck ? "muted" : "text",
        style: struck ? { textDecoration: "line-through" } : {},
      });
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H * 0.62 },
        [
          said("A serious wine", true),
          said("with notes of leather", true),
          said("for laying down", true),
          said("Red. Drink it on Tuesday with the window open.", false),
        ],
        { gap: 2 * k, name: "Second thoughts" },
      ),
      g.art(
        drawn("Ring of a glass", 200, 200, [
          {
            d: "M100 8C156 4 196 50 192 104C190 158 146 196 96 192C44 190 6 150 8 98C10 50 46 12 88 9",
            stroke: "accent",
            sw: 11,
            opacity: 0.85,
          },
          { d: "M150 40C176 62 184 96 176 128", stroke: "accent", sw: 5, opacity: 0.6 },
          { oval: [188, 176, 6, 6], fill: "accent", opacity: 0.8 },
        ]),
        { x: W * 0.52, y: H - W * 0.42, w: W * 0.36, h: W * 0.36 },
      ),
      g.put(
        "Second Thoughts 2024\nGamay, 12.5%, 75 cl",
        { x: m, y: H - m - 34 * k, w: W * 0.6 },
        { size: 12.5 * k, lh: 1.4 },
      ),
    ];
  },
};

// ── matches ───────────────────────────────────────────────────────────────────

export const matches: Design = {
  top: (g) => {
    const { W, H } = g;
    const n = 40;
    const w = W;
    const h = H;
    // Forty heads in a row; one has been lit already.
    const step = w / n;
    const parts: Part[] = Array.from({ length: n }, (_, i): Part[] => {
      const x = step * (i + 0.5);
      const top = h * (0.4 + 0.045 * Math.sin(i * 0.9));
      return i === 27
        ? [
            { rect: [x - step * 0.24, top, step * 0.48, h - top], fill: "text" },
            {
              d: `M${f(x)} ${f(h * 0.08)}C${f(x + step * 2)} ${f(h * 0.24)} ${f(x + step * 1.7)} ${f(h * 0.42)} ${f(x)} ${f(h * 0.44)}C${f(x - step * 1.7)} ${f(h * 0.42)} ${f(x - step * 1.4)} ${f(h * 0.28)} ${f(x)} ${f(h * 0.08)}Z`,
              fill: "pop",
            },
          ]
        : [
            { rect: [x - step * 0.24, top, step * 0.48, h - top], fill: "surface" },
            { oval: [x, top, step * 0.36, h * 0.05], fill: "text" },
          ];
    }).flat();
    const k = H / 189;
    return [
      full(g, drawn("Forty matches", w, h, [{ rect: [0, 0, w, h], fill: "accent" }, ...parts])),
      panel(
        g,
        "accent",
        { x: 0, y: 0, w: W * 0.58, h: H * 0.32 },
        [
          g.title("Forty chances", {
            size: 30 * k,
            weight: 800,
            lh: 1,
            ls: -0.03,
            ink: "onAccent",
            nowrap: true,
          }),
          g.text("Safety matches from aspen", { size: 12 * k, weight: 500, ink: "onAccent" }),
        ],
        12 * k,
        { name: "Name", justify: "flex-start", gap: 3 * k },
      ),
    ];
  },
};

// ── sardines ──────────────────────────────────────────────────────────────────

export const sardines: Design = {
  lid: (g) => {
    const { W, H } = g;
    const k = Math.min(W / 378, H / 189);
    const left = W * 0.4;
    const n = 6;
    const lane = H / n;
    const fish = (body: Ink, line: Ink): Part[] => [
      {
        d: "M-150 0C-100 -34 40 -36 110 -8L160 -30C152 -10 152 10 160 30L110 8C40 36 -100 34 -150 0Z",
        fill: body,
      },
      { d: "M-104 -20C-92 -8 -92 8 -104 20M-76 -8L90 -4M-76 8L90 4", stroke: line, sw: 5 },
      { oval: [-124, -5, 6, 6], fill: line },
    ];
    const s = lane / 76;
    return [
      full(
        g,
        drawn("Six in a tin", W, H, [
          { rect: [0, 0, W, H], fill: "pop" },
          ...Array.from({ length: n }, (_, i): Part[] => [
            ...(i % 2 ? [{ rect: [left, i * lane, W - left, lane], fill: "accent" } as Part] : []),
            ...at(
              fish(i === 3 ? "surface" : "text", i % 2 ? "accent" : "pop"),
              left + (W - left) / 2 + (i % 2 ? 10 : -10) * k,
              (i + 0.5) * lane,
              { scale: Math.min(s, (W - left) / 350), flip: i === 3 },
            ),
          ]).flat(),
        ]),
      ),
      panel(
        g,
        "surface",
        { x: 0, y: 0, w: left, h: H },
        [
          g.title("Six\nsisters", {
            size: Math.min(left * 0.25, 36 * k),
            weight: 700,
            lh: 0.95,
            ls: -0.03,
          }),
          g.text("Sardines in olive oil with lemon", { size: 12 * k, lh: 1.35 }),
          g.text("120 g", { size: 14 * k, weight: 700 }),
        ],
        13 * k,
        { name: "Name" },
      ),
    ];
  },
};

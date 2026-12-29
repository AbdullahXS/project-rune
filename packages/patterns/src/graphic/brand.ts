/** Logos and brand sheets. The mark is always the first drawing on the first artboard. */
import type { Art, Ink, Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

type Inks = [Ink, Ink, Ink];

/** Four cells of a grid, each a different cut of the same circle. */
export const petalMark = ([a, b, c]: Inks = ["accent", "pop", "text"]): Art => ({
  name: "Mark",
  width: 200,
  height: 200,
  parts: [
    { d: "M0 96A96 96 0 0 1 96 0L96 96Z", fill: a },
    { oval: [152, 48, 48, 48], fill: b },
    { rect: [0, 104, 96, 96, 22], fill: c },
    { d: "M104 104L200 104A96 96 0 0 1 104 200Z", fill: a },
  ],
});

/** The letter K from a bar and two quarter circles. */
export const kilnMark = ([a, b, c]: Inks = ["text", "accent", "pop"]): Art => ({
  name: "Mark",
  width: 180,
  height: 200,
  parts: [
    { rect: [0, 0, 60, 200], fill: a },
    { d: "M72 94L72 0L180 0A108 94 0 0 1 72 94Z", fill: b },
    { d: "M72 106A108 94 0 0 1 180 200L72 200Z", fill: c },
  ],
});

/** Mark and name side by side, as wide as `w`. */
function lockup(g: Gfx, art: Art, name: string, line: string, ink: Ink, w: number) {
  const { W, H, s } = g;
  const size = w * 0.3;
  const letters = g.fitLine(name, w * 0.64, size * 0.72, 0.6);
  return [
    g.art(art, {
      x: (W - w) / 2,
      y: (H - size) / 2,
      w: (size * art.width) / art.height,
      h: size,
    }),
    g.stack(
      { x: (W - w) / 2 + size * 1.16, y: (H - size) / 2, w: w - size * 1.16, h: size },
      [
        g.title(name, { size: letters, weight: 700, ink, nowrap: true, lh: 1, ls: -0.03 }),
        g.text(line, {
          size: letters * 0.23,
          weight: 600,
          ink: ink === "text" ? "muted" : s.readable("accent", ink),
          upper: true,
          ls: 0.16,
          nowrap: true,
        }),
      ],
      { justify: "center", gap: letters * 0.14, name: "Name" },
    ),
  ];
}

const centred = (g: Gfx, art: Art, size: number) =>
  g.art(art, {
    x: (g.W - (size * art.width) / art.height) / 2,
    y: (g.H - size) / 2,
    w: (size * art.width) / art.height,
    h: size,
  });

export const logoGeometric: Design = {
  logo: (g) => lockup(g, petalMark(), "Sorrelby", "Garden studio", "text", g.W * 0.72),
  "on-colour": (g) => {
    const on = g.s.readable("accent", "onAccent");
    return [
      g.block("accent", { x: 0, y: 0, w: g.W, h: g.H }),
      g.s.box(
        "On colour",
        { ...g.place({ x: 0, y: 0, w: g.W, h: g.H }), backgroundColor: token("accent") },
        lockup(g, petalMark([on, on, on]), "Sorrelby", "Garden studio", on, g.W * 0.72),
      ),
    ];
  },
  icon: (g) => {
    const tile = g.short * 0.56;
    return [
      g.block(
        "surface",
        { x: (g.W - tile) / 2, y: (g.H - tile) / 2, w: tile, h: tile },
        tile * 0.22,
      ),
      centred(g, petalMark(), tile * 0.56),
    ];
  },
};

export const logoMonogram: Design = {
  logo: (g) => {
    const { W, H, u } = g;
    const mark = u * 40;
    const top = (H - mark - u * 24) / 2;
    return [
      g.art(kilnMark(), { x: (W - mark * 0.9) / 2, y: top, w: mark * 0.9, h: mark }),
      g.stack(
        { x: u * 6, y: top + mark + u * 6, w: W - u * 12 },
        [
          g.title("Kiln & Kind", {
            size: g.fitLine("Kiln & Kind", W - u * 16, u * 11, 0.6),
            weight: 600,
            align: "center",
          }),
          g.text("Tableware, fired slowly", { size: u * 3, ink: "muted", align: "center" }),
        ],
        { align: "center", gap: u * 1.4, name: "Name" },
      ),
    ];
  },
  horizontal: (g) => lockup(g, kilnMark(), "Kiln & Kind", "Since 2014", "text", g.W * 0.78),
  "one-colour": (g) => [centred(g, kilnMark(["text", "text", "text"]), g.short * 0.46)],
};

export const brandSheet: Design = {
  sheet: (g) => {
    const { W, H, u, s } = g;
    const gap = u * 2;
    const m = u * 5;
    const wide = W >= H;
    const cw = wide ? (W - m * 2 - gap * 2) / 3 : (W - m * 2 - gap) / 2;
    const ch = wide ? (H - m * 2 - gap) / 2 : (H - m * 2 - gap * 2) / 3;
    const cell = (c: number, r: number, cols = 1) => ({
      x: m + c * (cw + gap),
      y: m + r * (ch + gap),
      w: cw * cols + gap * (cols - 1),
      h: ch,
    });
    const on = s.readable("accent", "onAccent");
    const mark = Math.min(cw, ch) * 0.42;
    const logo = cell(0, 0);
    const reversed = wide ? cell(2, 0) : cell(0, 1);
    const type = cell(1, 0);
    const colours = wide ? cell(0, 1, 2) : cell(0, 2, 2);
    const repeat = wide ? cell(2, 1) : cell(1, 1);
    const inks: [Ink, string][] = [
      ["accent", "Main"],
      ["pop", "Highlight"],
      ["text", "Ink"],
      ["surface", "Paper"],
    ];
    const step = Math.min(repeat.w, repeat.h) / 3;
    return [
      g.block("surface", logo, u * 2),
      g.art(petalMark(), {
        x: logo.x + (logo.w - mark) / 2,
        y: logo.y + (logo.h - mark) / 2,
        w: mark,
        h: mark,
      }),
      g.stack(
        type,
        [
          g.title("Aa", { size: Math.min(cw * 0.42, ch * 0.42), weight: 700 }),
          g.text(`${s.theme.fonts.display.family} for headings`, { size: u * 2.4, weight: 700 }),
          g.text(`${s.theme.fonts.body.family} for everything else`, {
            size: u * 2.2,
            ink: "muted",
          }),
        ],
        {
          justify: "flex-end",
          gap: u * 1.2,
          name: "Type",
          style: {
            ...padding(Math.round(u * 3)),
            backgroundColor: token("surface"),
            borderRadius: Math.round(u * 2),
          },
        },
      ),
      g.block("accent", reversed, u * 2),
      g.art(petalMark([on, on, on]), {
        x: reversed.x + (reversed.w - mark) / 2,
        y: reversed.y + (reversed.h - mark) / 2,
        w: mark,
        h: mark,
      }),
      g.strip(
        colours,
        inks.map(([ink, label]) =>
          s.col(
            label,
            u * 0.4,
            [
              g.text(label, { size: u * 2.2, weight: 700, ink: s.readable(ink) }),
              g.text(s.hex(ink), { size: u * 1.9, ink: s.readable(ink), font: "mono" }),
            ],
            {
              flexGrow: ink === "accent" ? 2 : 1,
              height: Math.round(colours.h),
              justifyContent: "flex-end",
              paddingLeft: Math.round(u * 2.4),
              paddingBottom: Math.round(u * 2.4),
              backgroundColor: token(ink),
            },
          ),
        ),
        {
          gap: 0,
          align: "stretch",
          name: "Colours",
          style: { borderRadius: Math.round(u * 2), overflow: "hidden" },
        },
      ),
      s.box(
        "Pattern",
        {
          ...g.place(repeat),
          overflow: "hidden",
          backgroundColor: token("text"),
          borderRadius: Math.round(u * 2),
        },
        Array.from({ length: Math.ceil(repeat.w / step) * Math.ceil(repeat.h / step) }, (_, i) => {
          const cols = Math.ceil(repeat.w / step);
          const size = step * 0.62;
          return g.art(petalMark(i % 2 ? ["accent", "pop", "bg"] : ["pop", "bg", "accent"]), {
            x: (i % cols) * step + (step - size) / 2,
            y: Math.floor(i / cols) * step + (step - size) / 2,
            w: size,
            h: size,
          });
        }),
      ),
    ];
  },
};

/** Bars as on a real product, without being anyone's number. */
export const barcode = (w = 190, h = 80): Art => {
  const parts: Part[] = [];
  const widths = [
    2, 1, 3, 1, 1, 2, 2, 1, 1, 3, 1, 2, 3, 1, 1, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1,
  ];
  const unit = w / widths.reduce((sum, v, i) => sum + v + (i % 3) + 1, 0);
  let x = 0;
  widths.forEach((v, i) => {
    parts.push({ rect: [x, 0, v * unit, i % 9 === 0 ? h : h * 0.9], fill: "text" });
    x += (v + (i % 3) + 1) * unit;
  });
  return { name: "Barcode", width: w, height: h, parts };
};

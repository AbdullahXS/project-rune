/** Photo layouts with real pictures in them, to be changed for one's own. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art, Part } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { token } from "../scene.ts";
import { BLACK, type Design, WHITE } from "./kit.ts";

const paperShadow: StyleProps = {
  boxShadow: [
    { x: 0, y: 2, blur: 4, spread: 0, color: "#0000002e" },
    { x: 0, y: 18, blur: 40, spread: -8, color: "#00000047" },
  ],
};

export const magazine: Design = {
  cover: (g) => {
    const { W, H, u, s } = g;
    const m = u * 5;
    const size = g.fill("Marram", W - m * 2, { weight: 400, ls: -0.05 });
    const line = (title: string, note: string) =>
      s.col("Coverline", u * 0.5, [
        g.text(title, {
          size: u * 4.6,
          font: "display",
          weight: 400,
          lh: 1.05,
          style: { color: WHITE },
        }),
        g.text(note, { size: u * 2, lh: 1.35, style: { color: WHITE } }),
      ]);
    return [
      g.cover(
        "bay",
        { x: 0, y: 0, w: W, h: H },
        [
          s.col("Masthead", 0, [
            g.title("Marram", {
              size,
              weight: 400,
              lh: 0.92,
              ls: -0.05,
              nowrap: true,
              style: { color: WHITE },
            }),
            s.row(
              "Issue",
              0,
              [
                g.text("Edges of the land, twice a year", {
                  size: u * 2.1,
                  weight: 500,
                  style: { color: WHITE, flexGrow: 1 },
                }),
                g.text("No. 14, €18", {
                  size: u * 2.1,
                  weight: 500,
                  style: { color: WHITE },
                }),
              ],
              { width: Math.round(W - m * 2) },
            ),
          ]),
          s.col(
            "Coverlines",
            u * 4,
            [
              line("The beach that moves", "Eleven metres a winter, and nobody minds"),
              line("Salt people", "Three families, one pan"),
              line("How to draw a wave", "Slowly, says Oona Kerr"),
            ],
            { width: Math.round(W * 0.46) },
          ),
        ],
        {
          pad: m,
          justify: "space-between",
          keep: "left",
          shade: [
            ["#06303Bb3", 0],
            ["#06303B00", 34],
            ["#06303B00", 52],
            ["#06303Bcc", 100],
          ],
        },
      ),
    ];
  },
};

export const instant: Design = {
  table: (g) => {
    const { W, H, u } = g;
    const card = (key: PictureKey, words: string, x: number, y: number, turn: number, k = 1) => {
      const w = u * 38 * k;
      const edge = w * 0.06;
      return g.stack(
        { x, y, w, h: w * 1.2 },
        [
          g.photo(
            key,
            { x: 0, y: 0, w: w - edge * 2, h: w - edge * 2 },
            {
              style: {
                position: "relative",
                left: 0,
                top: 0,
                filter: { contrast: 0.94, saturate: 0.88, brightness: 1.05 },
              },
            },
          ),
          g.text(words, {
            size: w * 0.06,
            font: "display",
            weight: 400,
            style: { color: "#33302B" },
          }),
        ],
        {
          name: words,
          gap: w * 0.045,
          style: {
            paddingTop: Math.round(edge),
            paddingLeft: Math.round(edge),
            backgroundColor: "#FBFAF5",
            borderRadius: Math.round(w * 0.012),
            transform: { rotate: turn },
            ...paperShadow,
          },
        },
      );
    };
    const wide = W > H * 1.2;
    const at = (fx: number, fy: number) => [W * fx - u * 19, H * fy - u * 23] as const;
    const spots = wide
      ? ([at(0.19, 0.34), at(0.4, 0.66), at(0.61, 0.31), at(0.83, 0.62)] as const)
      : ([at(0.3, 0.27), at(0.72, 0.34), at(0.28, 0.72), at(0.7, 0.76)] as const);
    return [
      card("melon", "second lunch", spots[0][0], spots[0][1], -7),
      card("parasols", "row four, always", spots[1][0], spots[1][1], 4),
      card("bicycle", "it had no brakes", spots[2][0], spots[2][1], -3, 1.06),
      card("jetty", "last swim, 21:10", spots[3][0], spots[3][1], 8),
    ];
  },
};

export const negatives: Design = {
  sheet: (g) => {
    const { W, H, u } = g;
    const m = u * 5;
    const cols = W > H * 1.2 ? 4 : 3;
    const rows: PictureKey[][] = [
      ["coast", "road", "ridges", "peaks"],
      ["jetty", "kayak", "surf", "bay"],
      ["shutters", "bicycle", "pinkwall", "parasols"],
    ];
    const gap = u * 3;
    const h = (H - m * 2 - gap * 2) / 3;
    const w = W - m * 2;
    const hole = h * 0.07;
    const step = hole * 1.9;
    const strip = (keys: PictureKey[], r: number): NodeSpec[] => {
      const y = m + r * (h + gap);
      const fw = (w - u * 1.2 * (cols + 1)) / cols;
      const base: Art = {
        name: "Film",
        width: w,
        height: h,
        parts: [
          { rect: [0, 0, w, h], fill: "surface" },
          ...Array.from({ length: Math.floor(w / step) }, (_, i): Part[] =>
            [h * 0.045, h * 0.955 - hole].map((hy) => ({
              rect: [i * step + step * 0.25, hy, hole * 1.15, hole, hole * 0.2],
              fill: "text",
            })),
          ).flat(),
        ],
      };
      return [
        g.art(base, { x: m, y, w, h }),
        ...keys.slice(0, cols).map((key, i) =>
          g.photo(key, {
            x: m + u * 1.2 + i * (fw + u * 1.2),
            y: y + h * 0.15,
            w: fw,
            h: h * 0.67,
          }),
        ),
        ...keys.slice(0, cols).map((_, i) =>
          g.put(
            `${r * cols + i + 1}`,
            { x: m + u * 1.2 + i * (fw + u * 1.2), y: y + h * 0.828, w: u * 8 },
            {
              size: h * 0.034,
              font: "mono",
              lh: 1.2,
              ink: g.s.readable("surface", "accent"),
              // The film, and low enough to stay above the holes.
              style: { backgroundColor: token("surface") },
            },
          ),
        ),
      ];
    };
    const fw = (w - u * 1.2 * (cols + 1)) / cols;
    // Red pencil round the one that will be printed.
    const ringed: Art = {
      name: "Pencil",
      width: 300,
      height: 210,
      parts: [
        {
          d: "M24 30C90 8 220 6 278 22C296 60 292 150 276 190C200 206 84 204 22 188C8 140 10 70 30 22C60 12 96 10 130 12",
          stroke: "pop",
          sw: 7,
        },
      ],
    };
    const mark = (r: number, i: number) =>
      g.art(ringed, {
        x: m + u * 1.2 + i * (fw + u * 1.2) - fw * 0.05,
        y: m + r * (h + gap) + h * 0.1,
        w: fw * 1.1,
        h: h * 0.8,
      });
    return [...rows.flatMap((keys, r) => strip(keys, r)), mark(1, 1), mark(2, 0)];
  },
};

export const triptych: Design = {
  wall: (g) => {
    const { W, H, u, s } = g;
    const gap = W * 0.022;
    const m = W * 0.1;
    const pw = (W - m * 2 - gap * 2) / 3;
    const ph = Math.min(H * 0.66, pw * 1.7);
    const y = (H - ph) * 0.42;
    const full = pw * 3 + gap * 2;
    return [
      ...[0, 1, 2].map((i) =>
        s.box(
          `Panel ${i + 1}`,
          {
            ...g.place({ x: m + i * (pw + gap), y, w: pw, h: ph }),
            overflow: "hidden",
            ...paperShadow,
          },
          [
            g.photo(
              "peaks",
              { x: -i * (pw + gap), y: 0, w: full, h: ph },
              { alt: "Snowy mountains, one part of three", over: true },
            ),
          ],
        ),
      ),
      g.put(
        "One morning, three windows",
        { x: m, y: y + ph + u * 7, w: W * 0.5 },
        {
          size: u * 3.2,
          font: "display",
          weight: 400,
        },
      ),
      g.put(
        "Pigment print, 3 × 60 by 90 cm, edition of 7",
        { x: W * 0.5, y: y + ph + u * 7.6, w: W * 0.5 - m },
        {
          size: u * 2.2,
          ink: "muted",
          align: "right",
        },
      ),
    ];
  },
};

export const book: Design = {
  opening: (g) => {
    const { W, H, u } = g;
    const m = u * 8;
    return [
      g.photo("coast", { x: W * 0.36, y: 0, w: W * 0.64, h: H }, { x: 70 }),
      g.head(
        "The\nquiet\nside",
        { x: m, y: m * 0.8, w: W * 0.6 },
        {
          size: Math.min(u * 27, W * 0.15),
          weight: 300,
          lh: 0.88,
          ls: -0.04,
        },
      ),
      g.put(
        "Photographs from a coast without a road",
        { x: m, y: H - m - u * 9, w: W * 0.24 },
        {
          size: u * 3,
          lh: 1.35,
        },
      ),
    ];
  },
  spread: (g) => {
    const { W, H, u } = g;
    const m = u * 8;
    const half = W / 2;
    return [
      g.photo("eucalyptus", { x: m, y: m, w: half - m * 2, h: H - m * 2 }),
      g.photo("daisy", { x: half + m, y: H * 0.42, w: half * 0.52, h: H * 0.58 - m }, { x: 40 }),
      g.put(
        "On the third day the fog stayed. We stopped waiting for a view and began to look at what stood in front of the door.",
        { x: half + m, y: m - u, w: half - m * 2 },
        { size: u * 4.4, font: "display", weight: 300, lh: 1.28 },
      ),
      g.put(
        "Above the well, 9 October\nBehind the house, the same hour",
        { x: half + m + half * 0.52 + u * 2.4, y: H - m - u * 12, w: half * 0.48 - m - u * 4.4 },
        {
          size: u * 2,
          ink: "muted",
          lh: 1.5,
        },
      ),
      g.put("24", { x: m, y: H - m * 0.62, w: u * 10 }, { size: u * 2, ink: "muted" }),
      g.put(
        "25",
        { x: W - m - u * 10, y: H - m * 0.62, w: u * 10 },
        {
          size: u * 2,
          ink: "muted",
          align: "right",
        },
      ),
    ];
  },
  end: (g) => {
    const { W, H, u, s } = g;
    const w = u * 46;
    const h = u * 31;
    return [
      g.photo("ridges", { x: (W - w) / 2, y: H * 0.26, w, h }),
      g.stack(
        { x: (W - w) / 2, y: H * 0.26 + h + u * 4, w },
        [
          g.text("Thank you, Marit, for the boat.", {
            size: u * 4,
            font: "display",
            weight: 300,
          }),
          s.text("Printed in 300 copies on uncoated paper, sewn, not glued.", {
            size: u * 2.2,
            ink: "muted",
            lh: 1.5,
          }),
        ],
        { gap: u * 1.6 },
      ),
    ];
  },
};

export const postcard: Design = {
  front: (g) => {
    const { W, H, u, s } = g;
    const m = u * 4;
    const gap = u * 1.6;
    const w = (W - m * 2 - gap) / 2;
    const h = (H - m * 2 - gap) / 2;
    const d = u * 46;
    const keys: PictureKey[] = ["pinkwall", "parasols", "melon", "shutters"];
    return [
      ...keys.map((key, i) =>
        g.photo(
          key,
          {
            x: m + (i % 2) * (w + gap),
            y: m + Math.floor(i / 2) * (h + gap),
            w,
            h,
          },
          { radius: u * 1.5 },
        ),
      ),
      g.stack(
        { x: (W - d) / 2, y: (H - d) / 2, w: d, h: d },
        [
          g.text("greetings from", { size: u * 3, weight: 500, ink: "onAccent", align: "center" }),
          g.title("Porto\nPicco", {
            size: u * 12,
            weight: 800,
            lh: 0.86,
            ls: -0.04,
            ink: "onAccent",
            align: "center",
          }),
          g.text("where the bus turns round", {
            size: u * 2.6,
            weight: 500,
            ink: "onAccent",
            align: "center",
          }),
        ],
        {
          align: "center",
          justify: "center",
          gap: u * 1.8,
          name: "Label",
          style: { backgroundColor: token("accent"), borderRadius: 9999 },
        },
      ),
      s.box("Edge", { ...g.place({ x: 0, y: 0, w: 1, h: 1 }) }),
    ];
  },
  back: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    const rule = (y: number) =>
      g.block("text", { x: W * 0.56, y, w: W * 0.44 - m, h: Math.max(1, u * 0.2) });
    const stamp = { x: W - m - u * 20, y: m, w: u * 20, h: u * 25 };
    return [
      g.block("text", { x: W * 0.52, y: m, w: Math.max(1, u * 0.2), h: H - m * 2 }),
      g.put(
        "We came for two nights and that was nine days ago. The melon man knows our names now. Water the fern, please, and tell nobody where we are.",
        { x: m, y: m, w: W * 0.4 },
        { size: u * 4.4, font: "display", weight: 700, lh: 1.32 },
      ),
      g.photo("pineapple", stamp, {
        style: {
          borderWidth: Math.round(u * 1.4),
          borderStyle: "solid",
          borderColor: token("surface"),
        },
      }),
      g.put(
        "90 c",
        { x: stamp.x, y: stamp.y + stamp.h + u * 0.8, w: stamp.w },
        {
          size: u * 2.4,
          align: "right",
          weight: 600,
        },
      ),
      rule(H * 0.6),
      rule(H * 0.7),
      rule(H * 0.8),
      g.put(
        "Printed on the harbour, 2 Molo Vecchio",
        { x: m, y: H - m - u * 2, w: W * 0.4 },
        {
          size: u * 2,
          ink: "muted",
        },
      ),
    ];
  },
};

export const mood: Design = {
  board: (g) => {
    const { W, H, u, s } = g;
    const m = u * 5;
    const x = (f: number) => m + (W - m * 2) * f;
    const y = (f: number) => m + (H - m * 2) * f;
    const w = (f: number) => (W - m * 2) * f - u * 1.6;
    const h = (f: number) => (H - m * 2) * f - u * 1.6;
    const swatch = (color: string, name: string, fx: number, dark: boolean) =>
      g.stack(
        { x: x(fx), y: y(0.8), w: w(0.13), h: h(0.2) + u * 1.6 },
        [g.text(name, { size: u * 1.9, weight: 500, style: { color: dark ? WHITE : BLACK } })],
        {
          name,
          justify: "flex-end",
          style: {
            backgroundColor: color,
            paddingLeft: Math.round(u * 1.6),
            paddingBottom: Math.round(u * 1.6),
          },
        },
      );
    return [
      g.photo("pots", { x: x(0), y: y(0), w: w(0.26), h: h(0.52) }),
      g.photo("dunes", { x: x(0), y: y(0.52), w: w(0.26), h: h(0.48) + u * 1.6 }),
      g.photo("palms", { x: x(0.26), y: y(0), w: w(0.39), h: h(0.44) }),
      g.photo("jug", { x: x(0.65), y: y(0.22), w: w(0.35) + u * 1.6, h: h(0.58) }),
      g.photo("rose", { x: x(0.26), y: y(0.44), w: w(0.2), h: h(0.36) }),
      g.stack(
        { x: x(0.46), y: y(0.44), w: w(0.19), h: h(0.36) },
        [
          g.title("Fired\nearth", {
            size: Math.min(u * 9, g.fill("Fired", w(0.19) * 0.8, { weight: 400 })),
            weight: 400,
            lh: 0.95,
            ink: "onAccent",
          }),
          g.text("A hotel with eleven rooms and no lobby", {
            size: u * 2,
            ink: "onAccent",
            lh: 1.4,
          }),
        ],
        {
          justify: "space-between",
          name: "Title",
          style: {
            backgroundColor: token("accent"),
            paddingTop: Math.round(u * 2),
            paddingBottom: Math.round(u * 2.4),
            paddingLeft: Math.round(u * 2.4),
            paddingRight: Math.round(u * 2),
          },
        },
      ),
      g.stack(
        { x: x(0.65) + u, y: y(0), w: w(0.34), h: h(0.22) },
        [
          g.text(
            "Matt clay, unbleached linen, one bright flower. Nothing that shines, apart from water.",
            {
              size: u * 2.5,
              lh: 1.45,
            },
          ),
        ],
        { justify: "center", name: "Note" },
      ),
      swatch("#9C4A2F", "Pot", 0.26, true),
      swatch("#C98B62", "Dune", 0.39, false),
      swatch("#E9DCC6", "Linen", 0.52, false),
      swatch("#7E9490", "Glaze", 0.65, false),
      swatch("#33463A", "Palm", 0.78, true),
      s.box("Swatch", {
        ...g.place({ x: x(0.91), y: y(0.8), w: w(0.09) + u * 1.6, h: h(0.2) + u * 1.6 }),
        backgroundColor: "#E88A4C",
      }),
    ];
  },
};

export const colourStudy: Design = {
  study: (g) => {
    const { W, H, u } = g;
    const wide = W > H * 1.2;
    const bars: [string, string, number][] = [
      ["#F3C6CB", "Wall at noon", 0.42],
      ["#E9A3B4", "Wall in shade", 0.2],
      ["#2F6B57", "Shutter", 0.18],
      ["#1D4A3E", "Slats", 0.11],
      ["#B5563A", "Tile", 0.09],
    ];
    const size = wide ? H : W;
    let at = 0;
    const side = wide ? W - H * 0.98 : H - W * 0.98;
    return [
      g.photo(
        "pinkwall",
        wide ? { x: 0, y: 0, w: H * 0.98, h: H } : { x: 0, y: 0, w: W, h: W * 0.98 },
        { x: 38 },
      ),
      ...bars.map(([color, name, share], i) => {
        const h = side >= 0 ? (wide ? H : H - W * 0.98) * share : 0;
        const y = (wide ? 0 : W * 0.98) + at;
        at += h;
        const dark = i === 2 || i === 3 || i === 4;
        const ink = { color: dark ? WHITE : BLACK };
        return g.strip(
          { x: wide ? H * 0.98 : 0, y, w: wide ? side : W, h: h + 1 },
          [
            g.text(name, {
              size: u * (h > u * 9 ? 3 : 2.4),
              weight: 500,
              style: { ...ink, flexGrow: 1 },
            }),
            g.text(`${Math.round(share * 100)}%`, {
              size: u * (h > u * 9 ? 3 : 2.4),
              font: "mono",
              style: ink,
            }),
          ],
          {
            name,
            align: h > u * 14 ? "flex-start" : "center",
            style: {
              backgroundColor: color,
              paddingLeft: Math.round(size * 0.04),
              paddingRight: Math.round(size * 0.04),
              ...(h > u * 14 && { paddingTop: Math.round(size * 0.035) }),
            },
          },
        );
      }),
    ];
  },
};

export const oneDay: Design = {
  day: (g) => {
    const { W, H, u, s } = g;
    const hours: [PictureKey, string, string, number][] = [
      ["ridges", "05:52", "Before the birds", 60],
      ["kayak", "07:20", "First on the water", 50],
      ["surf", "12:00", "No shadow at all", 50],
      ["jetty", "18:41", "Somebody forgot a towel", 50],
      ["fire", "22:15", "Potatoes", 50],
      ["stars", "01:30", "Nobody goes in", 30],
    ];
    const wide = W > H;
    const each = (wide ? W : H) / hours.length;
    return hours.map(([key, time, words, x], i) =>
      s.box(
        time,
        {
          ...g.place(
            wide
              ? { x: i * each, y: 0, w: each + 1, h: H }
              : { x: 0, y: i * each, w: W, h: each + 1 },
          ),
          overflow: "hidden",
          backgroundColor: BLACK,
        },
        [
          g.photo(key, { x: 0, y: 0, w: wide ? each + 1 : W, h: wide ? H : each + 1 }, { x }),
          g.stack(
            { x: 0, y: 0, w: wide ? each : W, h: wide ? H : each },
            [
              g.text(time, {
                size: u * 4.2,
                font: "display",
                weight: 500,
                lh: 1.1,
                style: { color: WHITE },
              }),
              g.text(words, { size: u * 2, lh: 1.3, style: { color: WHITE } }),
            ],
            {
              justify: "flex-end",
              gap: u * 0.6,
              style: {
                paddingLeft: Math.round(u * 2.4),
                paddingRight: Math.round(u * 2),
                paddingBottom: Math.round(u * 3),
                backgroundGradient: {
                  type: "linear",
                  angle: 180,
                  stops: [
                    { color: "#00000000", at: 45 },
                    { color: "#000000c4", at: 100 },
                  ],
                },
                backgroundColor: "#00000001",
              },
            },
          ),
        ],
      ),
    );
  },
};

export const specimens: Design = {
  wall: (g) => {
    const { W, H, u } = g;
    const kinds: [PictureKey, string, number, number][] = [
      ["agave", "Agave", 50, 50],
      ["rose", "Garden rose", 40, 48],
      ["succulents", "Echeveria", 50, 40],
      ["kale", "Kale", 50, 50],
      ["daisy", "Marguerite", 42, 45],
      ["lily", "Lily", 50, 58],
      ["pineapple", "Pineapple", 50, 75],
      ["tropics", "Philodendron", 50, 60],
    ];
    const wide = W > H * 1.2;
    const cols = wide ? 4 : 2;
    const rows = 8 / cols;
    const m = u * 7;
    const foot = u * 13;
    const cw = (W - m * 2) / cols;
    const ch = (H - m * 2 - foot) / rows;
    const d = Math.min(cw * 0.86, ch * 0.8);
    return [
      ...kinds.flatMap(([key, name, x, y], i) => {
        const cx = m + (i % cols) * cw + (cw - d) / 2;
        const cy = m + Math.floor(i / cols) * ch;
        return [
          g.photo(key, { x: cx, y: cy, w: d, h: d }, { x, y, radius: 9999 }),
          g.put(name, { x: cx, y: cy + d + u * 1.6, w: d }, { size: u * 2.3, align: "center" }),
        ];
      }),
      g.put(
        "Eight things that grow in a circle",
        { x: m, y: H - m - u * 5, w: W - m * 2 },
        {
          size: u * 5,
          font: "display",
          weight: 400,
          lh: 1.05,
          align: "center",
        },
      ),
    ];
  },
};

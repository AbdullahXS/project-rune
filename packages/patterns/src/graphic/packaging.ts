/** Labels and box fronts, and a two-page report. */
import type { NodeSpec } from "@rune/document";
import { barChart, bottle, type Ink, lineChart, produce, seal } from "../art.ts";
import { padding, token } from "../scene.ts";
import { barcode } from "./brand.ts";
import type { Design, Gfx } from "./kit.ts";

const caps = (g: Gfx, text: string, size: number, ink: Ink = "muted"): NodeSpec =>
  g.text(text, { size, weight: 700, ink, upper: true, ls: 0.14 });

/** A band round a jar: story, front, facts. Flat labels show the front only. */
export const jarLabel: Design = {
  label: (g) => {
    const { W, H, s } = g;
    const wrap = W > H * 2;
    const front = wrap ? W * 0.4 : W;
    const side = (W - front) / 2;
    const u = Math.min(front, H) / 100;
    const on = s.readable("accent", "onAccent");
    const m = u * 6;
    return [
      g.block("accent", { x: side, y: 0, w: front, h: H }),
      g.stack(
        { x: side, y: 0, w: front, h: H },
        [
          caps(g, "Small batch no. 7", u * 5, on),
          g.title("Blackcurrant", {
            size: g.fitLine("Blackcurrant", front - m * 2, u * 26, 0.8),
            ink: on,
            nowrap: true,
          }),
          g.text("Jam with a little bay leaf", { size: u * 6.4, ink: on, align: "center" }),
          g.text("340 g", { size: u * 6, weight: 700, ink: on }),
        ],
        {
          align: "center",
          justify: "center",
          gap: u * 4,
          name: "Front",
          style: { backgroundColor: token("accent") },
        },
      ),
      ...(wrap
        ? [
            g.stack(
              { x: m, y: m, w: side - m * 2, h: H - m * 2 },
              [
                caps(g, "Our kitchen", u * 4.4),
                g.text("Picked in July, cooked the same day in copper pans, nothing added.", {
                  size: u * 6,
                  lh: 1.35,
                }),
                g.text("Keep cold once open.", { size: u * 5, ink: "muted" }),
              ],
              { justify: "space-between", name: "Story" },
            ),
            g.stack(
              { x: side + front + m, y: m, w: side - m * 2, h: H - m * 2 },
              [
                g.text("Blackcurrants 62%, sugar, lemon juice, bay leaf.", {
                  size: u * 5,
                  lh: 1.35,
                }),
                s.col("Code", u * 2, [
                  s.box(
                    "Quiet zone",
                    { ...padding(Math.round(u * 3)), backgroundColor: token("bg") },
                    [s.vec(barcode(), Math.round(side * 0.56), Math.round(H * 0.24))],
                  ),
                  g.text("Best before: see lid", { size: u * 4.6, ink: "muted" }),
                ]),
              ],
              { justify: "space-between", name: "Facts" },
            ),
          ]
        : []),
    ];
  },
};

export const boxPack: Design = {
  front: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const on = s.readable("pop");
    return [
      g.block("pop", { x: 0, y: H * 0.36, w: W, h: H * 0.64 }),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          caps(g, "Night cream", u * 4.4),
          g.title("Still", { size: g.fitLine("Still", W - m * 2, u * 34, 0.6), lh: 0.95 }),
        ],
        { gap: u * 1.6, name: "Name" },
      ),
      g.art(bottle(), {
        x: (W - H * 0.27) / 2,
        y: H * 0.37,
        w: H * 0.27,
        h: H * 0.4725,
      }),
      g.strip(
        { x: 0, y: H - u * 20, w: W, h: u * 20 },
        [
          g.text("Oat, squalane", { size: u * 4.6, weight: 700, ink: on, style: { flexGrow: 1 } }),
          g.text("50 ml", { size: u * 4.6, weight: 700, ink: on }),
        ],
        {
          name: "Facts",
          style: { backgroundColor: token("pop"), paddingLeft: m, paddingRight: m },
        },
      ),
    ];
  },
  back: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const part = (title: string, body: string) =>
      s.col("Text", Math.round(u * 1.4), [
        caps(g, title, u * 3.6),
        g.text(body, { size: u * 4.4, lh: 1.4 }),
      ]);
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          g.title("Still", { size: u * 14 }),
          part("Use", "A hazelnut of cream on clean skin, last thing at night."),
          part("Inside", "Water, oat oil, squalane, glycerin, cetyl alcohol, lecithin, vitamin E."),
          s.row(
            "Code",
            Math.round(u * 4),
            [
              s.box("Quiet zone", { ...padding(Math.round(u * 2)), backgroundColor: token("bg") }, [
                s.vec(barcode(), Math.round(W * 0.36), Math.round(u * 20)),
              ]),
              s.vec(seal(), Math.round(u * 18), Math.round(u * 18)),
            ],
            { justifyContent: "space-between", alignSelf: "stretch" },
          ),
        ],
        { justify: "space-between", align: "stretch", name: "Back" },
      ),
    ];
  },
};

export const marketLabel: Design = {
  label: (g) => {
    const { W, H, u, s } = g;
    const art = Math.min(W * 0.78, H * 0.5);
    const inner = { x: u * 8, w: W - u * 16 };
    return [
      s.box("Edge", {
        ...g.place({ x: u * 4, y: u * 4, w: W - u * 8, h: H - u * 8 }),
        borderStyle: "solid",
        borderWidth: Math.max(1, Math.round(u * 0.8)),
        borderColor: token("text"),
      }),
      g.art(produce(), { x: (W - art) / 2, y: H * 0.5 - art * 0.37, w: art, h: art * 0.766 }),
      g.stack(
        { ...inner, y: H * 0.09 },
        [
          g.title("Pressed", {
            size: g.fitLine("Pressed", W - u * 20, H * 0.15, 0.6),
            weight: 700,
            align: "center",
          }),
        ],
        { align: "center", name: "Name" },
      ),
      g.stack(
        { ...inner, y: H * 0.78, h: H * 0.14 },
        [
          g.text("Pear, apple, a little ginger", { size: u * 5, align: "center" }),
          g.text("750 ml", { size: u * 5, weight: 700, align: "center" }),
        ],
        { align: "center", justify: "center", gap: u, name: "Facts" },
      ),
    ];
  },
};

export const report: Design = {
  cover: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const on = s.readable("accent", "onAccent");
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H * 0.62 },
        [
          caps(g, "Annual report", u * 2.6, on),
          g.title("A year of repairs", {
            size: g.fit("repairs", W - m * 2, u * 17, 0.62),
            ink: on,
          }),
        ],
        {
          justify: "space-between",
          name: "Title",
          style: { ...padding(Math.round(m)), backgroundColor: token("accent") },
        },
      ),
      g.stack(
        { x: m, y: H * 0.62 + m, w: W - m * 2, h: H * 0.38 - m * 2 },
        [
          g.text("What 41 volunteers mended, what it saved, and what we do next.", {
            size: u * 4,
            lh: 1.35,
          }),
          g.text("Fix-it Library, 2026", { size: u * 2.6, ink: "muted" }),
        ],
        { justify: "space-between", name: "Summary" },
      ),
    ];
  },
  summary: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const w = W - m * 2;
    const fact = (value: string, label: string) =>
      s.col(
        "Fact",
        Math.round(u * 0.6),
        [g.title(value, { size: u * 8 }), g.text(label, { size: u * 2.4, ink: "muted" })],
        { flexGrow: 1 },
      );
    return [
      g.stack(
        { x: m, y: m, w, h: H - m * 2 },
        [
          g.title("The year in short", { size: u * 7 }),
          g.text(
            "More people came, and they came back. Lamps and toasters lead the list; clothing doubled after we lent out two sewing machines.",
            { size: u * 2.7, lh: 1.55 },
          ),
          s.row(
            "Facts",
            Math.round(u * 4),
            [
              fact("1,284", "things repaired"),
              fact("71%", "work again"),
              fact("3.9 t", "kept from the tip"),
            ],
            { alignSelf: "stretch" },
          ),
          s.col("Months", Math.round(u * 1.6), [
            g.text("Repairs a month", { size: u * 2.7, weight: 700 }),
            s.vec(
              barChart([72, 81, 90, 96, 104, 99, 88, 92, 121, 138, 149, 154], 11, 640, 200),
              Math.round(w),
              Math.round(w * 0.3125),
            ),
          ]),
          s.col("Visitors", Math.round(u * 1.6), [
            g.text("Visitors who came again", { size: u * 2.7, weight: 700 }),
            s.vec(
              lineChart([12, 14, 19, 18, 26, 31, 38, 44], 640, 160),
              Math.round(w),
              Math.round(w / 4),
            ),
          ]),
          g.text("2", { size: u * 2.2, ink: "muted" }),
        ],
        { justify: "space-between", align: "stretch", name: "Page" },
      ),
    ];
  },
};

/** Emails: one column that reads from top to bottom, with buttons large enough for a thumb. */

import type { NodeSpec } from "@rune/document";
import { type Art, cup, plant, stripes } from "../art.ts";
import { token } from "../scene.ts";
import { mountains } from "../scenery.ts";
import { petalMark } from "./brand.ts";
import type { Design, Gfx } from "./kit.ts";

/** Emails are measured in real pixels; a phone gets a little less of everything. */
const measure = (g: Gfx) => {
  const k = Math.min(1, Math.max(0.8, g.W / 600));
  return { n: (v: number) => Math.round(v * k), side: Math.round(g.W * 0.07) };
};

const column = (g: Gfx, children: NodeSpec[]): NodeSpec =>
  g.stack({ x: 0, y: 0, w: g.W, h: g.H }, children, {
    gap: 0,
    align: "stretch",
    justify: "space-between",
    name: "Email",
  });

const banner = (g: Gfx, name: string, note: string): NodeSpec => {
  const { n, side } = measure(g);
  return g.s.row(
    "Header",
    n(10),
    [
      g.s.vec(petalMark(), n(28), n(28)),
      g.text(name, { size: n(18), weight: 700, style: { flexGrow: 1 } }),
      g.text(note, { size: n(13), ink: "muted", nowrap: true }),
    ],
    { paddingTop: n(22), paddingBottom: n(22), paddingLeft: side, paddingRight: side },
  );
};

const foot = (g: Gfx, lines: string[]): NodeSpec => {
  const { n, side } = measure(g);
  return g.s.col(
    "Footer",
    n(6),
    [
      ...lines.map((l) => g.text(l, { size: n(13), align: "center", ink: "muted" })),
      g.text("Unsubscribe", {
        size: n(13),
        align: "center",
        weight: 600,
        style: { textDecoration: "underline" },
      }),
    ],
    { paddingTop: n(28), paddingBottom: n(28), paddingLeft: side, paddingRight: side },
  );
};

export const newsletter: Design = {
  email: (g) => {
    const { W, s } = g;
    const { n, side } = measure(g);
    const picture = Math.round(W * 0.5);
    const inner = W - side * 2;
    const story = (art: Art, title: string, body: string) =>
      s.row(
        "Story",
        n(20),
        [
          s.box(
            "Picture",
            {
              width: Math.round(inner * 0.3),
              height: Math.round(inner * 0.3),
              flexShrink: 0,
              overflow: "hidden",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: s.theme.radius,
              backgroundColor: token("surface"),
            },
            [
              s.vec(
                art,
                Math.round((inner * 0.22 * art.width) / Math.max(art.width, art.height)),
                Math.round((inner * 0.22 * art.height) / Math.max(art.width, art.height)),
              ),
            ],
          ),
          s.col("Words", n(6), [
            s.heading(title, 2, { size: n(20) }),
            g.text(body, { size: n(15), ink: "muted" }),
          ]),
        ],
        { paddingLeft: side, paddingRight: side },
      );
    return [
      column(g, [
        banner(g, "Muddy Margins", "Issue 24"),
        s.vec(mountains(W * 2, picture * 2), W, picture),
        s.col(
          "Main story",
          n(14),
          [
            s.heading("Three quiet walks before the first snow", 1, { size: n(34), lh: 1.1 }),
            g.text(
              "Short routes with a warm place at the end. We walked all three last week, and marked where the path gets muddy.",
              { size: n(16), ink: "muted", lh: 1.5 },
            ),
            s.button("Read the routes", { height: n(48), size: n(16), padX: n(24) }),
          ],
          {
            alignItems: "flex-start",
            paddingTop: n(28),
            paddingBottom: n(32),
            paddingLeft: side,
            paddingRight: side,
          },
        ),
        story(cup(), "The hut that opens at six", "Fresh bread, strong coffee, no signal."),
        story(plant(), "What still grows in December", "Six plants you can find without digging."),
        foot(g, ["Muddy Margins, 12 Mill Lane, Bakewell"]),
      ]),
    ];
  },
};

export const offer: Design = {
  email: (g) => {
    const { W, H, s } = g;
    const { n, side } = measure(g);
    const on = s.readable("accent", "onAccent");
    const row = (name: string, note: string, price: string) =>
      s.row(
        "Item",
        n(12),
        [
          s.col(
            "Words",
            2,
            [
              g.text(name, { size: n(17), weight: 700 }),
              g.text(note, { size: n(14), ink: "muted" }),
            ],
            { flexGrow: 1 },
          ),
          g.text(price, { size: n(18), weight: 700, nowrap: true }),
        ],
        { paddingTop: n(14), paddingBottom: n(14), alignSelf: "stretch" },
      );
    return [
      column(g, [
        banner(g, "Teasel & Ash", "Winter list"),
        s.col(
          "Offer",
          n(16),
          [
            g.text("Until Sunday", { size: n(15), weight: 700, ink: on, upper: true, ls: 0.12 }),
            s.heading("Everything warm, 25% less", 1, {
              size: g.fit("Everything", W - side * 2, n(56), 0.62),
              ink: on,
              lh: 1,
              align: "center",
            }),
            s.box(
              "Picture",
              {
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: Math.round(W * 0.42),
                height: Math.round(W * 0.42),
                borderRadius: 9999,
                backgroundColor: token("bg"),
              },
              [s.vec(cup(), Math.round(W * 0.27), Math.round(W * 0.26))],
            ),
            s.button("Shop the list", {
              fill: "bg",
              ink: "text",
              height: n(50),
              size: n(17),
              padX: n(30),
              radius: 9999,
            }),
          ],
          {
            alignItems: "center",
            justifyContent: "center",
            minHeight: Math.round(H * 0.46),
            paddingTop: n(36),
            paddingBottom: n(36),
            paddingLeft: side,
            paddingRight: side,
            backgroundColor: token("accent"),
          },
        ),
        s.col(
          "Items",
          0,
          [
            row("Wool throw", "Undyed, 130 × 180 cm", "€72"),
            s.divider(),
            row("Enamel mug", "Keeps its heat, fits a dishwasher", "€14"),
            s.divider(),
            row("Beeswax candles", "Six, hand-dipped", "€21"),
          ],
          { paddingTop: n(18), paddingBottom: n(8), paddingLeft: side, paddingRight: side },
        ),
        s.vec(stripes(W, 14), W, n(14)),
        foot(g, ["Prices include the discount.", "Teasel & Ash, Harbour Street 8"]),
      ]),
    ];
  },
};

import type { Art, Part } from "../art.ts";
import { partsFor } from "../block-kit.ts";

const part = partsFor("ads");

const tag: Art = {
  name: "Price tag",
  width: 260,
  height: 130,
  parts: [
    {
      d: "M60 4L246 4Q256 4 256 14L256 116Q256 126 246 126L60 126Q54 126 50 121L8 71Q3 65 8 59L50 9Q54 4 60 4Z",
      fill: "accent",
    },
    { oval: [46, 65, 10, 10], fill: "bg" },
    { d: "M46 65C30 70 20 52 4 40", stroke: "text", sw: 3 },
  ],
};

const star = (x: number): Part => ({
  d: `M${x + 20} 2L${x + 25.6} 14.2L${x + 39} 15.8L${x + 29} 25L${x + 31.8} 38.2L${x + 20} 31.6L${x + 8.2} 38.2L${x + 11} 25L${x + 1} 15.8L${x + 14.4} 14.2Z`,
  fill: "accent",
});

const stars: Art = {
  name: "Five stars",
  width: 216,
  height: 40,
  parts: [0, 44, 88, 132, 176].map(star),
};

const corner: Art = {
  name: "Corner",
  width: 200,
  height: 200,
  parts: [{ d: "M40 0L112 0L200 88L200 160Z", fill: "accent" }],
};

export const ADS_PARTS = [
  part("Buttons", "ads-action", "Call to action", [240, 60], "button cta click book", (t) =>
    t.root("Call to action", 240, {}, [
      t.button("Book a table", {
        icon: "arrow-right",
        side: "end",
        style: { width: "100%", minHeight: t.n(60), fontSize: t.n(22), borderRadius: 9999 },
      }),
    ]),
  ),
  part("Prices", "ads-price-tag", "Price tag", [260, 130], "label cost shop euro", (t) =>
    t.root("Price tag", 260, { position: "relative" }, [
      t.vector(tag, "100%"),
      t.box(
        "Price",
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "absolute",
          top: 0,
          left: "24%",
          width: "72%",
          height: "100%",
        },
        [t.strong("€19", 72, "onAccent", { lineHeight: 1 })],
      ),
    ]),
  ),
  part("Prices", "ads-was-now", "Was and now price", [300, 68], "sale discount cost", (t) =>
    t.root("Was and now price", 300, {}, [
      t.row("Prices", 16, [
        t.strong("€32", 68, "text", { lineHeight: 1 }),
        t.col("Before", 4, [
          t.text("€48", 26, "muted", { textDecoration: "line-through", lineHeight: 1 }),
          t.strong("Save €16", 17, "onAccent", {
            ...t.pad(3, 10),
            borderRadius: t.n(6),
            backgroundColor: t.fill("accent"),
            whiteSpace: "nowrap",
          }),
        ]),
      ]),
    ]),
  ),
  part("Prices", "ads-percent", "Percent off", [280, 149], "sale discount reduced", (t) =>
    t.root("Percent off", 280, { gap: t.n(4) }, [
      t.row(
        "Figure",
        10,
        [
          t.strong("25", 130, "text", { lineHeight: 0.9, letterSpacing: -0.05 }),
          t.col("Unit", 0, [
            t.strong("%", 58, "text", { lineHeight: 1 }),
            t.strong("off", 40, "text", { lineHeight: 1 }),
          ]),
        ],
        { alignItems: "center" },
      ),
      t.text("every lamp in the shop", 20, "muted"),
    ]),
  ),
  part(
    "Offers",
    "ads-strip",
    "Offer strip",
    [480, 60],
    "banner bar delivery free",
    (t) =>
      t.root("Offer strip", 480, {}, [
        t.row(
          "Strip",
          14,
          [t.icon("truck", 26, "onAccent"), t.strong("Free delivery over €40", 20, "onAccent")],
          { ...t.pad(16, 20), justifyContent: "center", backgroundColor: t.fill("accent") },
        ),
      ]),
    ["email"],
  ),
  part("Trust", "ads-rating", "Rating line", [300, 65], "stars reviews score", (t) =>
    t.root("Rating line", 300, { gap: t.n(8) }, [
      t.vector(stars, 170),
      t.row("Score", 8, [t.strong("4.8 out of 5", 18), t.text("from 1,260 buyers", 16, "muted")]),
    ]),
  ),
  part("Lists", "ads-benefits", "Benefit list", [320, 118], "reasons check features", (t) =>
    t.root(
      "Benefit list",
      320,
      { gap: t.n(14) },
      ["Ready in two minutes", "Fits every window", "Ten years of spare parts"].map((line) =>
        t.row("Benefit", 12, [
          t.tile("Mark", 30, "accent", [t.icon("check", 18, "onAccent")]),
          t.strong(line, 20),
        ]),
      ),
    ),
  ),
  part("Dates", "ads-end-date", "End date", [320, 96], "deadline last day until", (t) =>
    t.root("End date", 320, {}, [
      t.row("Deadline", 18, [
        t.col(
          "Leaf",
          0,
          [
            t.strong("May", 16, "onAccent", {
              ...t.pad(4),
              textAlign: "center",
              backgroundColor: t.fill("accent"),
            }),
            t.strong("31", 46, "text", { ...t.pad(8, 4), textAlign: "center", lineHeight: 1 }),
          ],
          {
            width: t.n(92),
            flexShrink: 0,
            overflow: "hidden",
            borderRadius: t.n(12),
            backgroundColor: t.fill("bg"),
            ...t.line("accent", 2),
          },
        ),
        t.col("Words", 2, [
          t.strong("Last day", 26),
          t.text("The offer ends on Sunday", 17, "muted"),
        ]),
      ]),
    ]),
  ),
  part("Badges", "ads-corner", "Corner ribbon", [180, 180], "new flag banner corner", (t) =>
    t.root("Corner ribbon", 180, { position: "relative" }, [
      t.vector(corner, "100%"),
      t.box(
        "Word",
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "absolute",
          // The middle of the ribbon lies at 69% across and 31% down.
          top: "21%",
          left: "39%",
          width: "60%",
          height: "20%",
          transform: { rotate: 45 },
        },
        [t.strong("New", 30, "onAccent", { lineHeight: 1 })],
      ),
    ]),
  ),
  part(
    "Notes",
    "ads-legal",
    "Legal line",
    [420, 36],
    "terms small print conditions",
    (t) =>
      t.root("Legal line", 420, {}, [
        t.text(
          "While stocks last, one per person. Not valid with other offers. Full terms at example.com/terms.",
          13,
          "muted",
        ),
      ]),
    ["email", "print"],
  ),
];

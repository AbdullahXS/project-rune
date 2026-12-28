import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";
import { barcode } from "../graphic/brand.ts";
import { LEAF, placed } from "./geometry.ts";

const part = partsFor("packaging");

const berries: Art = {
  name: "Berries",
  width: 200,
  height: 100,
  parts: [
    { d: "M20 20Q80 6 104 40M104 40Q130 10 180 18", stroke: "onAccent", sw: 4 },
    { d: placed(LEAF, 104, 40, -70, 1), fill: "onAccent" },
    { d: placed(LEAF, 104, 40, 62, 1.1), fill: "onAccent" },
    { oval: [84, 70, 20, 20], fill: "onAccent" },
    { oval: [124, 74, 18, 18], fill: "onAccent" },
    { oval: [28, 44, 15, 15], fill: "onAccent" },
    { oval: [176, 42, 14, 14], fill: "onAccent" },
  ],
};

const nutrient = (t: Tools, name: string, amount: string, part = false): NodeSpec =>
  t.pair(
    part ? t.text(name, 15, "text", { paddingLeft: t.n(14) }) : t.strong(name, 15),
    t.text(amount, 15),
  );

const claim = (t: Tools, icon: string, words: string): NodeSpec =>
  t.col(
    words,
    10,
    [t.icon(icon, 36, "accent"), t.strong(words, 15, "text", { textAlign: "center" })],
    { alignItems: "center" },
  );

const between: StyleProps = { justifyContent: "space-between" };

export const PACKAGING_PARTS = [
  part("Tables", "pack-nutrition", "Nutrition table", [280, 312], "food values energy fat", (t) =>
    t.root(
      "Nutrition table",
      280,
      { gap: t.n(6), ...t.pad(14), ...t.line("text", 2), backgroundColor: t.fill("bg") },
      [
        t.strong("Nutrition", 24),
        t.pair(t.text("Average values", 13), t.text("per 100 g", 13)),
        t.rule("text", 5),
        nutrient(t, "Energy", "1,046 kJ"),
        t.rule("text"),
        nutrient(t, "Fat", "0.3 g"),
        nutrient(t, "of which saturated", "0.1 g", true),
        t.rule("text"),
        nutrient(t, "Carbohydrate", "60 g"),
        nutrient(t, "of which sugars", "58 g", true),
        t.rule("text"),
        nutrient(t, "Protein", "0.6 g"),
        t.rule("text"),
        nutrient(t, "Salt", "0.02 g"),
      ],
    ),
  ),
  part(
    "Label facts",
    "pack-ingredients",
    "Ingredients",
    [300, 99],
    "contents allergens food",
    (t) =>
      t.root("Ingredients", 300, { gap: t.n(6) }, [
        t.strong("Ingredients", 17),
        t.text("Blackcurrants 62%, cane sugar, lemon juice, bay leaf.", 15),
        t.strong("May contain traces of nuts.", 15),
      ]),
  ),
  part(
    "Label facts",
    "pack-weight",
    "Net weight",
    [200, 80],
    "grams quantity content amount",
    (t) =>
      t.root("Net weight", 200, { gap: 0 }, [
        t.text("Net weight", 16, "muted"),
        t.strong("340 g", 52, "text", { lineHeight: 1.1 }),
      ]),
  ),
  part("Label facts", "pack-dates", "Best before", [300, 91], "expiry lot batch stamp", (t) =>
    t.root("Best before", 300, { gap: 0, ...t.line("text", 1) }, [
      t.row("Date", 12, [t.text("Best before", 15), t.strong("30 11 2027", 17)], {
        ...between,
        ...t.pad(10, 14),
      }),
      t.rule("text"),
      t.row("Batch", 12, [t.text("Lot", 15), t.strong("B 0412", 17)], {
        ...between,
        ...t.pad(10, 14),
      }),
    ]),
  ),
  part("Label facts", "pack-care", "Care line", [340, 88], "store recycle rinse dispose", (t) =>
    t.root("Care line", 340, {}, [
      t.grid("Care", 3, 12, [
        claim(t, "thermometer", "Keep cold once open"),
        claim(t, "droplet", "Rinse the empty jar"),
        claim(t, "package-open", "Use it again"),
      ]),
    ]),
  ),
  part(
    "Label facts",
    "pack-barcode",
    "Barcode placeholder",
    [220, 135],
    "code scan ean product",
    (t) =>
      t.root(
        "Barcode placeholder",
        220,
        {
          alignItems: "center",
          gap: t.n(8),
          ...t.pad(14),
          ...t.line("muted"),
          backgroundColor: t.fill("bg"),
        },
        [
          t.vector(barcode(), "100%"),
          t.text("Placeholder, put your code here", 12, "text", { textAlign: "center" }),
        ],
      ),
  ),
  part("Badges", "pack-flavour", "Flavour band", [360, 101], "taste variety name strip", (t) =>
    t.root("Flavour band", 360, {}, [
      t.row(
        "Band",
        18,
        [
          t.col("Flavour", 0, [
            t.strong("Blackcurrant", 32, "onAccent"),
            t.text("with a little bay leaf", 17, "onAccent"),
          ]),
          t.vector(berries, 100),
        ],
        { ...between, ...t.pad(20, 22), backgroundColor: t.fill("accent") },
      ),
    ]),
  ),
  part("Label facts", "pack-claims", "Claims row", [380, 67], "benefits natural free icons", (t) =>
    t.root("Claims row", 380, {}, [
      t.grid("Claims", 3, 12, [
        claim(t, "grape", "Whole fruit"),
        claim(t, "chef-hat", "Small batches"),
        claim(t, "leaf", "Nothing added"),
      ]),
    ]),
  ),
  part("Label facts", "pack-use", "How to use", [340, 145], "directions steps instructions", (t) =>
    t.root("How to use", 340, {}, [
      t.strong("How to use", 22),
      ...["Shake the bottle well", "Pour one cap into warm water", "Leave for ten minutes"].map(
        (words, i) =>
          t.row(`Step ${i + 1}`, 12, [
            t.tile("Number", 28, "text", [t.strong(String(i + 1), 15, "bg")]),
            t.text(words, 17),
          ]),
      ),
    ]),
  ),
  part("Label facts", "pack-open", "Open here", [320, 43], "tear line arrow perforation", (t) =>
    t.root("Open here", 320, {}, [
      t.row("Words", 10, [t.strong("Open here", 20), t.icon("arrow-right", 24)]),
      t.box("Tear line", {
        width: "100%",
        height: 0,
        borderTopWidth: t.n(3),
        borderTopStyle: "dashed",
        borderTopColor: t.fill("text"),
      }),
    ]),
  ),
];

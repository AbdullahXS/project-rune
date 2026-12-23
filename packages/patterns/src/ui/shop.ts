import { arches, chair, headphones, plant } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "house", label: "Store", key: "store" },
  { icon: "layout-grid", label: "Browse", key: "category" },
  { icon: "shopping-bag", label: "Bag", key: "bag" },
];

const PIECES = [
  { name: "Arc lounge chair", price: "€420", art: chair },
  { name: "Studio headset", price: "€189", art: headphones },
  { name: "Potted fig", price: "€64", art: plant },
  { name: "Reading chair", price: "€310", art: chair },
];

/** A product tile: artwork, name as a link, price. */
function tile(u: Ui, index: number) {
  const { s } = u;
  const piece = PIECES[index % PIECES.length]!;
  s.define("Product card", (part) =>
    s.col(
      "Product card",
      6,
      [
        s.box(
          "Product art",
          {
            display: "flex",
            justifyContent: "center",
            ...padding(10),
            borderRadius: u.radius,
            backgroundColor: token("surface"),
          },
          [part("art", s.vec(chair(), 128, 128))],
        ),
        part(
          "name",
          s.button("Product", {
            fill: "none",
            ink: "text",
            size: 14,
            height: 24,
            padX: 0,
            weight: 600,
            style: { justifyContent: "flex-start" },
          }),
        ),
        part("price", s.text("€0", { size: 14, ink: "muted", weight: 700 })),
      ],
      { alignItems: "stretch" },
    ),
  );
  const href = u.go("product");
  return s.use(
    "Product card",
    {
      art: { assetId: s.artId(piece.art()) },
      name: { text: piece.name, ...(href && { href }) },
      price: { text: piece.price },
    },
    { minWidth: 0 },
  );
}

const line = (u: Ui, label: string, value: string, strong = false) =>
  u.s.row("Sum line", 8, [
    u.s.text(label, {
      size: strong ? 16 : 14,
      ink: strong ? "text" : "muted",
      weight: strong ? 700 : 400,
      style: { flexGrow: 1 },
    }),
    u.s.text(value, { size: strong ? 18 : 14, weight: 700 }),
  ]);

function bagRow(u: Ui, index: number, note: string) {
  const { s } = u;
  const piece = PIECES[index]!;
  return s.row(
    "Bag item",
    12,
    [
      s.vec(piece.art(), 76, 76),
      s.col(
        "Item text",
        4,
        [
          s.text(piece.name, { size: 15, weight: 700 }),
          s.text(note, { size: 13, ink: "muted" }),
          s.text(piece.price, { size: 15, weight: 700 }),
        ],
        { flexGrow: 1 },
      ),
      u.roundButton("x", "Remove", undefined, "bg"),
    ],
    {
      ...padding(10, 12),
      borderRadius: u.radius,
      backgroundColor: token("surface"),
      flexShrink: 0,
    },
  );
}

export const shop: Screens = {
  store: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Morrow", { action: "search", actionLabel: "Search", actionKey: "category" }),
      u.body([
        s.col(
          "Season banner",
          10,
          [
            s.vec(arches(), "100%", 190),
            s.col(
              "Banner text",
              6,
              [
                s.text("The quiet room edit", { size: 28, weight: 400, font: "display", lh: 1.05 }),
                s.row("Shop", 0, [u.action("Shop the edit", "category", { height: 40, size: 14 })]),
              ],
              { ...padding(4, 16), paddingBottom: 16 },
            ),
          ],
          {
            alignItems: "stretch",
            backgroundColor: token("surface"),
            borderRadius: u.radius,
            overflow: "hidden",
            flexShrink: 0,
          },
        ),
        u.label("New this week", "See all", "category"),
        s.grid("Products", 2, 12, [tile(u, 1), tile(u, 2)], { flexShrink: 0 }),
      ]),
      u.tabBar(TABS, "store"),
    ]);
  },
  category: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Living", { back: "store", action: "sliders-horizontal", actionLabel: "Filter" }),
      u.body([
        u.chips(["All", "Seating", "Audio", "Plants"]),
        u.s.grid("Products", 2, 12, [tile(u, 0), tile(u, 1), tile(u, 2), tile(u, 3)], {
          flexShrink: 0,
        }),
      ]),
      u.tabBar(TABS, "category"),
    ]),
  product: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("", { back: "category", action: "heart", actionLabel: "Save" }),
      u.body(
        [
          s.box(
            "Product stage",
            {
              display: "flex",
              justifyContent: "center",
              borderRadius: u.radius,
              backgroundColor: token("surface"),
              ...padding(14),
            },
            [s.vec(chair(), 270, 270)],
          ),
          s.row("Title line", 10, [
            s.heading("Arc lounge chair", 2, { size: 26, style: { flexGrow: 1 } }),
            s.text("€420", { size: 20, weight: 700 }),
          ]),
          s.text("Solid ash frame with a wool seat. Ships flat and assembles in ten minutes.", {
            size: 14,
            ink: "muted",
            lh: 1.5,
          }),
          u.label("Finish"),
          u.chips(["Ash", "Walnut", "Black"]),
          u.rows([{ icon: "truck", title: "Free delivery", sub: "Arrives 6 to 9 January" }]),
        ],
        14,
      ),
      u.footer([u.primary("Add to bag", "bag")]),
    ]);
  },
  bag: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Your bag", { back: "store" }),
      u.body(
        [
          bagRow(u, 0, "Ash · quantity 1"),
          bagRow(u, 1, "Graphite · quantity 1"),
          bagRow(u, 2, "40 cm pot · quantity 2"),
          u.input("Promo code", "Add a code", "tag"),
          s.col(
            "Totals",
            8,
            [
              line(u, "Subtotal", "€737"),
              line(u, "Delivery", "Free"),
              s.divider(),
              line(u, "Total", "€737", true),
            ],
            { alignItems: "stretch", ...padding(4, 4) },
          ),
        ],
        10,
      ),
      u.footer([u.primary("Checkout", "checkout")]),
    ]);
  },
  checkout: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Checkout", { back: "bag" }),
      u.body(
        [
          u.input("Full name", "Noor Haddad", "user-round"),
          u.input("Address", "14 Orchard Lane", "map-pin"),
          u.input("City and postcode", "Leiden 2312", "map"),
          u.label("Payment"),
          u.input("Card number", "•••• •••• •••• 4021", "credit-card"),
          u.toggle("Save this card", "For faster checkout", true),
          s.col("Totals", 8, [line(u, "Total", "€737", true)], { alignItems: "stretch" }),
        ],
        12,
      ),
      u.footer([u.primary("Pay €737", "confirmed")]),
    ]);
  },
  confirmed: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.body([
        s.col(
          "Thanks",
          16,
          [
            s.badge("check", 96, "accent", s.readable("accent", "onAccent", 3), 9999),
            s.heading("Order placed", 1, { size: 34, align: "center" }),
            s.text("Order MR-20418 is being packed. We sent the receipt to noor@example.com.", {
              size: 15,
              ink: "muted",
              align: "center",
              lh: 1.5,
            }),
          ],
          { alignItems: "center", paddingTop: 110, paddingBottom: 24 },
        ),
        u.rows([
          { icon: "package", title: "Packing", sub: "Today" },
          { icon: "truck", title: "On the way", sub: "Expected 6 January" },
        ]),
      ]),
      u.footer([u.primary("Back to the store", "store"), u.secondary("View bag", "bag")]),
    ]);
  },
};

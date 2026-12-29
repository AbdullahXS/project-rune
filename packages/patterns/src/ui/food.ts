import { bowl, burger, cup, mapRoute, pizza } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "utensils", label: "Browse", key: "browse" },
  { icon: "store", label: "Kitchen", key: "kitchen" },
  { icon: "shopping-bag", label: "Basket", key: "basket" },
  { icon: "truck", label: "Track", key: "tracking" },
];

/** A dish card: picture on a tinted tile, name, note and price. One component, many dishes. */
function dish(u: Ui, art: ReturnType<typeof bowl>, title: string, note: string, price: string) {
  const { s } = u;
  s.define("Dish card", (part) =>
    s.row(
      "Dish card",
      14,
      [
        s.box(
          "Picture",
          {
            width: 84,
            height: 84,
            flexShrink: 0,
            borderRadius: 14,
            backgroundColor: token("bg"),
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          },
          [part("art", s.vec(art, 72, 64))],
        ),
        s.col(
          "Dish text",
          4,
          [
            part("title", s.text("Dish", { size: 16, weight: 700 })),
            part("note", s.text("What is in it", { size: 13, ink: "muted" })),
            part(
              "price",
              s.text("€0", { size: 15, weight: 700, ink: s.readable("surface", "accent") }),
            ),
          ],
          { flexGrow: 1, minWidth: 0 },
        ),
      ],
      { ...padding(10), backgroundColor: token("surface"), borderRadius: u.radius },
    ),
  );
  return s.use("Dish card", {
    art: { assetId: s.artId(art) },
    title: { text: title },
    note: { text: note },
    price: { text: price },
  });
}

export const food: Screens = {
  browse: (u) => {
    const { s } = u;
    const on = s.readable("accent", "onAccent");
    return u.screen([
      u.statusBar(),
      s.row(
        "Location",
        8,
        [
          s.icon("map-pin", 20, "accent"),
          s.col(
            "Address",
            0,
            [
              s.text("Deliver to", { size: 12, ink: "muted" }),
              s.text("14 Orchard Lane", { size: 15, weight: 700 }),
            ],
            { flexGrow: 1 },
          ),
          u.tap(u.roundButton("search", "Search", "kitchen"), u.forward("kitchen")),
        ],
        { ...padding(6, 20), flexShrink: 0 },
      ),
      u.body(
        [
          s.row(
            "Offer",
            8,
            [
              s.col(
                "Offer text",
                10,
                [
                  s.heading("Free delivery all week", 1, { size: 26, ink: on, lh: 1.1 }),
                  u.tap(
                    u.action("Order now", "kitchen", {
                      fill: "bg",
                      ink: "text",
                      height: 36,
                      size: 13,
                      radius: 9999,
                    }),
                    u.forward("kitchen"),
                  ),
                ],
                { flexGrow: 1, alignItems: "flex-start" },
              ),
              s.vec(burger(), 130, 110),
            ],
            {
              backgroundColor: token("accent"),
              borderRadius: u.radius,
              ...padding(18),
              flexShrink: 0,
            },
          ),
          u.chips(["All", "Burgers", "Pizza", "Bowls"]),
          u.label("Near you", "See all", "kitchen"),
          dish(u, burger(), "Stackwell Grill", "Burgers · 20–30 min", "€2.50 delivery"),
          dish(u, pizza(), "Forno Pomolino", "Pizza · 25–35 min", "Free delivery"),
          u.tap(
            dish(u, bowl(), "Sprig & Barley", "Bowls · 15–25 min", "€1.90 delivery"),
            u.forward("kitchen"),
          ),
        ],
        14,
      ),
      u.tabBar(TABS, "browse"),
    ]);
  },
  kitchen: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Sprig & Barley", {
        back: "browse",
        returns: true,
        action: "heart",
        actionLabel: "Save kitchen",
      }),
      u.body(
        [
          s.col("Cover", 0, [s.vec(bowl(), 210, 170)], {
            alignItems: "center",
            backgroundColor: token("surface"),
            borderRadius: u.radius,
            ...padding(8),
            flexShrink: 0,
          }),
          s.row(
            "Facts",
            16,
            (
              [
                ["star", "4.8 (320)"],
                ["clock", "15–25 min"],
                ["truck", "€1.90"],
              ] as const
            ).map(([icon, value]) =>
              s.row("Fact", 6, [
                s.icon(icon, 16, "accent"),
                s.text(value, { size: 13, weight: 600 }),
              ]),
            ),
            { justifyContent: "center", flexShrink: 0 },
          ),
          u.chips(["Popular", "Bowls", "Sides", "Drinks"]),
          u.tap(
            dish(u, bowl(), "Green goddess bowl", "Quinoa, avocado, herbs", "€11.50"),
            u.forward("dish"),
          ),
          dish(u, bowl(), "Sesame salmon bowl", "Rice, edamame, ginger", "€13.00"),
          dish(u, cup(), "Cold brew", "Slow steeped, 300 ml", "€4.20"),
        ],
        14,
      ),
      u.footer([u.tap(u.primary("View basket · €24.50", "basket"), u.rise("basket"))]),
    ]);
  },
  dish: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Dish", { back: "kitchen", returns: true }),
      u.body(
        [
          s.col("Picture", 0, [s.vec(bowl(), 270, 218)], {
            alignItems: "center",
            backgroundColor: token("surface"),
            borderRadius: u.radius + 8,
            ...padding(12),
            flexShrink: 0,
          }),
          s.heading("Green goddess bowl", 2, { size: 28 }),
          s.text("Quinoa, avocado, edamame, cucumber and a bright herb dressing. 540 kcal.", {
            size: 15,
            ink: "muted",
          }),
          u.label("Add extras"),
          u.toggle("Soft egg", "+ €1.50", true),
          u.toggle("Toasted seeds", "+ €0.80", false),
        ],
        14,
      ),
      u.footer([
        s.row(
          "Quantity",
          16,
          [
            u.roundButton("minus", "One less"),
            s.text("1", { size: 20, weight: 700 }),
            u.roundButton("plus", "One more"),
          ],
          { justifyContent: "center" },
        ),
        u.tap(u.primary("Add to basket · €13.00", "basket"), u.open("added") ?? u.rise("basket")),
      ]),
    ]);
  },
  added: (u) => {
    const { s } = u;
    return u.screen(
      [
        s.col(
          "Sheet",
          18,
          [
            s.box("Handle", {
              width: 40,
              height: 4,
              borderRadius: 9999,
              backgroundColor: token("border"),
              alignSelf: "center",
              flexShrink: 0,
            }),
            s.row("Added", 12, [
              s.badge("check", 36, "accent", s.readable("accent", "onAccent", 3), 9999),
              s.heading("In your basket", 1, { size: 22, style: { flexGrow: 1 } }),
            ]),
            dish(u, bowl(), "Green goddess bowl", "1 × with soft egg", "€13.00"),
            s.col(
              "Sheet actions",
              10,
              [
                u.tap(u.primary("View basket", "basket"), u.rise("basket")),
                u.tap(u.secondary("Keep choosing", "kitchen"), u.open("added") && { do: "close" }),
              ],
              { alignItems: "stretch" },
            ),
          ],
          { ...padding(16, 20), alignItems: "stretch" },
        ),
      ],
      u.open("added") ? { height: "100%" } : {},
    );
  },
  basket: (u) => {
    const { s } = u;
    const line = (name: string, value: string, strong = false) =>
      s.row("Total line", 8, [
        s.text(name, {
          size: strong ? 17 : 14,
          weight: strong ? 700 : 400,
          ink: strong ? "text" : "muted",
          style: { flexGrow: 1 },
        }),
        s.text(value, { size: strong ? 17 : 14, weight: strong ? 700 : 600 }),
      ]);
    return u.screen([
      u.statusBar(),
      u.appBar("Your basket", { back: "kitchen", returns: true }),
      u.body(
        [
          dish(u, bowl(), "Green goddess bowl", "1 × with soft egg", "€13.00"),
          dish(u, bowl(), "Sesame salmon bowl", "1 × no changes", "€13.00"),
          dish(u, cup(), "Cold brew", "2 × 300 ml", "€8.40"),
          u.input("Note for the kitchen", "No coriander, please", "pencil"),
          s.card(
            "Totals",
            [
              line("Subtotal", "€34.40"),
              line("Delivery", "€1.90"),
              s.divider(),
              line("Total", "€36.30", true),
            ],
            { flexShrink: 0, alignItems: "stretch" },
            10,
          ),
        ],
        12,
      ),
      u.footer([u.tap(u.primary("Place order", "tracking"), u.forward("tracking"))]),
    ]);
  },
  tracking: (u) => {
    const { s } = u;
    const step = (icon: string, title: string, time: string, done: boolean) =>
      s.row("Step", 12, [
        s.badge(
          icon,
          36,
          done ? "accent" : "bg",
          done ? s.readable("accent", "onAccent", 3) : "muted",
          9999,
        ),
        s.text(title, { size: 14, weight: done ? 700 : 500, style: { flexGrow: 1 } }),
        s.text(time, { size: 13, ink: "muted" }),
      ]);
    return u.screen([
      u.statusBar(),
      u.appBar("On the way", { back: "browse" }),
      u.body(
        [
          s.vec(mapRoute(350, 300), "100%", "auto", {
            aspectRatio: "350/300",
            borderRadius: u.radius,
            overflow: "hidden",
          }),
          s.col("Arrival", 8, [
            s.text("Arriving in", { size: 13, weight: 600, ink: "muted" }),
            s.text("12 minutes", { size: 36, weight: 700, font: "display" }),
            u.progress(68),
          ]),
          s.card(
            "Steps",
            [
              step("check", "Order confirmed", "18:02", true),
              step("chef-hat", "Kitchen is cooking", "18:06", true),
              step("truck", "Sam is riding to you", "18:19", true),
              step("house", "At your door", "18:31", false),
            ],
            { flexShrink: 0, alignItems: "stretch" },
            12,
          ),
        ],
        14,
      ),
      u.footer([u.secondary("Message the courier")]),
    ]);
  },
};

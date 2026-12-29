import type { NodeSpec } from "@rune/document";
import { type Art, bowl, chair, cup } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";
import { petals } from "./marks.ts";

const part = partsFor("email");

/** A drawing on a tinted ground, where the picture of a product goes. */
const picture = (t: Tools, art: Art, size: number, height: number | "100%" = "100%") =>
  t.box(
    "Picture",
    {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      ...t.pad(14),
      ...(height !== "100%" && { height: t.n(height) }),
      borderRadius: t.n(10),
      backgroundColor: t.fill("surface"),
      flexShrink: 0,
    },
    [t.vector(art, size)],
  );

const offer = (t: Tools, art: Art, name: string, price: string) =>
  t.col(name, 12, [
    picture(t, art, 150, 180),
    t.col("Words", 2, [t.strong(name, 18), t.text(price, 15, "muted")]),
    t.link("See more", 15),
  ]);

const stage = (t: Tools, label: string, done: boolean, name: string): NodeSpec =>
  t.col(
    label,
    8,
    [
      t.box("Track", {
        width: "100%",
        height: t.n(6),
        borderRadius: 9999,
        backgroundColor: t.fill(done ? "accent" : "border"),
      }),
      t.row("Stage", 6, [
        t.icon(name, 18, done ? "accent" : "muted"),
        t.text(label, 14, done ? "text" : "muted", { fontWeight: done ? 700 : 400 }),
      ]),
    ],
    {},
  );

export const EMAIL_PARTS = [
  part("Headers", "email-header", "Mail header", [560, 51], "logo top brand newsletter", (t) =>
    t.root("Mail header", 560, { gap: t.n(18) }, [
      t.row(
        "Top",
        16,
        [
          t.row("Brand", 10, [t.vector(petals(), 32), t.strong("Sorrelby", 24)]),
          t.link("Open in browser", 13, "muted"),
        ],
        { justifyContent: "space-between" },
      ),
      t.rule(),
    ]),
  ),
  part("Buttons", "email-button", "Button with note", [320, 79], "action link cta", (t) =>
    t.root("Button with note", 320, { alignItems: "center" }, [
      t.button("See the new season", { style: { ...t.pad(14, 30) } }),
      t.text("Free returns for 30 days", 14, "muted", { textAlign: "center" }),
    ]),
  ),
  part("Products", "email-product", "Product row", [560, 139], "shop item buy picture", (t) =>
    t.root("Product row", 560, {}, [
      t.row("Product", 22, [
        picture(t, cup(), 116),
        t.col(
          "Words",
          6,
          [
            t.strong("Stoneware cup", 22),
            t.text("Holds 300 ml and keeps its warmth.", 15, "muted"),
            t.strong("€24", 18),
          ],
          { flexGrow: 1, flexShrink: 1 },
        ),
        t.button("Buy", { icon: "shopping-bag", style: { flexShrink: 0 } }),
      ]),
    ]),
  ),
  part(
    "Products",
    "email-two-offers",
    "Two offers",
    [560, 273],
    "columns shop products pair",
    (t) =>
      t.root("Two offers", 560, {}, [
        t.grid("Columns", 2, 24, [
          offer(t, chair(), "Reading chair", "From €320"),
          offer(t, bowl(), "Supper bowl", "From €18"),
        ]),
      ]),
  ),
  part(
    "Offers",
    "email-coupon",
    "Coupon code",
    [480, 164],
    "discount voucher sale code",
    (t) =>
      t.root(
        "Coupon code",
        480,
        {
          alignItems: "center",
          gap: t.n(10),
          ...t.pad(26, 24),
          ...t.line("accent", 2),
          borderStyle: "dashed",
          borderRadius: t.n(12),
        },
        [
          t.strong("15% off your next order", 24, "text", { textAlign: "center" }),
          t.strong("WINTER15", 22, "onAccent", {
            ...t.pad(8, 20),
            letterSpacing: 0.1,
            borderRadius: t.n(8),
            backgroundColor: t.fill("accent"),
          }),
          t.text("Type it at checkout until 31 January", 14, "muted", { textAlign: "center" }),
        ],
      ),
    ["ads"],
  ),
  part("Lists", "email-order", "Order summary", [480, 195], "receipt total items purchase", (t) =>
    t.root("Order summary", 480, {}, [
      t.pair(t.strong("Order 2048", 20), t.text("12 March", 14, "muted")),
      t.rule("text", 2),
      t.pair(t.text("Stoneware cup × 2", 16), t.text("€48", 16)),
      t.pair(t.text("Supper bowl", 16), t.text("€18", 16)),
      t.pair(t.text("Delivery", 16, "muted"), t.text("€5", 16, "muted")),
      t.rule(),
      t.pair(t.strong("Total", 18), t.strong("€71", 18)),
    ]),
  ),
  part("Lists", "email-delivery", "Delivery progress", [560, 75], "shipping parcel track", (t) =>
    t.root("Delivery progress", 560, { gap: t.n(16) }, [
      t.strong("Your parcel is on its way", 22),
      t.grid("Stages", 4, 8, [
        stage(t, "Packed", true, "package"),
        stage(t, "Sent", true, "truck"),
        stage(t, "Nearby", false, "map-pin"),
        stage(t, "Here", false, "house"),
      ]),
    ]),
  ),
  part("Footers", "email-social", "Social links", [320, 76], "follow icons share", (t) =>
    t.root("Social links", 320, { alignItems: "center" }, [
      t.text("Find us elsewhere", 14, "muted"),
      t.row("Links", 12, [
        t.button("", { icon: "camera", aria: "Pictures", kind: "secondary" }),
        t.button("", { icon: "play", aria: "Films", kind: "secondary" }),
        t.button("", { icon: "message-circle", aria: "Messages", kind: "secondary" }),
        t.button("", { icon: "globe", aria: "Website", kind: "secondary" }),
      ]),
    ]),
  ),
  part("Footers", "email-footer", "Mail footer", [560, 119], "address unsubscribe legal", (t) =>
    t.root("Mail footer", 560, { alignItems: "center", gap: t.n(8) }, [
      t.rule(),
      t.strong("Sorrelby", 15, "text", { marginTop: t.n(10) }),
      t.text("14 Mill Lane, 2031 Harbour Town", 13, "muted", { textAlign: "center" }),
      t.text("You get this mail because you signed up on our website.", 13, "muted", {
        textAlign: "center",
      }),
      t.row("Choices", 18, [t.link("Unsubscribe", 13), t.link("Change what you get", 13)], {
        flexWrap: "wrap",
        justifyContent: "center",
      }),
    ]),
  ),
];

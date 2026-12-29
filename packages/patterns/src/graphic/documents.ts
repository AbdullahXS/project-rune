import { cup, dot, seal, squiggle } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

export const invoice: Design = {
  invoice: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const label = (t: string) =>
      g.text(t, { size: u * 1.6, weight: 700, ink: "muted", upper: true, ls: 0.12 });
    const body = (t: string, strong = false) =>
      g.text(t, { size: u * 1.9, weight: strong ? 700 : 400, lh: 1.5 });
    const cells = (values: readonly string[], head = false) =>
      s.row(
        "Line item",
        Math.round(u * 2),
        values.map((v, i) =>
          g.text(v, {
            size: u * (head ? 1.6 : 1.9),
            weight: head || i === 3 ? 700 : 400,
            ink: head ? "muted" : "text",
            upper: head,
            align: i === 0 ? "left" : "right",
            style:
              i === 0
                ? { flexGrow: 1 }
                : { width: Math.round(W * (i === 1 ? 0.09 : 0.15)), flexShrink: 0 },
          }),
        ),
        { alignSelf: "stretch" },
      );
    const total = (name: string, value: string, strong = false) =>
      s.row(
        "Total line",
        Math.round(u * 3),
        [
          g.text(name, {
            size: u * (strong ? 2.6 : 1.9),
            weight: strong ? 700 : 400,
            style: { flexGrow: 1 },
          }),
          g.text(value, { size: u * (strong ? 3.4 : 1.9), weight: 700, nowrap: true }),
        ],
        { alignSelf: "stretch" },
      );
    return [
      g.block("accent", { x: 0, y: 0, w: W, h: u * 1.6 }),
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          s.row(
            "Heading",
            Math.round(u * 3),
            [
              s.col(
                "Sender",
                4,
                [
                  g.title("Studio Vesterlo", { size: u * 3.6 }),
                  body("Strandgaten 8, 5013 Bergen"),
                  body("VAT NO 918 554 201"),
                ],
                { flexGrow: 1 },
              ),
              s.col(
                "Number",
                4,
                [
                  g.title("Invoice", { size: u * 6, align: "right" }),
                  body("No. 2026-118"),
                  body("22 December 2026"),
                ],
                { alignItems: "flex-end" },
              ),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
          s.row(
            "Parties",
            Math.round(u * 6),
            [
              s.col(
                "Bill to",
                4,
                [
                  label("Bill to"),
                  body("Halden Ferries AS", true),
                  body("Havnegata 2"),
                  body("1771 Halden"),
                ],
                { flexGrow: 1 },
              ),
              s.col("Due", 4, [
                label("Payment due"),
                body("21 January 2027", true),
                label("Reference"),
                body("HF-WAYFINDING"),
              ]),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
          s.col(
            "Items",
            Math.round(u * 1.6),
            [
              cells(["Description", "Qty", "Rate", "Amount"], true),
              s.divider("text"),
              cells(["Research on board, three routes", "4", "€950", "€3,800"]),
              s.divider(),
              cells(["Identity design and guidelines", "1", "€8,800", "€8,800"]),
              s.divider(),
              cells(["Pier signage drawings", "12", "€240", "€2,880"]),
              s.divider(),
              cells(["Ticket screen design", "6", "€320", "€1,920"]),
              s.divider("text"),
            ],
            { alignSelf: "stretch" },
          ),
          s.col(
            "Totals",
            Math.round(u * 1.2),
            [
              total("Subtotal", "€17,400"),
              total("VAT 25%", "€4,350"),
              s.divider("text"),
              total("Total due", "€21,750", true),
            ],
            { width: Math.round(W * 0.42), alignSelf: "flex-end" },
          ),
          s.col("Payment", 4, [
            label("Pay by bank transfer"),
            body("IBAN NO93 8601 1117 947 · BIC EXAMPLEX"),
            body("Thank you. Questions: accounts@studiovesterlo.example"),
          ]),
        ],
        { justify: "space-between", name: "Invoice" },
      ),
    ];
  },
};

export const letterhead: Design = {
  letter: (g) => {
    const { W, H, u, s } = g;
    const m = u * 11;
    const p = (t: string) => g.text(t, { size: u * 2, lh: 1.6 });
    return [
      g.block("accent", { x: 0, y: 0, w: u * 3, h: H }),
      g.art(dot("pop"), { x: W - m - u * 6, y: u * 7, w: u * 6, h: u * 6 }),
      g.stack(
        { x: m, y: u * 7, w: W - m * 2 - u * 10 },
        [
          g.title("Marlow & Pine", { size: u * 4.6 }),
          g.text("Bakery and provisions", { size: u * 1.7, upper: true, ls: 0.2, ink: "muted" }),
        ],
        { gap: u, name: "Letterhead" },
      ),
      g.stack(
        { x: m, y: u * 26, w: W - m * 2 },
        [
          p("23 December 2026"),
          s.col("Recipient", 2, [
            p("Ms Amal Farouk"),
            p("Sorbus Health"),
            p("9 Meadow Row, Leeds"),
          ]),
          p("Dear Ms Farouk,"),
          p(
            "Thank you for asking us to look after breakfast for your team days in January. We would be glad to do it, and have set out below what we suggest.",
          ),
          p(
            "Each morning we will deliver warm rolls, seasonal fruit, yoghurt and coffee for forty people by 08:15. Allergen labels come on every tray, and we collect everything at noon.",
          ),
          p(
            "The price is €9.50 a person, delivery included. If numbers change, a note by 16:00 the day before is enough.",
          ),
          p("With kind regards,"),
          g.art(squiggle("accent"), { x: 0, y: 0, w: u * 16, h: u * 3 }, { position: "static" }),
          s.col("Signature", 2, [
            g.text("Hanna Marlow", { size: u * 2, weight: 700 }),
            g.text("Owner", { size: u * 1.8, ink: "muted" }),
          ]),
        ],
        { gap: u * 2.6, name: "Letter" },
      ),
      g.stack(
        { x: m, y: H - u * 10, w: W - m * 2 },
        [
          s.divider(),
          g.text("14 Orchard Lane · 0113 496 0118 · hello@marlowandpine.example", {
            size: u * 1.6,
            ink: "muted",
          }),
        ],
        { gap: u * 1.6, align: "stretch", name: "Footer" },
      ),
    ];
  },
};

export const certificate: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const frame = (inset: number, weight: number) =>
      s.box("Frame", {
        position: "absolute",
        left: Math.round(inset),
        top: Math.round(inset),
        width: Math.round(W - inset * 2),
        height: Math.round(H - inset * 2),
        borderStyle: "solid",
        borderWidth: Math.max(1, Math.round(weight)),
        borderColor: token("accent"),
      });
    const signer = (name: string, role: string) =>
      s.col(
        "Signature",
        Math.round(u),
        [
          s.divider("text"),
          g.text(name, { size: u * 2.4, weight: 700, align: "center" }),
          g.text(role, { size: u * 1.9, ink: "muted", align: "center" }),
        ],
        { width: Math.round(u * 28), alignItems: "stretch" },
      );
    return [
      frame(u * 4, u * 0.8),
      frame(u * 5.8, u * 0.2),
      g.stack(
        { x: u * 11, y: u * 12, w: W - u * 22, h: H - u * 24 },
        [
          g.text("Harbour School of Craft", {
            size: u * 2.6,
            weight: 700,
            upper: true,
            ls: 0.24,
            align: "center",
          }),
          g.title("Certificate of completion", { size: u * 7.4, weight: 500, align: "center" }),
          g.text("This is to say that", {
            size: u * 2.8,
            italic: true,
            ink: "muted",
            align: "center",
          }),
          g.title("Amara Okonkwo", {
            size: g.fit("Okonkwo", W - u * 30, u * 12, 0.55),
            weight: 600,
            ink: s.readable("bg", "accent", 3),
            align: "center",
          }),
          g.text(
            "finished the twelve-week course in furniture joinery, with a bench in oak as the final piece.",
            { size: u * 2.8, lh: 1.55, align: "center" },
          ),
          s.vec(seal(), Math.round(u * 17), Math.round(u * 17)),
          s.row(
            "Signatures",
            Math.round(u * 6),
            [signer("Peder Aas", "Head of school"), signer("Lucia Ferrand", "Course tutor")],
            { justifyContent: "space-between", alignSelf: "stretch" },
          ),
          g.text("Awarded 20 December 2026", { size: u * 2, ink: "muted", align: "center" }),
        ],
        { align: "center", justify: "space-between", name: "Award" },
      ),
    ];
  },
};

const dish = (g: Gfx, name: string, price: string, note: string) =>
  g.s.col(
    "Dish",
    Math.round(g.u * 0.6),
    [
      g.s.row(
        "Dish line",
        Math.round(g.u * 2),
        [
          g.text(name, { size: g.u * 2.9, weight: 700, font: "display", style: { flexGrow: 1 } }),
          g.text(price, { size: g.u * 2.6, weight: 700, nowrap: true }),
        ],
        { alignSelf: "stretch" },
      ),
      g.text(note, { size: g.u * 2.1, ink: "muted", italic: true }),
    ],
    { alignSelf: "stretch" },
  );

export const bistro: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const course = (t: string) =>
      g.text(t, {
        size: u * 2.2,
        weight: 700,
        upper: true,
        ls: 0.28,
        ink: s.readable("bg", "accent"),
        align: "center",
      });
    return [
      s.box("Frame", {
        position: "absolute",
        left: Math.round(u * 4),
        top: Math.round(u * 4),
        width: Math.round(W - u * 8),
        height: Math.round(H - u * 8),
        borderStyle: "solid",
        borderWidth: 1,
        borderColor: token("accent"),
      }),
      g.stack(
        { x: u * 13, y: u * 11, w: W - u * 26, h: H - u * 22 },
        [
          s.col(
            "Masthead",
            Math.round(u),
            [
              g.title("Le Quai des Moineaux", { size: u * 9, weight: 500, align: "center" }),
              g.text("Dinner · Wednesday to Sunday", {
                size: u * 2.2,
                ink: "muted",
                align: "center",
              }),
            ],
            { alignSelf: "stretch" },
          ),
          course("To start"),
          dish(g, "Leek and potato velouté", "€8", "Chive oil, rye crouton"),
          dish(g, "Smoked trout", "€11", "Horseradish cream, pickled apple"),
          dish(g, "Warm goat's cheese", "€10", "Honey, walnut, bitter leaves"),
          course("Mains"),
          dish(g, "Braised short rib", "€24", "Celeriac purée, red wine"),
          dish(g, "Hake with brown butter", "€22", "Capers, crushed potatoes"),
          dish(g, "Mushroom and barley", "€18", "Aged cheese, parsley"),
          course("Sweet"),
          dish(g, "Pear tart", "€9", "Crème fraîche"),
          g.text("Please tell us about allergies. Service included.", {
            size: u * 1.9,
            ink: "muted",
            align: "center",
          }),
        ],
        { justify: "space-between", align: "stretch", name: "Menu" },
      ),
    ];
  },
};

export const cafeMenu: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    const item = (name: string, price: string) =>
      s.row(
        "Item",
        Math.round(u),
        [
          g.text(name, { size: u * 2.5, style: { flexGrow: 1 } }),
          g.text(price, { size: u * 2.5, weight: 700, nowrap: true }),
        ],
        { alignSelf: "stretch" },
      );
    const column = (heading: string, items: [string, string][], x: number) =>
      g.stack(
        { x, y: H * 0.36, w: W * 0.4 },
        [
          g.title(heading, { size: u * 4.6 }),
          s.divider("accent"),
          ...items.map(([n, p]) => item(n, p)),
        ],
        { gap: u * 2.6, align: "stretch", name: heading },
      );
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H * 0.3 },
        [
          g.text("Saucer & Rye", { size: u * 3, weight: 700, ink: on, upper: true, ls: 0.22 }),
          g.title("Today at the counter", {
            size: g.fit("counter", W - u * 45, u * 8.6, 0.56),
            ink: on,
            lh: 1,
          }),
        ],
        {
          justify: "center",
          gap: u * 2,
          name: "Masthead",
          style: {
            backgroundColor: token("accent"),
            ...padding(Math.round(u * 8)),
            // The words stop short of the cup.
            paddingRight: Math.round(u * 37),
          },
        },
      ),
      g.art(dot("bg"), { x: W - u * 34, y: H * 0.04, w: u * 30, h: H * 0.22 }),
      g.art(cup(), { x: W - u * 32, y: H * 0.04, w: u * 26, h: H * 0.22 }),
      column(
        "Drinks",
        [
          ["Espresso", "2.60"],
          ["Flat white", "3.80"],
          ["Filter, bottomless", "3.20"],
          ["Cardamom oat latte", "4.80"],
          ["Hot chocolate", "4.00"],
          ["Fresh mint tea", "3.00"],
        ],
        W * 0.07,
      ),
      column(
        "Bakes",
        [
          ["Butter croissant", "3.20"],
          ["Cinnamon knot", "3.90"],
          ["Rye and seed roll", "2.40"],
          ["Lemon loaf slice", "3.50"],
          ["Ham and cheese melt", "6.80"],
          ["Soup and bread", "7.50"],
        ],
        W * 0.53,
      ),
      g.stack(
        { x: W * 0.07, y: H - u * 14, w: W * 0.86 },
        [
          g.text("Oat and soy milk at no extra charge", {
            size: u * 2.4,
            weight: 700,
            align: "center",
          }),
          g.text("Open daily 07:30 – 17:00", { size: u * 2.2, ink: "muted", align: "center" }),
        ],
        { align: "center", gap: u, name: "Note" },
      ),
    ];
  },
};

import type { NodeSpec } from "@rune/document";
import { type Art, mapRoute } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";

const part = partsFor("print");

const detail = (t: Tools, icon: string, words: string): NodeSpec =>
  t.row("Detail", 12, [t.icon(icon, 22, "accent"), t.text(words, 18)]);

/** A ticket with a bite out of its top and bottom edge where the stub tears off. */
const ticket: Art = {
  name: "Ticket shape",
  width: 440,
  height: 180,
  parts: [
    {
      d: "M14 0L298 0Q302 14 316 14Q330 14 334 0L426 0Q440 0 440 14L440 166Q440 180 426 180L334 180Q330 166 316 166Q302 166 298 180L14 180Q0 180 0 166L0 14Q0 0 14 0Z",
      fill: "accent",
    },
    ...[28, 44, 60, 76, 92, 108, 124, 140].map((y) => ({
      rect: [315, y, 2, 9] as [number, number, number, number],
      fill: "onAccent" as const,
    })),
  ],
};

export const PRINT_PARTS = [
  part(
    "Offers",
    "print-coupon",
    "Cut-out coupon",
    [380, 156],
    "voucher discount scissors flyer",
    (t) =>
      t.root("Cut-out coupon", 380, { gap: t.n(6) }, [
        t.icon("scissors", 22),
        t.row(
          "Coupon",
          18,
          [
            t.strong("€5", 72, "text", { lineHeight: 1 }),
            t.col("Words", 4, [
              t.strong("off your first loaf box", 20),
              t.text("One per person, until 30 June", 14, "muted"),
            ]),
          ],
          { ...t.pad(26, 22), ...t.line("text", 2), borderStyle: "dashed" },
        ),
      ]),
    ["ads"],
  ),
  part("Details", "print-contact", "Contact block", [320, 141], "phone mail website address", (t) =>
    t.root("Contact block", 320, {}, [
      t.strong("Come and see us", 26),
      detail(t, "map-pin", "14 Mill Lane, Harbour Town"),
      detail(t, "phone", "555 0142"),
      detail(t, "mail", "hello@example.com"),
    ]),
  ),
  part("Details", "print-hours", "Opening hours", [320, 193], "times days shop open", (t) =>
    t.root("Opening hours", 320, {}, [
      t.strong("Opening hours", 26),
      t.rule("text", 2),
      ...(
        [
          ["Monday", "closed"],
          ["Tuesday to Friday", "8 to 18"],
          ["Saturday", "8 to 14"],
          ["Sunday", "9 to 12"],
        ] as const
      ).map(([day, time]) => t.pair(t.text(day, 18), t.strong(time, 18))),
    ]),
  ),
  part("Prices", "print-prices", "Price list", [380, 269], "menu cost items services", (t) =>
    t.root("Price list", 380, { gap: t.n(14) }, [
      t.strong("From the oven", 30),
      ...(
        [
          ["Country loaf", "Rye and wheat, one kilo", "€6"],
          ["Seeded rolls", "Four in a bag", "€3"],
          ["Apple tart", "By the slice", "€4"],
        ] as const
      ).flatMap(([name, note, price]) => [
        t.rule(),
        t.pair(
          t.col("Item", 0, [t.strong(name, 20), t.text(note, 15, "muted")]),
          t.strong(price, 22),
        ),
      ]),
    ]),
  ),
  part("Dates", "print-event", "Event details", [420, 140], "concert day time place poster", (t) =>
    t.root("Event details", 420, {}, [
      t.row("Event", 24, [
        t.col(
          "Day",
          0,
          [
            t.strong("14", 78, "onAccent", { lineHeight: 1 }),
            t.strong("June", 24, "onAccent", { lineHeight: 1.1 }),
          ],
          {
            ...t.pad(18, 20),
            flexShrink: 0,
            alignItems: "center",
            backgroundColor: t.fill("accent"),
          },
        ),
        t.col("Facts", 8, [
          t.strong("Songs by the water", 26),
          t.text("Doors 19:00, first song 20:00", 17),
          t.text("Grain Dock 4, free entry", 17, "muted"),
        ]),
      ]),
    ]),
  ),
  part("Details", "print-tear-off", "Tear-off strip", [440, 152], "notice phone tabs flyer", (t) =>
    t.root("Tear-off strip", 440, { gap: 0, ...t.line("text", 1) }, [
      t.grid(
        "Tabs",
        8,
        0,
        Array.from({ length: 8 }, (_, i) =>
          t.box(
            `Tab ${i + 1}`,
            {
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: t.n(150),
              ...(i > 0 && {
                borderLeftWidth: t.n(1),
                borderLeftStyle: "dashed",
                borderLeftColor: t.fill("text"),
              }),
            },
            [
              t.col(
                "Words",
                0,
                [
                  t.strong("Piano lessons", 15, "text", { whiteSpace: "nowrap" }),
                  t.text("555 0142", 15, "text", { whiteSpace: "nowrap" }),
                ],
                {
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  width: t.n(130),
                  alignItems: "center",
                  transform: { translateX: "-50%", translateY: "-50%", rotate: -90 },
                },
              ),
            ],
          ),
        ),
      ),
    ]),
  ),
  part("Offers", "print-ticket", "Ticket stub", [440, 180], "entry admission event seat", (t) =>
    t.root("Ticket stub", 440, { position: "relative" }, [
      t.vector(ticket, "100%"),
      t.col(
        "Main part",
        6,
        [
          t.strong("Songs by the water", 28, "onAccent"),
          t.text("14 June, 20:00", 18, "onAccent"),
          t.text("Grain Dock 4", 18, "onAccent"),
        ],
        {
          position: "absolute",
          top: 0,
          left: "6%",
          width: "60%",
          height: "100%",
          justifyContent: "center",
        },
      ),
      t.col(
        "Stub",
        2,
        [t.text("Seat", 16, "onAccent"), t.strong("C12", 34, "onAccent", { lineHeight: 1 })],
        {
          position: "absolute",
          top: 0,
          left: "73%",
          width: "26%",
          height: "100%",
          alignItems: "center",
          justifyContent: "center",
        },
      ),
    ]),
  ),
  part("Details", "print-map", "Map and address", [400, 255], "directions place find route", (t) =>
    t.root("Map and address", 400, { gap: t.n(14) }, [
      t.vector(mapRoute(400, 190), "100%", { ...t.line() }),
      t.pair(
        t.col("Address", 0, [
          t.strong("14 Mill Lane", 20),
          t.text("Behind the old station", 16, "muted"),
        ]),
        t.row("Way", 8, [t.icon("footprints", 22, "accent"), t.strong("6 min", 18)]),
      ),
    ]),
  ),
  part("Lists", "print-programme", "Programme", [380, 171], "schedule times event evening", (t) =>
    t.root(
      "Programme",
      380,
      { gap: t.n(14) },
      (
        [
          ["18:00", "Soup and bread", "In the yard"],
          ["19:00", "Choir of the valley", "Main hall"],
          ["20:30", "Dance until late", "Everywhere"],
        ] as const
      ).map(([time, title, place]) =>
        t.row(
          time,
          20,
          [
            t.strong(time, 22, "text", {
              width: t.n(70),
              flexShrink: 0,
              fontFeatures: { tabular: true },
            }),
            t.col("Words", 0, [t.strong(title, 22), t.text(place, 16, "muted")]),
          ],
          { alignItems: "flex-start" },
        ),
      ),
    ),
  ),
];

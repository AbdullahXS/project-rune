/** Trains: from the question to the ticket, with a drawn carriage and a line of stops. */
import type { NodeSpec } from "@rune/document";
import { type Art, dice, type Ink } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "search", label: "Search", key: "search" },
  { icon: "ticket", label: "Tickets", key: "ticket" },
  { icon: "route", label: "Journey", key: "journey" },
];

/** From and to on one card, joined by the line the train takes. */
const ends = (u: Ui, from: string, to: string, ink: Ink, fill: Ink) => {
  const { s } = u;
  const stop = (label: string, name: string) =>
    s.col(label, 2, [
      s.text(label, { size: 13, ink, weight: 500 }),
      s.text(name, { size: 28, weight: 700, font: "display", ink, lh: 1.05 }),
    ]);
  const line: Art = {
    name: "Line",
    width: 20,
    height: 110,
    parts: [
      { d: "M10 16L10 94", stroke: ink, sw: 3 },
      { oval: [10, 12, 8, 8], fill: ink },
      { oval: [10, 98, 8, 8], fill: ink },
      { oval: [10, 98, 4, 4], fill },
    ],
  };
  return s.row(
    "From and to",
    16,
    [s.vec(line, 20, 110), s.col("Stops", 22, [stop("From", from), stop("To", to)])],
    { alignItems: "center" },
  );
};

const train = (
  u: Ui,
  leaves: string,
  arrives: string,
  note: string,
  price: string,
  best = false,
): NodeSpec => {
  const { s } = u;
  const ink: Ink = best ? s.readable("accent", "onAccent") : "text";
  const quiet: Ink = best ? ink : "muted";
  return s.row(
    `Train ${leaves}`,
    12,
    [
      s.col(
        "Times",
        4,
        [
          s.row("Hours", 8, [
            s.text(leaves, { size: 22, weight: 700, font: "display", ink }),
            s.box("Way", { width: 26, height: 2, backgroundColor: token(ink), flexShrink: 0 }),
            s.text(arrives, { size: 22, weight: 700, font: "display", ink }),
          ]),
          s.text(note, { size: 13, ink: quiet, weight: 500 }),
        ],
        { flexGrow: 1 },
      ),
      u.action(price, "seat", {
        fill: best ? "bg" : "text",
        ink: best ? "text" : "bg",
        height: 44,
        padX: 16,
        radius: 9999,
      }),
    ],
    {
      ...padding(16, 18),
      backgroundColor: token(best ? "accent" : "surface"),
      borderRadius: u.radius,
      flexShrink: 0,
    },
  );
};

/** Rows of two and one, a table in the middle, the taken seats faint. */
function carriage(): Art {
  const roll = dice(12);
  const parts: Art["parts"] = [
    { rect: [0, 0, 300, 470, 40], fill: "surface" },
    { rect: [18, 18, 264, 434, 26], fill: "bg" },
  ];
  for (let row = 0; row < 8; row++)
    for (let seat = 0; seat < 3; seat++) {
      const x = [36, 92, 208][seat] as number;
      const y = 34 + row * 51;
      const mine = row === 3 && seat === 2;
      const free = mine || roll() > 0.45;
      const fill: Ink = mine ? "accent" : free ? "text" : "border";
      parts.push(
        { rect: [x, y, 48, 34, 9], fill },
        { rect: [x + 4, y + (row % 2 ? -5 : 30), 40, 9, 4], fill },
      );
    }
  return { name: "Seats in carriage 6", width: 300, height: 470, parts };
}

/** Bars of different width, as they are printed on tickets. */
function bars(): Art {
  const roll = dice(31);
  const parts: Art["parts"] = [];
  let x = 0;
  while (x < 296) {
    const w = roll() > 0.6 ? 5 : 2;
    parts.push({ rect: [x, 0, w, 60], fill: "text" });
    x += w + (roll() > 0.5 ? 5 : 3);
  }
  return { name: "Ticket code", width: 300, height: 60, parts };
}

export const rail: Screens = {
  search: (u) => {
    const { s } = u;
    const ink = s.readable("accent", "onAccent");
    return u.screen([
      u.statusBar(),
      u.appBar("Where to?", { action: "user-round", actionLabel: "Your account" }),
      u.body([
        s.col("Route", 20, [ends(u, "Ghent", "Trieste", ink, "accent")], {
          ...padding(24, 22),
          backgroundColor: token("accent"),
          borderRadius: u.radius,
          flexShrink: 0,
        }),
        s.row("When and who", 10, [
          u.stat("Leaving", "Fri 5 June", "any time after 17:00"),
          u.stat("Going", "2 people", "and one bicycle"),
        ]),
        u.primary("Show trains", "trains"),
        u.label("You went there before"),
        u.rows([
          { icon: "sunset", title: "Ostend", sub: "38 min, every half hour" },
          { icon: "mountain", title: "Clervaux", sub: "4 h 05, one change" },
        ]),
      ]),
      u.tabBar(TABS, "search"),
    ]);
  },
  trains: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Ghent to Trieste", { back: "search" }),
      u.body(
        [
          u.chips(["Fri 5", "Sat 6", "Sun 7", "Mon 8"]),
          train(u, "17:42", "11:20", "Night train from Brussels, 1 change", "€79", true),
          train(u, "18:12", "13:05", "Night train from Cologne, 2 changes", "€64"),
          train(u, "06:08", "22:47", "By day, over the Brenner, 3 changes", "€112"),
          train(u, "07:38", "23:55", "By day, along the Rhine, 3 changes", "€98"),
          s.text("Prices are for one person with a seat. Bicycles travel for €12.", {
            size: 13,
            ink: "muted",
          }),
        ],
        12,
      ),
      u.tabBar(TABS, "search"),
    ]);
  },
  seat: (u) => {
    const { s } = u;
    const key = (ink: Ink, label: string) =>
      s.row(label, 6, [
        s.box("Colour", {
          width: 14,
          height: 14,
          borderRadius: 4,
          backgroundColor: token(ink),
          flexShrink: 0,
        }),
        s.text(label, { size: 13, weight: 500 }),
      ]);
    return u.screen([
      u.statusBar(),
      u.appBar("Carriage 6", { back: "trains" }),
      u.body(
        [
          s.row("Key", 18, [key("text", "Free"), key("accent", "Yours"), key("border", "Taken")], {
            justifyContent: "center",
            flexShrink: 0,
          }),
          s.col("Plan", 0, [s.vec(carriage(), 300, 470)], { alignItems: "center" }),
        ],
        18,
      ),
      u.footer([
        s.row("Seat", 12, [
          s.col(
            "Chosen",
            0,
            [
              s.text("Seat 43, window", { size: 17, weight: 700, font: "display" }),
              s.text("One seat on its own, lake side in the morning", { size: 13, ink: "muted" }),
            ],
            { flexGrow: 1 },
          ),
        ]),
        u.primary("Take seat 43", "ticket"),
      ]),
    ]);
  },
  ticket: (u) => {
    const { s } = u;
    const pair = (label: string, value: string) =>
      s.col(
        label,
        2,
        [
          s.text(label, { size: 12, ink: "muted", weight: 500 }),
          s.text(value, { size: 18, weight: 700, font: "display" }),
        ],
        { flexGrow: 1 },
      );
    return u.screen([
      u.statusBar(),
      u.appBar("Tonight", { action: "share", actionLabel: "Send the ticket" }),
      u.body(
        [
          s.col(
            "Ticket",
            20,
            [
              ends(u, "Ghent, 17:42", "Trieste, 11:20", "text", "surface"),
              s.divider(),
              s.row(
                "Places",
                12,
                [pair("Train", "Night 12"), pair("Coach", "6"), pair("Seat", "43")],
                {
                  alignItems: "flex-start",
                },
              ),
              s.row(
                "People",
                12,
                [pair("Travelling", "Ada and Joris"), pair("Bicycle", "Hook 2")],
                { alignItems: "flex-start" },
              ),
              s.vec(bars(), "100%", 60),
              s.text("Works without a connection. Show it when somebody asks.", {
                size: 13,
                ink: "muted",
              }),
            ],
            {
              ...padding(24, 22),
              backgroundColor: token("surface"),
              borderRadius: u.radius,
              flexShrink: 0,
            },
          ),
          u.rows([{ icon: "bell", title: "Wake us before Trieste", sub: "20 minutes, quietly" }]),
          u.action("See the journey", "journey", { fill: "text", ink: "bg", height: 50 }),
        ],
        16,
      ),
      u.tabBar(TABS, "ticket"),
    ]);
  },
  journey: (u) => {
    const { s } = u;
    const stops: [string, string, string, "past" | "now" | "next"][] = [
      ["17:42", "Ghent", "Platform 8, left on time", "past"],
      ["19:32", "Brussels", "Change here, 24 minutes, platform 3", "past"],
      ["23:10", "Cologne", "The restaurant car joins", "now"],
      ["06:35", "Innsbruck", "Breakfast is brought", "next"],
      ["08:51", "Villach", "Eleven minutes to stand in the sun", "next"],
      ["11:20", "Trieste", "The sea is on the right", "next"],
    ];
    return u.screen([
      u.statusBar(),
      u.appBar("On the way", { action: "map", actionLabel: "Map" }),
      u.body(
        [
          s.col(
            "Now",
            6,
            [
              s.text("Next stop in 12 minutes", {
                size: 14,
                weight: 600,
                ink: s.readable("accent", "onAccent"),
              }),
              s.text("Cologne", {
                size: 40,
                weight: 700,
                font: "display",
                ink: s.readable("accent", "onAccent"),
                lh: 1,
              }),
            ],
            {
              ...padding(20, 22),
              backgroundColor: token("accent"),
              borderRadius: u.radius,
              flexShrink: 0,
            },
          ),
          s.col(
            "Stops",
            0,
            stops.map(([time, name, note, state], i) => {
              const first = i === 0;
              const last = i === stops.length - 1;
              const dot: Ink = state === "next" ? "border" : "accent";
              return s.row(
                name,
                14,
                [
                  s.text(time, {
                    size: 14,
                    weight: 600,
                    ink: state === "past" ? "muted" : "text",
                    style: { width: 44, flexShrink: 0 },
                  }),
                  s.vec(
                    {
                      name: "Stop",
                      width: 20,
                      height: 68,
                      parts: [
                        {
                          d: `M10 ${first ? 30 : 0}L10 ${last ? 30 : 68}`,
                          stroke: state === "past" ? "accent" : "border",
                          sw: 4,
                        },
                        {
                          oval: [10, 30, state === "now" ? 10 : 7, state === "now" ? 10 : 7],
                          fill: dot,
                        },
                        ...(state === "now"
                          ? [
                              {
                                oval: [10, 30, 4, 4] as [number, number, number, number],
                                fill: "bg" as Ink,
                              },
                            ]
                          : []),
                      ],
                    },
                    20,
                    68,
                  ),
                  s.col("Stop text", 1, [
                    s.text(name, {
                      size: 17,
                      weight: state === "now" ? 700 : 600,
                      font: "display",
                    }),
                    s.text(note, { size: 13, ink: "muted" }),
                  ]),
                ],
                { alignItems: "center", flexShrink: 0 },
              );
            }),
          ),
        ],
        18,
      ),
      u.tabBar(TABS, "journey"),
    ]);
  },
};

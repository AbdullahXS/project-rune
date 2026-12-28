import type { NodeSpec } from "@rune/document";
import { avatar, barChart } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";

const part = partsFor("presentation");

const column = (t: Tools, title: string, lines: string[], strong: boolean) =>
  t.col(
    title,
    12,
    [
      t.strong(title, 24, strong ? "onAccent" : "text"),
      ...lines.map((line) =>
        t.row("Point", 10, [
          t.icon(strong ? "check" : "minus", 20, strong ? "onAccent" : "muted"),
          t.text(line, 17, strong ? "onAccent" : "text"),
        ]),
      ),
    ],
    {
      ...t.pad(24),
      borderRadius: t.n(12),
      backgroundColor: t.fill(strong ? "accent" : "surface"),
    },
  );

const moment = (t: Tools, when: string, what: string, done: boolean): NodeSpec =>
  t.col(when, 12, [
    t.row("Track", 0, [
      t.tile("Point", 18, done ? "accent" : "bg", [], done ? {} : { ...t.line("muted", 3) }),
      t.box("Line", {
        flexGrow: 1,
        height: t.n(3),
        backgroundColor: t.fill(done ? "accent" : "border"),
      }),
    ]),
    t.col("Words", 2, [t.strong(when, 20), t.text(what, 15, "muted")], { paddingRight: t.n(10) }),
  ]);

export const PRESENTATION_PARTS = [
  part("Slides", "deck-agenda", "Agenda", [480, 202], "contents topics plan time", (t) =>
    t.root("Agenda", 480, { gap: t.n(14) }, [
      t.strong("Today", 34),
      ...(
        [
          ["Where we stand", "10 min"],
          ["What we learned", "20 min"],
          ["What comes next", "15 min"],
        ] as const
      ).flatMap(([topic, time]) => [
        t.rule(),
        t.pair(t.text(topic, 22), t.text(time, 17, "muted")),
      ]),
    ]),
  ),
  part("Slides", "deck-opener", "Section opener", [480, 135], "chapter divider title number", (t) =>
    t.root("Section opener", 480, {}, [
      t.row(
        "Opener",
        26,
        [
          t.strong("2", 150, "text", { lineHeight: 0.9 }),
          t.box("Bar", {
            alignSelf: "stretch",
            width: t.n(6),
            flexShrink: 0,
            backgroundColor: t.fill("accent"),
          }),
          t.col("Words", 6, [
            t.strong("What we learned", 38),
            t.text("Six months in twelve shops", 19, "muted"),
          ]),
        ],
        { alignItems: "center" },
      ),
    ]),
  ),
  part(
    "Slides",
    "deck-comparison",
    "Comparison",
    [560, 183],
    "before versus columns options",
    (t) =>
      t.root("Comparison", 560, {}, [
        t.grid("Sides", 2, 14, [
          column(t, "Today", ["Three tools", "Two days of waiting", "Copied by hand"], false),
          column(
            t,
            "With the new plan",
            ["One tool", "Ready the same day", "Filled in once"],
            true,
          ),
        ]),
      ]),
  ),
  part("Slides", "deck-timeline", "Timeline", [560, 81], "roadmap schedule milestones", (t) =>
    t.root("Timeline", 560, {}, [
      t.grid("Moments", 4, 0, [
        moment(t, "March", "First shop", true),
        moment(t, "June", "Ten shops", true),
        moment(t, "October", "New stock room", false),
        moment(t, "January", "Second city", false),
      ]),
    ]),
  ),
  part("Slides", "deck-number", "Number and chart", [520, 154], "figure result growth bars", (t) =>
    t.root("Number and chart", 520, {}, [
      t.grid(
        "Halves",
        2,
        28,
        [
          t.col("Result", 4, [
            t.strong("+38%", 76, "text", { lineHeight: 1, letterSpacing: -0.03 }),
            t.text("more regular guests since we opened on Mondays", 18, "muted"),
          ]),
          t.vector(barChart([12, 14, 13, 18, 22, 26], 5, 320, 200), "100%"),
        ],
        { alignItems: "center" },
      ),
    ]),
  ),
  part("Slides", "deck-team", "Team row", [560, 159], "people portraits names roles", (t) =>
    t.root("Team row", 560, {}, [
      t.grid(
        "People",
        4,
        14,
        (
          [
            ["Ines Moreau", "Design"],
            ["Tomas Berg", "Finance"],
            ["Aiko Mori", "Shops"],
            ["Sam Adeyemi", "Supply"],
          ] as const
        ).map(([name, role], i) =>
          t.col(
            name,
            10,
            [
              t.vector(avatar(i), 104),
              t.col(
                "Words",
                0,
                [
                  t.strong(name, 17, "text", { textAlign: "center" }),
                  t.text(role, 15, "muted", { textAlign: "center" }),
                ],
                { alignItems: "center" },
              ),
            ],
            { alignItems: "center" },
          ),
        ),
      ),
    ]),
  ),
  part("Slides", "deck-process", "Process", [560, 96], "steps arrows flow stages", (t) =>
    t.root("Process", 560, {}, [
      t.grid(
        "Steps",
        3,
        6,
        ["Listen", "Sketch", "Build"].map((label, i) =>
          t.box(
            label,
            {
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              height: t.n(96),
              paddingLeft: t.n(16),
              backgroundColor: t.fill(i === 2 ? "accent" : "surface"),
              clipShape: {
                type: "polygon",
                points: [
                  [0, 0],
                  [86, 0],
                  [100, 50],
                  [86, 100],
                  [0, 100],
                  ...(i ? [[14, 50] as [number, number]] : []),
                ],
              },
            },
            [t.strong(label, 24, i === 2 ? "onAccent" : "text")],
          ),
        ),
      ),
    ]),
  ),
  part("Slides", "deck-quote", "Quote with portrait", [540, 150], "testimonial words person", (t) =>
    t.root("Quote with portrait", 540, {}, [
      t.row("Quote", 28, [
        t.vector(avatar(3), 150),
        t.col("Words", 14, [
          t.strong("“We stopped guessing and started asking.”", 30),
          t.text("Lena Fischer, shop manager", 17, "muted"),
        ]),
      ]),
    ]),
  ),
  part(
    "Notes",
    "deck-source",
    "Source line",
    [420, 29],
    "reference credit data origin",
    (t) =>
      t.root("Source line", 420, { gap: t.n(8) }, [
        t.rule(),
        t.text("Source: our own survey, 1,204 answers, spring 2026", 14, "muted"),
      ]),
    ["document"],
  ),
];

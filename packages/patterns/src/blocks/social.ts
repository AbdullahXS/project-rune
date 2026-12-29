import { type Art, avatar, quoteMarks } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";

const part = partsFor("social");

const longArrow: Art = {
  name: "Long arrow",
  width: 180,
  height: 40,
  parts: [
    {
      d: "M6 20C40 2 66 38 100 20C124 8 142 14 172 20M156 6L174 20L154 32",
      stroke: "accent",
      sw: 5,
    },
  ],
};

const vote = (t: Tools, label: string, share: number, first: boolean) =>
  t.box(
    `Answer ${label}`,
    {
      position: "relative",
      overflow: "hidden",
      borderRadius: t.n(12),
      ...t.line(first ? "accent" : "border", 2),
    },
    [
      t.box("Share", {
        position: "absolute",
        top: 0,
        left: 0,
        width: `${share}%`,
        height: "100%",
        backgroundColor: t.fill(first ? "accent" : "border"),
        opacity: first ? 0.22 : 0.6,
      }),
      t.pair(t.strong(label, 18), t.strong(`${share}%`, 18), {
        position: "relative",
        ...t.pad(12, 16),
      }),
    ],
  );

const cell = (t: Tools, value: string, label: string) =>
  t.col(
    label,
    2,
    [
      t.strong(value, 52, "bg", { lineHeight: 1, fontFeatures: { tabular: true } }),
      t.text(label, 14, "bg"),
    ],
    {
      alignItems: "center",
      ...t.pad(18, 4),
      borderRadius: t.n(12),
      backgroundColor: t.fill("text"),
    },
  );

export const SOCIAL_PARTS = [
  part("Badges", "social-handle", "Handle tag", [250, 62], "account name profile user", (t) =>
    t.root("Handle tag", 250, {}, [
      t.row(
        "Tag",
        12,
        [t.vector(avatar(1), 44), t.strong("@sorrelby.studio", 18, "text", { flexGrow: 1 })],
        {
          ...t.pad(8, 10),
          ...t.line(),
          borderRadius: 9999,
          backgroundColor: t.fill("surface"),
        },
      ),
    ]),
  ),
  part("Prompts", "social-swipe", "Swipe cue", [240, 33], "arrow next carousel slide", (t) =>
    t.root("Swipe cue", 240, {}, [
      t.row("Cue", 14, [t.strong("Swipe", 24), t.vector(longArrow, 150)]),
    ]),
  ),
  part("Prompts", "social-poll", "Poll", [360, 163], "vote question answers", (t) =>
    t.root("Poll", 360, {}, [
      t.strong("Window or aisle?", 28),
      vote(t, "Window", 64, true),
      vote(t, "Aisle", 36, false),
    ]),
  ),
  part("Prompts", "social-question", "Question box", [340, 159], "ask answer story sticker", (t) =>
    t.root(
      "Question box",
      340,
      { gap: 0, ...t.line("text", 2), borderRadius: t.n(18), overflow: "hidden" },
      [
        t.strong("Ask us about bread", 24, "bg", {
          ...t.pad(20, 18),
          textAlign: "center",
          backgroundColor: t.fill("text"),
        }),
        t.box("Answer area", { ...t.pad(18), backgroundColor: t.fill("bg") }, [
          t.text("Type your question", 17, "muted", {
            ...t.pad(14),
            textAlign: "center",
            borderRadius: t.n(10),
            backgroundColor: t.fill("surface"),
          }),
        ]),
      ],
    ),
  ),
  part("Lists", "social-list", "List post", [380, 273], "tips numbered carousel ideas", (t) =>
    t.root("List post", 380, { gap: t.n(14) }, [
      t.strong("Three ways to slow down", 34),
      ...["Walk home the long way", "Cook something old", "Leave the phone in a drawer"].flatMap(
        (line, i) => [
          t.rule("text", 1),
          t.row(`Tip ${i + 1}`, 18, [
            t.strong(String(i + 1), 36, "text", { lineHeight: 1, width: t.n(26), flexShrink: 0 }),
            t.text(line, 19),
          ]),
        ],
      ),
    ]),
  ),
  part("Cards", "social-versus", "This or that", [380, 180], "compare choice versus pick", (t) =>
    t.root("This or that", 380, { position: "relative" }, [
      t.grid("Sides", 2, 0, [
        t.box(
          "This",
          {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: t.n(180),
            paddingRight: t.n(16),
            backgroundColor: t.fill("accent"),
          },
          [t.strong("Sea", 40, "onAccent")],
        ),
        t.box(
          "That",
          {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: t.n(180),
            paddingLeft: t.n(16),
            backgroundColor: t.fill("text"),
          },
          [t.strong("Hills", 40, "bg")],
        ),
      ]),
      t.box(
        "Middle",
        {
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        },
        [t.tile("Or", 54, "bg", [t.strong("or", 20)])],
      ),
    ]),
  ),
  part("Cards", "social-quote", "Quote card", [380, 244], "words testimonial saying", (t) =>
    t.root(
      "Quote card",
      380,
      { ...t.pad(30, 28), gap: t.n(20), borderRadius: t.n(20), backgroundColor: t.fill("surface") },
      [
        t.vector(quoteMarks(), 52),
        t.strong("Buy the good pan once and cook in it for life.", 28),
        t.row("Speaker", 12, [
          t.vector(avatar(0), 44),
          t.col("Name", 0, [t.strong("Ines Moreau", 16), t.text("Cook and writer", 14, "muted")]),
        ]),
      ],
    ),
  ),
  part(
    "Dates",
    "social-countdown",
    "Countdown",
    [360, 147],
    "timer launch days hours",
    (t) =>
      t.root("Countdown", 360, {}, [
        t.strong("Doors open in", 22),
        t.grid("Time left", 3, 10, [
          cell(t, "02", "days"),
          cell(t, "14", "hours"),
          cell(t, "36", "minutes"),
        ]),
      ]),
    ["ads"],
  ),
  part("Headers", "social-story-bar", "Story bar", [360, 56], "progress profile top", (t) =>
    t.root("Story bar", 360, {}, [
      t.grid(
        "Progress",
        5,
        6,
        [1, 2, 3, 4, 5].map((i) =>
          t.box(`Part ${i}`, {
            height: t.n(4),
            borderRadius: 9999,
            backgroundColor: t.fill(i < 3 ? "text" : "border"),
          }),
        ),
      ),
      t.row("Profile", 10, [
        t.vector(avatar(2), 40),
        t.strong("sorrelby.studio", 16, "text", { flexGrow: 1 }),
        t.text("2 h", 14, "muted"),
      ]),
    ]),
  ),
  part("Prompts", "social-save", "Save and share", [340, 64], "like bookmark send action", (t) =>
    t.root("Save and share", 340, {}, [
      t.grid(
        "Actions",
        3,
        12,
        (
          [
            ["heart", "Like it"],
            ["bookmark", "Save it"],
            ["send", "Send it on"],
          ] as const
        ).map(([icon, label]) =>
          t.col(label, 8, [t.icon(icon, 34, "accent"), t.strong(label, 16)], {
            alignItems: "center",
          }),
        ),
      ),
    ]),
  ),
];

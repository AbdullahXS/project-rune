/** Who works when: a week drawn as bars on a line of hours, wishes to swap, and a fair count. */
import type { NodeSpec } from "@rune/document";
import { type Art, avatar, type Ink } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const MENU: TabItem[] = [
  { icon: "calendar", label: "Week", key: "week" },
  { icon: "user-round", label: "Person", key: "person" },
  { icon: "arrow-left-right", label: "Requests", key: "requests" },
  { icon: "scale", label: "Fairness", key: "fairness" },
];
const DAYS = ["Mon 8", "Tue 9", "Wed 10", "Thu 11", "Fri 12", "Sat 13", "Sun 14"];

const frame = (u: Ui, active: string, content: NodeSpec) =>
  u.desktop([u.sidebar("Lapwing", "clock", MENU, active, ["Signe Dahl", "Ward manager"]), content]);
const quiet = (u: Ui, label: string, icon?: string, key?: string) =>
  u.action(label, key, {
    ...(icon && { icon }),
    height: 40,
    size: 14,
    fill: "surface",
    ink: "text",
    line: "border",
  });
const strong = (u: Ui, label: string, icon?: string, key?: string) =>
  u.action(label, key, { ...(icon && { icon }), height: 40, size: 14 });

type Kind = "early" | "late" | "night" | "free" | "open";
const TIMES: Record<Kind, string> = {
  early: "06 – 14",
  late: "13 – 21",
  night: "21 – 07",
  free: "",
  open: "Open",
};

/** One shift: its place in the box says when it is, its colour which kind. */
function shift(u: Ui, kind: Kind, width: number): NodeSpec {
  const { s } = u;
  const fill: Record<Kind, Ink> = {
    early: "pop",
    late: "accent",
    night: "text",
    free: "bg",
    open: "surface",
  };
  const left = { early: 0, late: 0.22, night: 0.4, free: 0, open: 0 }[kind];
  const size = { early: 0.6, late: 0.6, night: 0.6, free: 0, open: 1 }[kind];
  return s.box(
    kind === "free" ? "Day off" : `Shift, ${kind}`,
    {
      position: "relative",
      width,
      height: 52,
      flexShrink: 0,
      borderLeftWidth: 1,
      borderLeftStyle: "solid",
      borderLeftColor: token("border"),
    },
    kind === "free"
      ? []
      : [
          s.row(
            TIMES[kind],
            0,
            [
              s.text(TIMES[kind], {
                size: 12,
                weight: 600,
                nowrap: true,
                ink: kind === "open" ? "text" : s.readable(fill[kind], "onAccent"),
              }),
            ],
            {
              position: "absolute",
              left: Math.round(4 + left * (width - 8)),
              top: 5,
              width: Math.round(size * (width - 8)),
              height: 30,
              justifyContent: "center",
              borderRadius: 6,
              backgroundColor: token(fill[kind]),
              ...(kind === "open" && {
                borderWidth: 1.5,
                borderStyle: "dashed" as const,
                borderColor: token("accent"),
              }),
            },
          ),
        ],
  );
}

const WEEK: [string, string, Kind[]][] = [
  ["Ines Barreto", "Nurse", ["early", "early", "late", "free", "free", "late", "late"]],
  ["Tomasz Zieba", "Nurse", ["night", "night", "night", "free", "free", "free", "early"]],
  ["Hanne Vik", "Nurse", ["late", "late", "free", "early", "early", "free", "free"]],
  ["Kwame Asante", "Nurse", ["free", "free", "night", "night", "night", "free", "free"]],
  ["Lucia Ferro", "Carer", ["early", "free", "early", "early", "late", "early", "free"]],
  ["Björn Aldag", "Carer", ["late", "late", "late", "free", "free", "night", "night"]],
  ["Not taken yet", "Carer", ["free", "free", "free", "late", "open", "free", "open"]],
];

function week(u: Ui): NodeSpec {
  const { s } = u;
  const name = 170;
  const inner = u.width - (u.width < 1280 ? 200 : 240) - 64;
  const day = Math.floor((inner - name - 34) / 7);
  return s.card(
    "Week",
    [
      s.row(
        "Days",
        0,
        [
          s.box("Corner", { width: name, flexShrink: 0 }),
          ...DAYS.map((d, i) =>
            s.text(d, {
              size: 13,
              weight: i === 2 ? 700 : 500,
              ink: i === 2 ? s.readable("surface", "accent") : "muted",
              style: { width: day, flexShrink: 0, paddingLeft: 6 },
            }),
          ),
        ],
        { paddingBottom: 10 },
      ),
      ...WEEK.map(([who, role, days]) =>
        s.row(
          who,
          0,
          [
            s.col(
              "Who",
              0,
              [s.text(who, { size: 14, weight: 600 }), s.text(role, { size: 12, ink: "muted" })],
              { width: name, flexShrink: 0 },
            ),
            ...days.map((kind) => shift(u, kind, day)),
          ],
          {
            ...padding(8, 0),
            borderTopWidth: 1,
            borderTopStyle: "solid",
            borderTopColor: token("border"),
          },
        ),
      ),
    ],
    { ...padding(16), alignItems: "stretch", flexShrink: 0 },
    0,
  );
}

const key = (u: Ui, ink: Ink, label: string) =>
  u.s.row(label, 8, [
    u.s.box("Colour", {
      width: 22,
      height: 12,
      borderRadius: 4,
      backgroundColor: token(ink),
      flexShrink: 0,
    }),
    u.s.text(label, { size: 13, ink: "muted" }),
  ]);

/** Four weeks as small squares, one for each day. */
function month(kinds: string): Art {
  const fill: Record<string, Ink> = { e: "pop", l: "accent", n: "text", ".": "border" };
  return {
    name: "Four weeks",
    width: 7 * 44 - 8,
    height: 4 * 44 - 8,
    parts: [...kinds].map((k, i) => ({
      rect: [(i % 7) * 44, Math.floor(i / 7) * 44, 36, 36, 8] as [
        number,
        number,
        number,
        number,
        number,
      ],
      fill: fill[k] ?? "border",
    })),
  };
}

/** A swap: who gives, who takes, and what the plan says to it. */
function swap(
  u: Ui,
  from: string,
  gives: string,
  to: string,
  takes: string,
  verdict: string,
  ok = true,
) {
  const { s } = u;
  const side = (who: string, what: string) =>
    s.col(
      who,
      2,
      [s.text(who, { size: 15, weight: 700 }), s.text(what, { size: 14, ink: "muted" })],
      { width: 190, flexShrink: 0 },
    );
  return s.card(
    `${from} and ${to}`,
    [
      s.row("Swap", 20, [
        side(from, gives),
        s.icon("arrow-left-right", 22, "accent"),
        side(to, takes),
        s.row(
          "Verdict",
          8,
          [
            s.icon(ok ? "check" : "info", 18, "text"),
            s.text(verdict, { size: 14, style: { flexGrow: 1 } }),
          ],
          { flexGrow: 1, width: 10 },
        ),
        quiet(u, "Decline"),
        strong(u, "Allow"),
      ]),
    ],
    { ...padding(18, 20), alignItems: "stretch", flexShrink: 0 },
    0,
  );
}

const NEXT: readonly [string, string, Ink, string, string][] = [
  ["Thursday 18", "Late", "accent", "13:00 to 21:15", "With Kwame and Ines"],
  ["Friday 19", "Early", "pop", "6:30 to 14:45", "With Björn, two beds more than usual"],
  ["Monday 22", "Night", "text", "21:15 to 6:45", "With Tomasz, first of three"],
  ["Tuesday 23", "Night", "text", "21:15 to 6:45", "With Tomasz and a trainee"],
  ["Wednesday 24", "Night", "text", "21:15 to 6:45", "Alone until 23:00, then with Kwame"],
];

export const rota: Screens = {
  week: (u) => {
    const { s } = u;
    return frame(
      u,
      "week",
      u.main([
        u.topbar("8 to 14 June", "Ward 4, two shifts still open", [
          quiet(u, "Copy last week", "copy"),
          strong(u, "Publish the week", "check"),
        ]),
        week(u),
        s.row(
          "Key",
          22,
          [
            key(u, "pop", "Early"),
            key(u, "accent", "Late"),
            key(u, "text", "Night"),
            s.text("Friday late and Sunday late have nobody. Lucia and Hanne could.", {
              size: 14,
              style: { flexGrow: 1, textAlign: "right" },
            }),
            quiet(u, "Ask both", "send", "requests"),
          ],
          { flexShrink: 0 },
        ),
      ]),
    );
  },
  person: (u) => {
    const { s } = u;
    const fact = (value: string, label: string) =>
      s.col(label, 0, [
        s.text(value, { size: 34, weight: 700, font: "display", lh: 1.1 }),
        s.text(label, { size: 13, ink: "muted" }),
      ]);
    return frame(
      u,
      "person",
      u.main([
        s.row(
          "Head",
          20,
          [
            s.vec(avatar(2), 72, 72),
            s.col(
              "Name",
              2,
              [
                s.heading("Hanne Vik", 1, { size: 32 }),
                s.text("Nurse, 30 hours a week, on ward 4 since 2019", { size: 15, ink: "muted" }),
              ],
              { flexGrow: 1 },
            ),
            quiet(u, "Write to Hanne", "mail"),
          ],
          { flexShrink: 0 },
        ),
        s.row(
          "Two halves",
          20,
          [
            s.card(
              "June",
              [
                s.heading("June", 2, { size: 18 }),
                s.vec(month("e.lle..ll.ee..nnn...ell.ee.."), 432, 240),
                s.row("Key", 18, [
                  key(u, "pop", "Early"),
                  key(u, "accent", "Late"),
                  key(u, "text", "Night"),
                  key(u, "border", "Free"),
                ]),
              ],
              { ...padding(24), width: 480, flexShrink: 0 },
              18,
            ),
            s.col(
              "What to know",
              20,
              [
                s.row("Numbers", 40, [
                  fact("118 h", "planned in June"),
                  fact("3", "nights, one block"),
                  fact("+2.5 h", "ahead of the contract"),
                ]),
                u.label("What Hanne asked for"),
                u.toggle("No late before an early", "Always, the plan refuses it", true),
                u.toggle("Thursdays free after four", "Choir. Kept in 11 of 12 weeks", true),
                u.toggle("At most three nights in a row", "Rule of the ward", true),
              ],
              { flexGrow: 1, width: 10, alignItems: "stretch" },
            ),
          ],
          { alignItems: "flex-start", flexShrink: 0 },
        ),
        s.card(
          "Coming up",
          [
            s.heading("Coming up", 2, { size: 18 }),
            s.col(
              "Shifts",
              0,
              NEXT.map(([day, what, ink, hours, beside]) =>
                s.row(
                  day,
                  20,
                  [
                    s.text(day, { size: 15, weight: 600, style: { width: 130, flexShrink: 0 } }),
                    s.row("Shift", 10, [
                      s.box("Colour", {
                        width: 12,
                        height: 12,
                        borderRadius: 4,
                        backgroundColor: token(ink),
                        flexShrink: 0,
                      }),
                      s.text(what, { size: 15, style: { width: 70 } }),
                    ]),
                    s.text(hours, { size: 15, style: { width: 130, flexShrink: 0 } }),
                    s.text(beside, { size: 15, ink: "muted", style: { flexGrow: 1 } }),
                  ],
                  {
                    alignSelf: "stretch",
                    paddingTop: 14,
                    paddingBottom: 14,
                    borderTopWidth: 1,
                    borderStyle: "solid",
                    borderColor: token("border"),
                  },
                ),
              ),
              { alignSelf: "stretch", alignItems: "stretch" },
            ),
          ],
          { ...padding(24), alignItems: "stretch", flexGrow: 1 },
          14,
        ),
      ]),
    );
  },
  requests: (u) =>
    frame(
      u,
      "requests",
      u.main([
        u.topbar("Would like to swap", "Three people have agreed among themselves, one has not", [
          quiet(u, "Ask for a swap", "plus"),
        ]),
        swap(
          u,
          "Kwame",
          "Wed 10, night",
          "Björn",
          "Sat 13, night",
          "Both keep eleven hours of rest",
        ),
        swap(
          u,
          "Lucia",
          "Sat 13, early",
          "Ines",
          "Mon 15, early",
          "Ines would work seven days",
          false,
        ),
        swap(u, "Tomasz", "Sun 14, early", "Hanne", "Thu 18, late", "Hours stay the same for both"),
        u.label("Days off"),
        u.table(
          "Days off",
          ["Who", "When", "Days", "Who covers", "Answer"],
          [
            ["Ines Barreto", "22 to 26 June", "5", "Kwame, Lucia", "Granted"],
            ["Björn Aldag", "3 July", "1", "Nobody yet", "Waiting"],
            ["Kwame Asante", "6 to 17 July", "10", "Tomasz, Hanne", "Granted"],
            ["Lucia Ferro", "20 July", "1", "Ines", "Granted"],
            ["Hanne Vik", "3 to 14 August", "10", "Tomasz", "Waiting"],
            ["Tomasz Zieba", "17 to 28 August", "10", "Kwame, Hanne", "Granted"],
          ],
        ),
      ]),
    ),
  fairness: (u) => {
    const { s } = u;
    const people: [string, number, number][] = [
      ["Ines", 5, 3],
      ["Tomasz", 9, 2],
      ["Hanne", 3, 3],
      ["Kwame", 8, 2],
      ["Lucia", 0, 5],
      ["Björn", 6, 4],
    ];
    const line = (value: number, ink: Ink) =>
      s.row(
        `${value}`,
        5,
        Array.from({ length: value }, () =>
          s.box("One", {
            width: 26,
            height: 26,
            borderRadius: 9999,
            backgroundColor: token(ink),
            flexShrink: 0,
          }),
        ),
        { minHeight: 26 },
      );
    return frame(
      u,
      "fairness",
      u.main(
        [
          u.topbar("Is it fair?", "Nights and weekends since April, one dot for each", [
            quiet(u, "Download", "download"),
          ]),
          s.heading("Tomasz has had nine nights, Hanne three.", 2, {
            size: 40,
            lh: 1.05,
            style: { width: Math.min(760, u.width * 0.55) },
          }),
          s.card(
            "Dots",
            people.map(([who, nights, weekends], i) =>
              s.row(
                who,
                0,
                [
                  s.text(who, { size: 16, weight: 600, style: { width: 120, flexShrink: 0 } }),
                  s.box("Nights", { flexGrow: 1, width: 10 }, [line(nights, "text")]),
                  s.box("Weekends", { width: 200, flexShrink: 0 }, [line(weekends, "accent")]),
                ],
                {
                  ...padding(20, 0),
                  ...(i > 0 && {
                    borderTopWidth: 1,
                    borderTopStyle: "solid" as const,
                    borderTopColor: token("border"),
                  }),
                },
              ),
            ),
            { ...padding(10, 24), alignItems: "stretch", flexShrink: 0 },
            0,
          ),
          s.row("Key", 22, [
            key(u, "text", "Nights"),
            key(u, "accent", "Weekends"),
            s.text("Lucia has no nights in the contract.", {
              size: 14,
              ink: "muted",
              style: { flexGrow: 1, textAlign: "right" },
            }),
          ]),
        ],
        22,
      ),
    );
  },
};

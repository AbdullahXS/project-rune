import { avatar, barChart, lineChart, rings } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "house", label: "Today", key: "today" },
  { icon: "dumbbell", label: "Workouts", key: "workouts" },
  { icon: "trending-up", label: "Progress", key: "progress" },
  { icon: "user-round", label: "Profile", key: "profile" },
];

/** A large workout card filled with the accent colour. */
const hero = (u: Ui, kicker: string, title: string, note: string) => {
  const { s } = u;
  const on = s.readable("accent", "onAccent");
  return s.col(
    "Workout hero",
    8,
    [
      s.text(kicker, { size: 12, weight: 700, ink: on, upper: true, ls: 0.12 }),
      s.text(title, { size: 30, weight: 700, font: "display", ink: on, lh: 1.05 }),
      s.text(note, { size: 14, ink: on }),
      s.row("Start", 0, [
        u.action("Start session", "session", {
          fill: "bg",
          ink: "text",
          icon: "play",
          height: 44,
          radius: 9999,
        }),
      ]),
    ],
    { ...padding(22), backgroundColor: token("accent"), borderRadius: u.radius + 6, flexShrink: 0 },
  );
};

export const fitness: Screens = {
  today: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Today", { action: "bell", actionLabel: "Notifications" }),
      u.body([
        s.card(
          "Daily rings",
          [
            s.row("Rings", 18, [
              s.vec(rings([82, 64, 45]), 132, 132),
              s.col(
                "Totals",
                10,
                (
                  [
                    ["Move", "492 of 600 kcal", "accent"],
                    ["Train", "32 of 50 min", "pop"],
                    ["Stand", "5 of 11 h", "text"],
                  ] as const
                ).map(([name, value, ink]) =>
                  s.row("Total", 8, [
                    s.box("Key", {
                      width: 8,
                      height: 28,
                      borderRadius: 4,
                      backgroundColor: token(ink),
                      flexShrink: 0,
                    }),
                    s.col("Total text", 0, [
                      s.text(name, { size: 12, ink: "muted", weight: 600 }),
                      s.text(value, { size: 14, weight: 700 }),
                    ]),
                  ]),
                ),
                { flexGrow: 1 },
              ),
            ]),
          ],
          { flexShrink: 0 },
        ),
        hero(u, "Up next", "Lower body strength", "38 minutes · 6 moves · dumbbells"),
        u.label("Plan for the week", "All workouts", "workouts"),
        u.rows([
          { icon: "footprints", title: "Easy run", sub: "Wednesday · 5 km" },
          { icon: "heart-pulse", title: "Mobility", sub: "Friday · 20 min" },
        ]),
      ]),
      u.tabBar(TABS, "today"),
    ]);
  },
  workouts: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Workouts", { action: "search", actionLabel: "Search" }),
      u.body([
        u.chips(["All", "Strength", "Cardio", "Mobility"]),
        hero(u, "Coach pick", "Full body in 25", "No equipment · moderate"),
        u.rows([
          { icon: "dumbbell", title: "Push and pull", sub: "45 min · hard" },
          { icon: "flame", title: "Interval burner", sub: "22 min · hard" },
          { icon: "footprints", title: "Zone two run", sub: "40 min · easy" },
          { icon: "heart-pulse", title: "Hips and back", sub: "18 min · easy" },
        ]),
      ]),
      u.tabBar(TABS, "workouts"),
    ]);
  },
  session: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Goblet squat", { back: "workouts" }),
      u.body(
        [
          s.col(
            "Clock",
            14,
            [
              s.col("Ring", 0, [s.vec(rings([68]), 196, 196)], { alignItems: "center" }),
              s.text("00:38", { size: 64, weight: 700, font: "display", align: "center", lh: 1 }),
              s.text("Set 3 of 4 · 12 reps · 16 kg", { size: 15, ink: "muted", align: "center" }),
            ],
            { alignItems: "stretch", ...padding(12, 0) },
          ),
          s.row("Live numbers", 10, [
            u.stat("Heart rate", "142", "bpm"),
            u.stat("Burned", "214", "kcal"),
          ]),
          u.label("Next move"),
          u.rows([{ icon: "dumbbell", title: "Romanian deadlift", sub: "4 sets · 10 reps" }]),
        ],
        14,
      ),
      u.footer([
        u.primary("Finish set", "progress"),
        u.action("End session", "today", { fill: "none", ink: s.readable("bg", "accent") }),
      ]),
    ]);
  },
  progress: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Progress", { action: "calendar", actionLabel: "Calendar" }),
      u.body([
        u.chips(["Week", "Month", "Year"], 1),
        s.card(
          "Volume",
          [
            s.text("Lifted this month", { size: 13, weight: 600, ink: "muted" }),
            s.text("18,460 kg", { size: 32, weight: 700, font: "display" }),
            s.vec(lineChart([22, 30, 27, 41, 38, 52, 60, 74], 340, 130), "100%", 130),
          ],
          { flexShrink: 0 },
        ),
        s.card(
          "Active minutes",
          [
            s.text("Active minutes", { size: 14, weight: 700 }),
            s.vec(barChart([30, 45, 0, 52, 38, 64, 20], 5), "100%", 90),
          ],
          { flexShrink: 0 },
        ),
        s.row("Records", 10, [
          u.stat("Best squat", "92 kg", "+4 kg"),
          u.stat("Fastest 5 km", "24:10", "-0:38"),
        ]),
      ]),
      u.tabBar(TABS, "progress"),
    ]);
  },
  profile: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Profile", { action: "settings", actionLabel: "Settings" }),
      u.body([
        s.col(
          "Athlete",
          6,
          [
            s.vec(avatar(2), 96, 96),
            s.text("Maya Lindqvist", { size: 20, weight: 700, font: "display" }),
            s.text("Training since March · 112 sessions", { size: 13, ink: "muted" }),
          ],
          { alignItems: "center" },
        ),
        s.row("Streaks", 10, [u.stat("Streak", "9", "days"), u.stat("Trophies", "14", "earned")]),
        u.toggle("Morning reminder", "07:00 on training days", true),
        u.toggle("Share with coach", "Weekly summary", false),
        u.rows([{ icon: "trophy", title: "Achievements", sub: "3 new this month" }]),
      ]),
      u.tabBar(TABS, "profile"),
    ]);
  },
};

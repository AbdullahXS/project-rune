import { avatar, sunWaves } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, Ui } from "./kit.ts";

/** Which of three setup steps the person is on. */
const steps = (u: Ui, current: number) =>
  u.s.row(
    "Steps",
    6,
    [0, 1, 2].map((i) =>
      u.s.box("Step", {
        flexGrow: 1,
        height: 5,
        borderRadius: 9999,
        backgroundColor: token(i <= current ? "accent" : "border"),
      }),
    ),
    { flexShrink: 0 },
  );

const intro = (u: Ui, title: string, note: string) =>
  u.s.col(
    "Intro",
    8,
    [
      u.s.heading(title, 1, { size: 30, lh: 1.1 }),
      u.s.text(note, { size: 15, ink: "muted", lh: 1.5 }),
    ],
    {
      ...padding(8, 0),
      flexShrink: 0,
    },
  );

const quiet = (u: Ui, label: string, key: string) =>
  u.action(label, key, { fill: "none", ink: u.s.readable("bg", "accent") });

export const onboarding: Screens = {
  welcome: (u) =>
    u.screen([
      u.statusBar(),
      u.body([
        u.s.vec(sunWaves(), "100%", 400, { borderRadius: u.radius + 8, overflow: "hidden" }),
        intro(
          u,
          "Keep a week you can actually keep",
          "Tidy plans the small things so the big ones get room.",
        ),
      ]),
      u.footer([
        u.primary("Get started", "create-account"),
        quiet(u, "I already have an account", "sign-in"),
      ]),
    ]),
  "create-account": (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("", { back: "welcome" }),
      u.body(
        [
          steps(u, 0),
          intro(u, "Create your account", "One account for phone, tablet and web."),
          u.input("Name", "Noor Haddad", "user-round"),
          u.input("Email", "noor@example.com", "mail"),
          u.input("Password", "••••••••••", "lock"),
          u.toggle("Weekly summary", "One email on Sunday evening", true),
        ],
        14,
      ),
      u.footer([u.primary("Continue", "interests")]),
    ]),
  interests: (u) => {
    const { s } = u;
    const picks: [string, string, boolean][] = [
      ["dumbbell", "Fitness", true],
      ["book-open", "Reading", true],
      ["utensils", "Cooking", false],
      ["plane", "Travel", false],
      ["headphones", "Music", true],
      ["palette", "Making", false],
    ];
    return u.screen([
      u.statusBar(),
      u.appBar("", { back: "create-account" }),
      u.body([
        steps(u, 1),
        intro(u, "What matters to you?", "Pick three or more. You can change this later."),
        s.grid(
          "Interests",
          2,
          12,
          picks.map(([icon, name, on]) => {
            const fill = on ? "accent" : "surface";
            const ink = s.readable(fill, on ? "onAccent" : "text");
            return s.col(
              "Interest",
              14,
              [s.icon(icon, 28, ink), s.text(name, { size: 16, weight: 700, ink })],
              {
                ...padding(18),
                borderRadius: u.radius,
                backgroundColor: token(fill),
              },
            );
          }),
          { flexShrink: 0 },
        ),
      ]),
      u.footer([u.primary("Finish setup", "settings")]),
    ]);
  },
  "sign-in": (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("", { back: "welcome" }),
      u.body(
        [
          intro(u, "Welcome back", "Sign in to pick up where you left off."),
          u.input("Email", "noor@example.com", "mail"),
          u.input("Password", "••••••••••", "lock"),
          u.s.row("Forgot", 0, [quiet(u, "Forgot password?", "sign-in")], {
            justifyContent: "flex-end",
          }),
          u.secondary("Email me a sign-in link"),
        ],
        14,
      ),
      u.footer([u.primary("Sign in", "settings"), quiet(u, "Create an account", "create-account")]),
    ]),
  settings: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Settings", {
        action: "bell",
        actionLabel: "Notifications",
        actionKey: "notifications",
      }),
      u.body(
        [
          s.row(
            "Account",
            14,
            [
              s.vec(avatar(1), 64, 64),
              s.col("Who", 2, [
                s.text("Noor Haddad", { size: 18, weight: 700 }),
                s.text("noor@example.com", { size: 13, ink: "muted" }),
              ]),
            ],
            {
              ...padding(14),
              borderRadius: u.radius,
              backgroundColor: token("surface"),
              flexShrink: 0,
            },
          ),
          u.toggle("Dark appearance", "Follows the system", false),
          u.toggle("Calendar sync", "Two-way, every 15 minutes", true),
          u.rows([
            { icon: "globe", title: "Language", sub: "English" },
            { icon: "shield-check", title: "Privacy", sub: "Data and permissions" },
            { icon: "credit-card", title: "Subscription", sub: "Free plan" },
          ]),
          u.secondary("Sign out", "welcome"),
        ],
        10,
      ),
    ]);
  },
  notifications: (u) =>
    u.screen([
      u.statusBar(),
      u.appBar("Notifications", { back: "settings" }),
      u.body(
        [
          u.label("Push"),
          u.toggle("Reminders", "When something is due", true),
          u.toggle("Streaks", "Before you lose one", true),
          u.toggle("Shared plans", "When someone edits them", false),
          u.label("Email"),
          u.toggle("Weekly summary", "Sunday at 18:00", true),
          u.toggle("Product news", "A few times a year", false),
          u.label("Quiet hours"),
          u.input("From", "22:00", "moon"),
          u.input("Until", "07:00", "sun"),
        ],
        8,
      ),
    ]),
};

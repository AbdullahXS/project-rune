import { barChart, donut, payCard } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Screens, TabItem, Ui } from "./kit.ts";

const TABS: TabItem[] = [
  { icon: "house", label: "Home", key: "home" },
  { icon: "credit-card", label: "Card", key: "card" },
  { icon: "send", label: "Send", key: "send" },
  { icon: "chart-column", label: "Activity", key: "activity" },
];

const quick = (u: Ui, items: [icon: string, label: string, key: string | undefined][]) =>
  u.s.row(
    "Quick actions",
    8,
    items.map(([icon, label, key]) =>
      u.s.col(
        "Action",
        2,
        [u.roundButton(icon, label, key), u.s.text(label, { size: 12, weight: 600, ink: "muted" })],
        { alignItems: "center", flexGrow: 1 },
      ),
    ),
    { flexShrink: 0 },
  );

export const banking: Screens = {
  home: (u) => {
    const { s } = u;
    const on = s.readable("accent", "onAccent");
    return u.screen([
      u.statusBar(),
      u.appBar("Hello, Noor", {
        action: "bell",
        actionLabel: "Notifications",
        actionKey: "activity",
      }),
      u.body([
        s.col(
          "Balance card",
          8,
          [
            s.text("Everyday balance", { size: 13, weight: 600, ink: on }),
            s.text("€ 4,820.56", { size: 38, weight: 700, font: "display", ink: on }),
            s.row("Change", 6, [
              s.icon("trending-up", 16, on),
              s.text("€ 312 more than last month", { size: 13, ink: on }),
            ]),
          ],
          {
            backgroundColor: token("accent"),
            borderRadius: u.radius + 4,
            ...padding(22),
            flexShrink: 0,
          },
        ),
        quick(u, [
          ["send", "Send", "send"],
          ["download", "Request", "send"],
          ["plus", "Top up", "card"],
          ["landmark", "Bills", "activity"],
        ]),
        u.label("Recent", "See all", "activity"),
        u.rows([
          {
            icon: "shopping-basket",
            title: "Green Grocer",
            sub: "Today, 09:12",
            value: "− €23.40",
          },
          { icon: "coffee", title: "Saucer & Rye", sub: "Yesterday", value: "− €4.80" },
          { icon: "briefcase", title: "Salary, Windlebeck", sub: "1 December", value: "+ €2,950" },
          { icon: "train-front", title: "City transit", sub: "30 November", value: "− €49.00" },
        ]),
      ]),
      u.tabBar(TABS, "home"),
    ]);
  },
  card: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Your card", { back: "home" }),
      u.body([
        s.vec(payCard(), "100%", "auto", { aspectRatio: "343/208" }),
        s.row("Card actions", 10, [
          u.secondary("Freeze card", undefined, { flexGrow: 1 }),
          u.primary("Show details", undefined, { flexGrow: 1 }),
        ]),
        u.label("Controls"),
        s.col(
          "Controls",
          8,
          [
            u.toggle("Online payments", "Allow purchases on the web", true),
            u.toggle("Contactless", "Tap to pay in shops", true),
            u.toggle("Use abroad", "Payments outside the eurozone", false),
          ],
          { alignItems: "stretch" },
        ),
        s.card(
          "Monthly limit",
          [
            s.row("Limit head", 8, [
              s.text("Monthly limit", { size: 14, weight: 600, style: { flexGrow: 1 } }),
              s.text("€ 1,140 of € 2,000", { size: 13, ink: "muted" }),
            ]),
            u.progress(57),
          ],
          { flexShrink: 0 },
        ),
      ]),
      u.tabBar(TABS, "card"),
    ]);
  },
  send: (u) => {
    const { s } = u;
    const people = ["Ana", "Bilal", "Chen", "Dara"];
    return u.screen([
      u.statusBar(),
      u.appBar("Send money", { back: "home" }),
      u.body(
        [
          u.label("Send to"),
          s.row(
            "Recipients",
            8,
            people.map((name, i) =>
              s.col(
                "Person",
                6,
                [
                  s.badge(
                    "user-round",
                    56,
                    i === 0 ? "accent" : "surface",
                    i === 0 ? s.readable("accent", "onAccent", 3) : "accent",
                    9999,
                  ),
                  s.text(name, { size: 13, weight: i === 0 ? 700 : 500 }),
                ],
                { alignItems: "center", flexGrow: 1 },
              ),
            ),
            { flexShrink: 0 },
          ),
          s.col(
            "Amount",
            6,
            [
              s.text("Amount", { size: 13, weight: 600, ink: "muted" }),
              s.text("€ 45.00", { size: 56, weight: 700, font: "display", lh: 1.1 }),
              s.text("Available € 4,820.56", { size: 13, ink: "muted" }),
            ],
            { alignItems: "center", ...padding(20, 0) },
          ),
          u.input("Note", "Dinner on Friday", "pencil"),
          u.input("From", "Everyday account •• 4021", "wallet"),
        ],
        16,
      ),
      u.footer([u.primary("Send € 45.00 to Ana", "activity")]),
    ]);
  },
  activity: (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.appBar("Activity", { action: "search", actionLabel: "Search" }),
      u.body([
        u.chips(["December", "November", "October"]),
        s.card(
          "Spending",
          [
            s.text("Spent this month", { size: 13, weight: 600, ink: "muted" }),
            s.text("€ 1,284.20", { size: 30, weight: 700, font: "display" }),
            s.vec(barChart([42, 68, 35, 90, 54, 76, 48], 3), "100%", 130),
            s.row(
              "Days",
              0,
              ["M", "T", "W", "T", "F", "S", "S"].map((d) =>
                s.text(d, { size: 12, ink: "muted", align: "center", style: { flexGrow: 1 } }),
              ),
            ),
          ],
          { flexShrink: 0 },
        ),
        s.card(
          "Categories",
          [
            s.row("Split", 16, [
              s.vec(donut([46, 31, 23]), 92, 92),
              s.col(
                "Legend",
                8,
                (
                  [
                    ["Home", "46%", "accent"],
                    ["Food", "31%", "pop"],
                    ["Travel", "23%", "text"],
                  ] as const
                ).map(([name, share, ink]) =>
                  s.row("Legend row", 8, [
                    s.box("Key", {
                      width: 10,
                      height: 10,
                      borderRadius: 3,
                      backgroundColor: token(ink),
                      flexShrink: 0,
                    }),
                    s.text(name, { size: 14, style: { flexGrow: 1 } }),
                    s.text(share, { size: 14, weight: 700 }),
                  ]),
                ),
                { flexGrow: 1, alignItems: "stretch" },
              ),
            ]),
          ],
          { flexShrink: 0 },
        ),
      ]),
      u.tabBar(TABS, "activity"),
    ]);
  },
  "sign-in": (u) => {
    const { s } = u;
    return u.screen([
      u.statusBar(),
      u.body([
        s.col(
          "Welcome",
          14,
          [
            s.badge("shield-check", 72, "accent", s.readable("accent", "onAccent", 3)),
            s.heading("Money that stays in view", 1, { size: 34, lh: 1.1 }),
            s.text("Sign in to Tillmark to see your balance, cards and spending.", {
              size: 15,
              ink: "muted",
            }),
          ],
          { paddingTop: 40, paddingBottom: 12, alignItems: "flex-start" },
        ),
        u.input("Email", "noor@example.com", "mail"),
        u.input("Passcode", "••••••", "lock"),
      ]),
      u.footer([
        u.primary("Sign in", "home"),
        u.action("Open a new account", "home", { fill: "none", ink: s.readable("bg", "accent") }),
      ]),
    ]);
  },
};

import { avatar, bowl, burst, codeWindow, concentric, dots, produce } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

/** Numbered slide of the tip carousel. */
const tip = (g: Gfx, number: string, heading: string, body: string, points: [string, string][]) => {
  const { W, H, u, s } = g;
  const m = u * 8;
  return [
    g.stack(
      { x: m, y: m, w: W - m * 2 },
      [
        g.text(number, {
          size: u * 22,
          weight: 700,
          font: "display",
          lh: 0.9,
          ink: s.readable("bg", "accent", 3),
        }),
        g.title(heading, { size: u * 8, lh: 1.05 }),
        g.text(body, { size: u * 3.4, ink: "muted", lh: 1.45 }),
      ],
      { gap: u * 3, name: "Tip" },
    ),
    g.stack(
      { x: m, y: H - m - u * 30, w: W - m * 2, h: u * 30 },
      points.map(([icon, text]) =>
        s.row(
          "Point",
          Math.round(u * 3),
          [
            s.badge(icon, Math.round(u * 8), "surface", "accent"),
            g.text(text, { size: u * 3.2, weight: 600, style: { flexGrow: 1 } }),
          ],
          { alignSelf: "stretch" },
        ),
      ),
      { gap: u * 3, justify: "flex-end", name: "Points" },
    ),
  ];
};

export const tips: Design = {
  cover: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    return [
      g.art(produce(), { x: W - u * 62, y: H - u * 58, w: u * 58, h: u * 58 }),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          g.tag("Kitchen notes", u * 2.6),
          g.title("Cook once, eat well all week", {
            size: g.fit("Cook once,", W - m * 2, u * 13, 0.55),
          }),
        ],
        { gap: u * 4, name: "Cover title" },
      ),
      g.stack(
        { x: m, y: H - u * 24, w: W * 0.36, h: u * 16 },
        [
          g.text("Two habits that save an hour a day.", { size: u * 3.2, ink: "muted", lh: 1.35 }),
          s.button("Swipe", {
            icon: "arrow-right",
            side: "end",
            height: Math.round(u * 8),
            size: Math.round(u * 3),
            radius: 9999,
          }),
        ],
        { justify: "flex-end", gap: u * 3, name: "Swipe on" },
      ),
    ];
  },
  "tip-one": (g) =>
    tip(
      g,
      "01",
      "Start with one big tray",
      "Roast a full tray of vegetables on Sunday. It becomes lunches, soups and sides.",
      [
        ["flame", "220°C for 30 minutes"],
        ["package", "Keeps four days, covered"],
      ],
    ),
  "tip-two": (g) =>
    tip(
      g,
      "02",
      "Make the sauce twice",
      "A jar of herb dressing turns plain grains into a meal you look forward to.",
      [
        ["leaf", "Parsley, lemon, oil, salt"],
        ["clock", "Five minutes, no cooking"],
      ],
    ),
};

export const thumbCode: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    return [
      g.art(
        concentric(600, 4),
        { x: W * 0.5, y: -u * 30, w: u * 110, h: u * 110 },
        { opacity: 0.16 },
      ),
      g.art(
        codeWindow(),
        { x: W * 0.54, y: H * 0.18, w: W * 0.42, h: W * 0.42 * 0.69 },
        { transform: { rotate: 4 } },
      ),
      g.stack(
        { x: m, y: u * 9, w: W * 0.5, h: H - u * 18 },
        [
          g.tag("Full tutorial", u * 4),
          g.title("Build it in one hour", {
            size: g.fitLine("Build it", W * 0.52, u * 18, 0.82),
            upper: true,
            lh: 1,
          }),
          g.text("A working app, from empty folder to live", {
            size: u * 4.6,
            weight: 700,
            ink: s.readable("bg", "accent", 3),
          }),
        ],
        { justify: "space-between", name: "Promise" },
      ),
    ];
  },
};

export const thumbTalk: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const on = s.readable("text", "bg");
    return [
      g.block("text", { x: W * 0.6, y: 0, w: W * 0.4, h: H }),
      g.art(burst(400, 24), { x: W * 0.6 - u * 2, y: H * 0.06, w: u * 76, h: u * 76 }),
      g.art(avatar(3), { x: W * 0.6 + u * 3, y: H * 0.13, w: u * 66, h: u * 66 }),
      g.stack(
        { x: W * 0.6, y: H - u * 23, w: W * 0.4, h: u * 23 },
        [
          g.text("Rosa Delgado", { size: u * 5.4, weight: 700, ink: on, align: "center" }),
          g.text("Bakery owner", { size: u * 3.6, ink: on, align: "center" }),
        ],
        {
          align: "center",
          justify: "center",
          gap: u,
          name: "Guest",
          style: { backgroundColor: token("text") },
        },
      ),
      g.stack(
        { x: m, y: u * 8, w: W * 0.53, h: H - u * 16 },
        [
          g.text("Small shop talk · 14", { size: u * 4.2, weight: 700, upper: true, ls: 0.14 }),
          g.title("“We nearly closed”", {
            size: g.fit("closed”", W * 0.52, u * 24, 0.76),
            upper: true,
            lh: 0.95,
          }),
          g.text("How one bakery came back in a year", { size: u * 4.8, weight: 700 }),
        ],
        { justify: "space-between", name: "Line" },
      ),
    ];
  },
};

export const pinRecipe: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const facts: [string, string][] = [
      ["clock", "25 min"],
      ["users", "Serves 2"],
      ["leaf", "Vegan"],
    ];
    return [
      g.art(
        dots(9, 3, 24, "accent"),
        { x: W - u * 27, y: u * 3.4, w: u * 20, h: u * 6.7 },
        { opacity: 0.4 },
      ),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          g.text("Weeknight bowl", {
            size: u * 3.4,
            weight: 700,
            upper: true,
            ls: 0.18,
            ink: s.readable("bg", "accent"),
          }),
          g.title("Charred corn and lime rice", {
            size: g.fit("Charred corn", W - m * 2, u * 11, 0.55),
            lh: 1.02,
          }),
        ],
        { gap: u * 2.4, name: "Recipe title" },
      ),
      g.art(bowl(), { x: W * 0.22, y: H * 0.25, w: W * 0.56, h: W * 0.56 }),
      g.stack(
        { x: m, y: H * 0.64, w: W - m * 2, h: H * 0.36 - m },
        [
          s.row(
            "Facts",
            Math.round(u * 4),
            facts.map(([icon, label]) =>
              s.row("Fact", Math.round(u * 1.4), [
                s.icon(icon, Math.round(u * 4), "accent"),
                g.text(label, { size: u * 3.2, weight: 700, nowrap: true }),
              ]),
            ),
            { justifyContent: "space-between", alignSelf: "stretch" },
          ),
          ...[
            "Cook the rice with a strip of lime peel.",
            "Char the corn until it pops and blackens.",
            "Toss with chilli, herbs and lime juice.",
          ].map((step, i) =>
            s.row(
              "Method step",
              Math.round(u * 3),
              [
                s.row(
                  "Number",
                  0,
                  [
                    g.text(String(i + 1), {
                      size: u * 3,
                      weight: 700,
                      ink: s.readable("accent", "onAccent"),
                    }),
                  ],
                  {
                    justifyContent: "center",
                    width: Math.round(u * 7),
                    height: Math.round(u * 7),
                    flexShrink: 0,
                    borderRadius: 9999,
                    backgroundColor: token("accent"),
                  },
                ),
                g.text(step, { size: u * 3.3, lh: 1.35, style: { flexGrow: 1 } }),
              ],
              { alignSelf: "stretch" },
            ),
          ),
        ],
        { justify: "space-between", name: "Method", style: { ...padding(0) } },
      ),
    ];
  },
};

/** Social media, second shelf: store pictures, an infographic, a podcast, a recipe, a record, a bookshop. */
import type { NodeSpec } from "@rune/document";
import { type Art, at, type Ink, type Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { drawn, f, on } from "./decks-talks.ts";
import type { Design, Gfx } from "./kit.ts";
import { edge } from "./letter-kit.ts";

// ── pictures for an app store ─────────────────────────────────────────────────

/** A phone without a maker, with a screen that is made of real parts. `u` is a hundredth of its width. */
const phone = (
  g: Gfx,
  x: number,
  y: number,
  w: number,
  screen: (u: number, w: number, h: number) => NodeSpec[],
  ink: Ink = "bg",
): NodeSpec => {
  const { s } = g;
  const h = w * 2.08;
  const b = w * 0.028;
  return s.box(
    "Phone",
    {
      ...g.place({ x, y, w, h }),
      backgroundColor: token("text"),
      borderRadius: Math.round(w * 0.15),
      overflow: "hidden",
      boxShadow: [
        {
          x: 0,
          y: Math.round(w * 0.06),
          blur: Math.round(w * 0.14),
          spread: 0,
          color: "#00000040",
        },
      ],
    },
    [
      s.box(
        "Screen",
        {
          ...g.place({ x: b, y: b, w: w - b * 2, h: h - b * 2 }),
          backgroundColor: token(ink),
          borderRadius: Math.round(w * 0.125),
          overflow: "hidden",
        },
        screen(w / 100, w - b * 2, h - b * 2),
      ),
    ],
  );
};
/** Height of the sea over a day, with the point where we are now. */
const tide = (w: number, h: number, ink: Ink, now = 0.4): Art => {
  const y = (t: number) => h * (0.5 - 0.36 * Math.sin(t * Math.PI * 4 - 0.5));
  let d = "";
  for (let i = 0; i <= 60; i++) d += `${i ? "L" : "M"}${f((i / 60) * w)} ${f(y(i / 60))}`;
  return drawn("Tide", w, h, [
    { d: `${d}L${f(w)} ${f(h)}L0 ${f(h)}Z`, fill: ink, opacity: 0.25 },
    { d, stroke: ink, sw: w * 0.014 },
    { d: `M${f(now * w)} ${f(y(now))}L${f(now * w)} ${f(h)}`, stroke: "pop", sw: w * 0.008 },
    { oval: [now * w, y(now), w * 0.032, w * 0.032], fill: "pop" },
  ]);
};
const shot = (
  g: Gfx,
  ground: Ink,
  lines: string[],
  place: "top" | "bottom",
  inner: (words: Ink) => NodeSpec[],
) => {
  const { W, H } = g;
  const ink = g.s.readable(ground);
  const m = W * 0.08;
  return on(g, ground, [
    ...inner(ink),
    g.lines(
      lines,
      { x: m, y: place === "top" ? m * 1.3 : H * 0.78, w: W - m * 2, h: H * 0.17 },
      {
        weight: 600,
        lh: 1.02,
        ls: -0.035,
        ink,
        max: W * 0.13,
        to: place === "bottom" ? "middle" : "top",
      },
    ),
  ]);
};
export const storePictures: Design = {
  today: (g) => {
    const { W, H, s } = g;
    const w = W * 0.78;
    return shot(g, "accent", ["When does the", "water come back?"], "top", () => [
      phone(g, (W - w) / 2, H * 0.25, w, (u, sw, sh) => [
        s.box("Sea", {
          ...g.place({ x: 0, y: sh * 0.46, w: sw, h: sh * 0.54 }),
          backgroundColor: token("accent"),
        }),
        g.put("Skarrow Bay", { x: u * 8, y: u * 15, w: sw }, { size: u * 6, weight: 600 }),
        g.put(
          "2 h 14",
          { x: u * 8, y: u * 23, w: sw },
          { size: u * 27, font: "display", weight: 600, lh: 1, ls: -0.05 },
        ),
        g.put(
          "until the path is under water",
          { x: u * 8, y: u * 51, w: sw * 0.9 },
          { size: u * 5.4, ink: "muted" },
        ),
        g.art(tide(sw, sh * 0.15, "accent"), {
          x: 0,
          y: sh * 0.46 - sh * 0.148,
          w: sw,
          h: sh * 0.15,
        }),
      ]),
    ]);
  },
  warn: (g) => {
    const { W, s } = g;
    const w = W * 0.92;
    return shot(g, "pop", ["It tells you", "to turn round"], "bottom", () => [
      phone(g, (W - w) / 2, -w * 0.98, w, (u, sw, sh) => [
        s.box("Night", {
          ...g.place({ x: 0, y: 0, w: sw, h: sh }),
          backgroundColor: token("text"),
        }),
        g.stack(
          { x: u * 6, y: sh - u * 70, w: sw - u * 12, h: u * 58 },
          [
            g.text("Turn round now", { size: u * 8.4, font: "display", weight: 600, lh: 1.1 }),
            g.text("You are 25 minutes from the steps. The sea will be there\u00a0in\u00a030.", {
              size: u * 5,
              lh: 1.4,
              ink: "muted",
            }),
            g.text("Show the way back", {
              size: u * 5,
              weight: 600,
              ink: g.s.readable("bg", "accent"),
            }),
          ],
          {
            justify: "space-between",
            name: "Message",
            style: {
              ...padding(Math.round(u * 6)),
              backgroundColor: token("bg"),
              borderRadius: Math.round(u * 7),
            },
          },
        ),
      ]),
    ]);
  },
  places: (g) => {
    const { W, H, s } = g;
    const w = W * 0.78;
    const list: [string, string, string][] = [
      ["Skarrow Bay", "Falling", "14:52"],
      ["Low Wath", "Falling", "15:04"],
      ["Hollin pier", "Low", "15:20"],
      ["Boulsby", "Rising", "15:31"],
      ["Grimmet", "Rising", "15:44"],
      ["Sandthorpe", "Rising", "16:02"],
      ["Kettle Ness", "Closed", "—"],
    ];
    return shot(g, "bg", ["Every beach,", "even the small ones"], "top", () => [
      phone(
        g,
        (W - w) / 2,
        H * 0.25,
        w,
        (u, sw) => [
          g.put(
            "Near you",
            { x: u * 8, y: u * 17, w: sw },
            { size: u * 10, font: "display", weight: 600, ls: -0.03 },
          ),
          g.stack(
            { x: u * 8, y: u * 33, w: sw - u * 16 },
            list.map(([name, how, when]) =>
              s.row(
                name,
                0,
                [
                  s.col(
                    "Words",
                    u * 0.6,
                    [
                      g.text(name, { size: u * 5.4, weight: 600 }),
                      g.text(how, { size: u * 4.4, ink: "muted" }),
                    ],
                    { flexGrow: 1 },
                  ),
                  g.text(when, { size: u * 5.4, font: "mono" }),
                ],
                {
                  alignSelf: "stretch",
                  paddingTop: Math.round(u * 4),
                  paddingBottom: Math.round(u * 4),
                  ...edge("border", "Bottom", 2),
                },
              ),
            ),
          ),
        ],
        "surface",
      ),
    ]);
  },
  offline: (g) => {
    const { W, H } = g;
    const m = W * 0.08;
    return shot(g, "text", ["No signal?", "No matter."], "top", () => [
      g.art(tide(W, H * 0.34, "accent", 0.62), { x: 0, y: H * 0.42, w: W, h: H * 0.34 }),
      g.block("accent", { x: 0, y: H * 0.7596, w: W, h: H * 0.2404 }),
      g.put(
        "Ten years of tides fit on your phone before you leave the house. Free, without an account, made by the lifeboat crew of Grimmet.",
        { x: m, y: H * 0.8, w: W - m * 2 },
        {
          size: W * 0.052,
          lh: 1.45,
          weight: 500,
          ink: "onAccent",
          style: { backgroundColor: token("accent") },
        },
      ),
    ]);
  },
};

// ── an infographic ────────────────────────────────────────────────────────────

/** A loaf that rises: `k` from flat to round. */
const dough = (k: number, baked = false): Part[] => [
  {
    d: `M-90 0C-96 ${f(-60 * k)} -60 ${f(-104 * k)} 0 ${f(-104 * k)}C60 ${f(-104 * k)} 96 ${f(-60 * k)} 90 0Z`,
    fill: baked ? "accent" : "surface",
  },
  ...(baked
    ? ([
        {
          d: "M-52 -44C-46 -66 -36 -78 -24 -86M-6 -40C0 -66 8 -80 18 -90M38 -34C42 -52 48 -62 56 -70",
          stroke: "surface",
          sw: 7,
        },
      ] as Part[])
    : []),
];
export const loafNight: Design = {
  artwork: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const top = H * 0.23;
    const h = H - top - m * 1.6;
    const steps: [string, string, string, number, boolean][] = [
      ["18:00", "Mix", "Flour, water, salt, and a spoon of last week", 0.35, false],
      ["20:00", "Fold", "Four times, like a letter to somebody dear", 0.5, false],
      ["23:00", "Sleep", "Into the fridge. You too", 0.7, false],
      ["7:00", "Wake", "It is taller now and smells of apples", 1, false],
      ["8:10", "Listen", "When it is done it sings as it cools", 1.05, true],
    ];
    const hours = [18, 20, 23, 31, 32.6];
    // The gaps follow the clock, but no step is squeezed.
    const y = (i: number) => {
      const real = ((hours[i] as number) - 18) / 14.6;
      return top + h * (0.09 + 0.8 * (real * 0.35 + (i / 4) * 0.65));
    };
    const x = W * 0.3;
    const r = Math.min(u * 0.115, h / 1250);
    return on(g, "text", [
      g.lines(
        ["How a loaf", "spends the night"],
        { x: m, y: m, w: W - m * 2, h: top - m * 1.3 },
        { weight: 700, lh: 0.98, ls: -0.035, ink: "bg" },
      ),
      g.block("accent", { x: x - u * 0.4, y: y(0), w: u * 0.8, h: y(4) - y(0) }),
      ...steps.flatMap(([time, name, words, k, baked], i): NodeSpec[] => {
        const size = 210 * r;
        return [
          g.art(drawn(name, 210, 130, [...at(dough(k, baked), 105, 124)]), {
            x: x - size / 2,
            y: y(i) - size * 0.4,
            w: size,
            h: size * 0.62,
          }),
          g.put(
            time,
            { x: m, y: y(i) - u * 1.6, w: x - size / 2 - m },
            { size: u * 2.8, font: "mono", ink: "bg" },
          ),
          g.put(
            name,
            { x: x + size / 2 + u * 3, y: y(i) - u * 5, w: W * 0.4 },
            {
              size: u * 5.6,
              font: "display",
              weight: 700,
              lh: 1.05,
              ink: g.s.readable("text", "pop", 3),
            },
          ),
          g.put(
            words,
            { x: x + size / 2 + u * 3, y: y(i) + u * 1.4, w: W - x - size / 2 - u * 3 - m },
            { size: u * 2.6, lh: 1.35, ink: "bg" },
          ),
        ];
      }),
      g.put(
        "Early Oven, Tuesday bread school",
        { x: m, y: H - m - u * 1, w: W - m * 2 },
        { size: u * 2.2, ink: "bg" },
      ),
    ]);
  },
};

// ── a podcast ─────────────────────────────────────────────────────────────────

export const podcast: Design = {
  artwork: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    // A voice that is also a town at night.
    const n = 23;
    const step = W / n;
    const parts: Part[] = [];
    for (let i = 0; i < n; i++) {
      const v =
        0.14 +
        0.5 * Math.abs(Math.sin(i * 0.83) * Math.cos(i * 0.31 + 0.6)) +
        (i % 5 === 2 ? 0.16 : 0);
      const h = H * Math.min(0.35, v * 0.62);
      parts.push({
        rect: [i * step + step * 0.1, H - h, step * 0.8, h + 10, step * 0.12],
        fill: i % 7 === 3 ? "accent" : "surface",
      });
      for (let r = 0; r * step * 0.62 < h - step; r++)
        if ((i * 5 + r * 3) % 11 === 0)
          parts.push({
            rect: [
              i * step + step * 0.34,
              H - h + step * (0.4 + r * 0.62),
              step * 0.32,
              step * 0.32,
            ],
            fill: "pop",
          });
    }
    return on(g, "bg", [
      g.art(drawn("Voice and town", W, H, parts), { x: 0, y: 0, w: W, h: H }),
      g.lines(
        ["Lamps", "Still On"],
        { x: m, y: m, w: W - m * 2, h: Math.min(H * 0.4, W * 0.52) },
        { weight: 700, lh: 0.88, ls: -0.05 },
      ),
      g.put(
        "Conversations with people\nwho work while you sleep",
        { x: m, y: m + Math.min(H * 0.4, W * 0.52) + u * 3, w: W * 0.6 },
        { size: u * 3.4, lh: 1.35, weight: 500 },
      ),
    ]);
  },
};

// ── a recipe in four pictures ─────────────────────────────────────────────────

export const recipe: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    return [
      g.photo(
        "strawberries",
        { x: 0, y: H * 0.24 + m * 1.6, w: W, h: H * 0.76 - m * 1.6 },
        { y: 40, style: { mixBlendMode: "multiply" } },
      ),
      g.lines(
        ["Strawberries,", "slightly drunk"],
        { x: m, y: m, w: W - m * 2, h: H * 0.24 },
        { weight: 500, lh: 0.95, ls: -0.025 },
      ),
    ];
  },
  shopping: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const item = (much: string, what: string) =>
      s.row(
        what,
        u * 3,
        [
          g.text(much, {
            size: u * 4,
            font: "mono",
            ink: "onAccent",
            style: { width: Math.round(u * 20), flexShrink: 0 },
          }),
          g.text(what, { size: u * 6, font: "display", weight: 500, ink: "onAccent", lh: 1.1 }),
        ],
        { alignSelf: "stretch", flexGrow: 1, ...edge("onAccent", "Top", 2) },
      );
    return on(g, "accent", [
      g.put(
        "For four, or for two and a long evening",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 3.6, ink: "onAccent" },
      ),
      g.stack({ x: m, y: m + u * 12, w: W - m * 2, h: H - m * 2 - u * 12 }, [
        item("500 g", "Strawberries, small"),
        item("1 glass", "Red wine, not the good one"),
        item("2 spoons", "Sugar"),
        item("1 twig", "Basil"),
        item("a turn", "Black pepper, really"),
      ]),
    ]);
  },
  steps: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const step = (n: string, t: string) =>
      s.row(
        t,
        u * 4,
        [
          g.text(n, {
            size: u * 17,
            font: "display",
            weight: 500,
            lh: 0.8,
            ink: g.s.readable("bg", "accent", 3),
            style: { width: Math.round(u * 13), flexShrink: 0 },
          }),
          g.text(t, { size: u * 4.2, lh: 1.4 }),
        ],
        { alignItems: "flex-start" },
      );
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          step(
            "1",
            "Halve the berries. Sugar over them, spoon round once, leave them alone for twenty minutes.",
          ),
          step(
            "2",
            "Boil the wine with the basil until half of it is gone. Let it cool, or you make jam.",
          ),
          step("3", "Wine over berries, pepper over both. Eat outside."),
        ],
        { justify: "space-between" },
      ),
    ];
  },
};

// ── a record ──────────────────────────────────────────────────────────────────

export const record: Design = {
  artwork: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    // The disc lies in the corner, so that the words stand on the sleeve.
    const side = Math.min(W, H);
    const wide = W > H * 1.2;
    const d = side * (wide ? 1.18 : 0.92);
    const cx = wide ? W * 0.77 : W - side * 0.18;
    const cy = wide ? H * 0.5 : H - side * 0.26;
    const parts: Part[] = [{ oval: [300, 300, 300, 300], fill: "text" }];
    for (let r = 286; r > 124; r -= 9)
      parts.push({
        oval: [300, 300, r, r],
        stroke: "muted",
        sw: r % 36 === 34 ? 3.4 : 1.2,
        opacity: 0.6,
      });
    // light lying on the grooves
    parts.push(
      { d: "M300 300L108 70A300 300 0 0 1 196 18Z", fill: "surface", opacity: 0.16 },
      { d: "M300 300L492 530A300 300 0 0 1 404 582Z", fill: "surface", opacity: 0.16 },
    );
    parts.push(
      { oval: [300, 300, 104, 104], fill: "pop" },
      { d: "M196 300A104 104 0 0 1 404 300Z", fill: "accent" },
      { oval: [300, 300, 9, 9], fill: "bg" },
    );
    return on(g, "bg", [
      g.art(drawn("Record", 600, 600, parts), { x: cx - d / 2, y: cy - d / 2, w: d, h: d }),
      g.lines(
        ["Ferrous", "Moon"],
        { x: m, y: m, w: wide ? W * 0.36 : W - m * 2, h: wide ? H * 0.5 : side * 0.26 },
        { weight: 800, lh: 0.86, ls: -0.04, ink: g.s.readable("bg", "accent", 3) },
      ),
      g.stack(
        { x: m, y: H - m - u * 15, w: u * 34, h: u * 15 },
        [
          g.text("The Tin Orchard", { size: u * 3.4, weight: 700 }),
          g.text("Nine songs,\nout on Friday", { size: u * 3, weight: 500, lh: 1.3 }),
        ],
        {
          justify: "flex-end",
          gap: u * 0.6,
          name: "Band",
        },
      ),
    ]);
  },
};

// ── a bookshop ────────────────────────────────────────────────────────────────

export const bookStack: Design = {
  artwork: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const books: [string, Ink, number, number][] = [
      ["The Year of Slow Post", "accent", 0.74, -1],
      ["Salt, a Family", "pop", 0.62, 1.4],
      ["Eleven Kinds of Fog", "text", 0.8, 0],
      ["Aunt Bruna Moves Out", "surface", 0.68, -1.6],
      ["A Short History of Doors", "accent", 0.84, 0.6],
    ];
    const area = H * 0.6;
    const bh = area / books.length;
    const bw = W * (W > H * 1.2 ? 0.62 : 0.92);
    return on(g, "bg", [
      g.lines(
        ["Five we could", "not put down"],
        { x: m, y: m, w: W > H * 1.2 ? W * 0.6 : W - m * 2, h: H * 0.27 },
        { weight: 500, lh: 0.98, ls: -0.025 },
      ),
      ...books.map(([title, ink, share, turn], i) => {
        const w = bw * share;
        const h = bh * 0.97;
        const on2 = g.s.readable(ink);
        return g.strip(
          {
            x:
              (W > H * 1.2 ? W * 0.34 : 0) +
              (W * (W > H * 1.2 ? 0.66 : 1) - w) / 2 +
              ((i * 37) % 7) * u * 0.7 -
              u * 2,
            y: H - area + i * bh,
            w,
            h,
          },
          [
            g.s.box("Band", {
              width: Math.round(u * 1.2),
              height: "100%",
              backgroundColor: token(on2),
              opacity: 0.35,
            }),
            g.text(title, {
              size: Math.min(h * 0.4, (w / title.length) * 1.55),
              font: "display",
              weight: 600,
              ink: on2,
              nowrap: true,
              style: { flexGrow: 1 },
              align: "center",
            }),
            g.s.box("Band", {
              width: Math.round(u * 1.2),
              height: "100%",
              backgroundColor: token(on2),
              opacity: 0.35,
            }),
          ],
          {
            name: title,
            style: {
              ...padding(0, Math.round(u * 3)),
              backgroundColor: token(ink),
              borderRadius: Math.round(u * 0.8),
              transform: { rotate: turn },
            },
          },
        );
      }),
      g.put(
        "Late Reader, March",
        { x: m, y: m + H * 0.285, w: W * 0.5 },
        { size: u * 3, weight: 500 },
      ),
    ]);
  },
};

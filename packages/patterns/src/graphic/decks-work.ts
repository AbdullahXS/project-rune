/** Presentations, second shelf, second half: numbers, a workshop, a thesis and a first week. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Ink, Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { drawn, f, on } from "./decks-talks.ts";
import type { Design, Gfx } from "./kit.ts";
import { edge } from "./letter-kit.ts";

// ── a quarter in numbers ──────────────────────────────────────────────────────

const headline = (g: Gfx, text: string, no: string): NodeSpec[] => {
  const m = g.u * 6;
  return [
    g.put(
      text,
      { x: m, y: m, w: g.W * 0.72 },
      { size: g.u * 5, font: "display", weight: 500, lh: 1.15, ls: -0.02 },
    ),
    g.put(
      no,
      { x: g.W - m - g.u * 12, y: m + g.u, w: g.u * 12 },
      { size: g.u * 2.2, font: "mono", ink: "muted", align: "right" },
    ),
  ];
};
export const quarter: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    // Every working day of the quarter; the closed ones are left out.
    const cols = 13;
    const step = Math.min((W - m * 2) / cols, (H * 0.56) / 5);
    const parts: Part[] = [];
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < 5; r++) {
        const v = 0.28 + 0.72 * Math.abs(Math.sin(c * 0.9 + r * 1.9 + 1));
        const shut = c === 6 && r > 2;
        const s = step * 0.86 * (shut ? 0.1 : v);
        parts.push({
          rect: [c * step + (step - s) / 2, r * step + (step - s) / 2, s, s],
          fill: shut ? "border" : (c * 5 + r) % 11 === 3 ? "accent" : "text",
        });
      }
    return [
      g.art(drawn("Sixty three days", cols * step, 5 * step, parts), {
        x: W - m - cols * step,
        y: m,
        w: cols * step,
        h: 5 * step,
      }),
      g.head(
        "Third quarter",
        { x: m, y: H - m - u * 17, w: W * 0.7 },
        { size: u * 11, weight: 500, lh: 1, ls: -0.04 },
      ),
      g.put(
        "Sixty three working days, drawn by revenue. For the board, 14 October.",
        { x: m, y: H - m - u * 3, w: W * 0.8 },
        { size: u * 2.5, ink: "muted" },
      ),
    ];
  },
  summary: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const row = (what: string, now: string, before: string, change: string, good: boolean) =>
      s.row(
        what,
        0,
        [
          g.text(what, { size: u * 3, style: { width: "34%" } }),
          g.text(now, {
            size: u * 6.4,
            font: "display",
            weight: 500,
            ls: -0.03,
            lh: 1,
            style: { width: "28%" },
          }),
          g.text(before, { size: u * 2.6, font: "mono", ink: "muted", style: { width: "20%" } }),
          g.text(change, {
            size: u * 2.6,
            font: "mono",
            align: "right",
            ink: good ? "text" : g.s.readable("bg", "accent"),
            style: { width: "18%" },
          }),
        ],
        { alignSelf: "stretch", flexGrow: 1, ...edge("border") },
      );
    return [
      ...headline(g, "We sold less and earned more", "2"),
      g.stack({ x: m, y: H * 0.26, w: W - m * 2, h: H * 0.74 - m }, [
        row("Revenue", "€4.18 m", "€4.31 m", "−3.0%", false),
        row("Margin", "38.4%", "33.9%", "+4.5 pt", true),
        row("Orders", "11,206", "12,940", "−13.4%", false),
        row("Returned", "2.1%", "4.8%", "−2.7 pt", true),
        row("Cash", "€1.92 m", "€1.44 m", "+33.3%", true),
      ]),
    ];
  },
  bridge: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const w = W - m * 2;
    const h = H * 0.46;
    const steps: [string, number, number, string][] = [
      ["Q2", 0, 1.46, "1.46"],
      ["Fewer discounts", 1.46, 0.31, "+0.31"],
      ["Freight", 1.77, 0.12, "+0.12"],
      ["Volume", 1.62, 0.27, "−0.27"],
      ["Returns", 1.62, 0.09, "+0.09"],
      ["Q3", 0, 1.61, "1.61"],
    ];
    // Volume pulls down: from 1.89 to 1.62; wages then take 0.10.
    const gw = w / steps.length;
    const y = (v: number) => h - (v / 2) * h;
    const parts = steps.map(
      ([, from, size, label], i): Part => ({
        rect: [i * gw, y(from + size), gw * 0.72, (size / 2) * h],
        fill: label.startsWith("−") ? "accent" : i === 0 || i === steps.length - 1 ? "text" : "pop",
      }),
    );
    return [
      ...headline(g, "Where the gross profit came from, in\u00a0million\u00a0euros", "3"),
      g.art(
        drawn("From quarter to quarter", w, h, [
          ...parts,
          { d: `M0 ${f(h)}L${f(w)} ${f(h)}`, stroke: "text", sw: 2 },
        ]),
        { x: m, y: H * 0.3, w, h },
      ),
      ...steps.map(([label, from, size, value], i) =>
        g.put(
          value,
          { x: m + i * gw, y: H * 0.3 + y(from + size) - u * 4.4, w: gw },
          { size: u * 2.8, font: "mono", name: `${label} value` },
        ),
      ),
      ...steps.map(([label], i) =>
        g.put(label, { x: m + i * gw, y: H * 0.78, w: gw * 0.96 }, { size: u * 2.4, lh: 1.25 }),
      ),
      g.put(
        "Rounded. The missing 0.10 is the wage round of July.",
        { x: m, y: H - m - u * 2, w },
        { size: u * 2.1, ink: "muted" },
      ),
    ];
  },
  risks: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const risk = (name: string, note: string, level: number) =>
      s.col(
        name,
        u * 1.6,
        [
          s.row(
            "Level",
            u * 0.7,
            [1, 2, 3, 4, 5].map((i) =>
              s.box(`Step ${i}`, {
                width: Math.round(u * 4),
                height: Math.round(u * 1.2),
                backgroundColor: token(i <= level ? "accent" : "border"),
              }),
            ),
          ),
          g.text(name, { size: u * 3.8, font: "display", weight: 500, lh: 1.15 }),
          g.text(note, { size: u * 2.4, ink: "muted", lh: 1.5 }),
        ],
        { width: 10, flexGrow: 1 },
      );
    return [
      ...headline(g, "Three things that could still go wrong\u00a0this\u00a0year", "4"),
      g.strip(
        { x: m, y: H * 0.38, w: W - m * 2, h: H * 0.5 },
        [
          risk(
            "One harbour",
            "Four in five containers land in Gdynia. A strike of ten days costs us November.",
            4,
          ),
          risk(
            "Two people",
            "Only Ruta and Paweł can run the old stock system, and one of them retires in March.",
            3,
          ),
          risk(
            "A warm winter",
            "Every degree above the average took six per cent off boots in 2023.",
            2,
          ),
        ],
        { gap: u * 6, align: "flex-start" },
      ),
    ];
  },
  decision: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const box = (label: string, sum: string, note: string, ink: Ink) =>
      s.col(
        label,
        u * 2,
        [
          g.text(label, { size: u * 3, ink: s.readable(ink), weight: 600 }),
          g.text(sum, {
            size: u * 10,
            font: "display",
            weight: 500,
            ls: -0.04,
            lh: 1,
            ink: s.readable(ink),
          }),
          g.text(note, { size: u * 2.5, lh: 1.5, ink: s.readable(ink) }),
        ],
        {
          width: 10,
          flexGrow: 1,
          alignSelf: "stretch",
          justifyContent: "space-between",
          backgroundColor: token(ink),
          ...padding(Math.round(u * 4)),
        },
      );
    return [
      ...headline(g, "We ask the board to choose today", "5"),
      g.strip(
        { x: m, y: H * 0.28, w: W - m * 2, h: H * 0.72 - m },
        [
          box(
            "A second harbour",
            "€260 k",
            "Rent in Klaipėda from January. Pays for itself if Gdynia stops once in four years.",
            "text",
          ),
          box(
            "A new stock system",
            "€410 k",
            "Eleven months of work. Paweł teaches it before he leaves.",
            "accent",
          ),
        ],
        { gap: u * 2, align: "stretch" },
      ),
    ];
  },
};

// ── a workshop ────────────────────────────────────────────────────────────────

const note = (
  g: Gfx,
  text: string,
  x: number,
  y: number,
  size: number,
  ink: Ink,
  turn: number,
): NodeSpec =>
  g.stack(
    { x, y, w: size, h: size },
    [g.text(text, { size: size * 0.115, weight: 500, lh: 1.25, ink: g.s.readable(ink) })],
    {
      name: text,
      style: {
        ...padding(Math.round(size * 0.1)),
        backgroundColor: token(ink),
        transform: { rotate: turn },
        boxShadow: [
          {
            x: 0,
            y: Math.round(size * 0.03),
            blur: Math.round(size * 0.07),
            spread: 0,
            color: "#0000002e",
          },
        ],
      },
    },
  );
export const workshop: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const s = u * 30;
    return on(g, "border", [
      note(g, "What if the first day had no forms at all?", W * 0.6, u * 7, s, "accent", -5),
      note(g, "Who waits for whom, and why?", W * 0.77, H * 0.42, s, "pop", 6),
      note(g, "Ask the people at the desk", W * 0.53, H * 0.56, s, "surface", 3),
      g.lines(
        ["Fix the", "first day"],
        { x: m, y: m, w: W * 0.48, h: H * 0.5 },
        { weight: 800, lh: 0.95, ls: -0.035 },
      ),
      g.put(
        "Workshop, 9:30 to 12:30\nBring a pen, leave the laptop",
        { x: m, y: H - m - u * 8.4, w: W * 0.4 },
        { size: u * 2.8, weight: 500, lh: 1.45 },
      ),
    ]);
  },
  timetable: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const plan: [string, string, number, Ink][] = [
      ["9:30", "Hello, and why we are here", 15, "surface"],
      ["9:45", "Walk the first day, on the floor", 45, "accent"],
      ["10:30", "Coffee, windows open", 15, "surface"],
      ["10:45", "Groups of three, one problem each", 60, "pop"],
      ["11:45", "Show, do not tell", 45, "text"],
    ];
    const h = H - m * 2 - u * 16;
    return [
      g.head(
        "Three hours, by height",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 8, weight: 800, lh: 1, ls: -0.035 },
      ),
      g.stack(
        { x: m, y: m + u * 16, w: W - m * 2, h },
        plan.map(([time, what, min, ink]) =>
          s.row(
            what,
            u * 4,
            [
              g.text(time, {
                size: u * 2.8,
                font: "mono",
                ink: s.readable(ink),
                style: { width: Math.round(u * 14) },
              }),
              g.text(what, {
                size: u * 3.4,
                weight: 600,
                ink: s.readable(ink),
                style: { flexGrow: 1 },
                lh: 1.15,
              }),
              g.text(`${min} min`, { size: u * 2.6, ink: s.readable(ink) }),
            ],
            {
              alignSelf: "stretch",
              height: Math.round((h * min) / 180) - 3,
              backgroundColor: token(ink),
              ...padding(0, Math.round(u * 3)),
            },
          ),
        ),
        { gap: 3 },
      ),
    ];
  },
  exercise: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const steps = ["Doorbell", "Badge", "Desk", "Laptop", "Lunch", "Boss", "Home"];
    const w = W - m * 2;
    const h = H * 0.42;
    const mood = [0.35, 0.72, 0.42, 0.9, 0.2, 0.55, 0.3];
    const pt = (i: number) =>
      [(w / (steps.length - 1)) * i * 0.94 + w * 0.03, (mood[i] as number) * h] as const;
    let d = "";
    mood.forEach((_, i) => {
      const [x, y] = pt(i);
      if (!i) d += `M${f(x)} ${f(y)}`;
      else {
        const [px, py] = pt(i - 1);
        d += `C${f(px + (x - px) / 2)} ${f(py)} ${f(px + (x - px) / 2)} ${f(y)} ${f(x)} ${f(y)}`;
      }
    });
    return [
      g.head(
        "Draw your own first day as a line",
        { x: m, y: m, w: w * 0.9 },
        { size: u * 7.4, weight: 800, lh: 1, ls: -0.035 },
      ),
      g.put(
        "Up is good, down is lost in a corridor. Seven minutes, alone, then swap with somebody.",
        { x: m, y: m + u * 10, w: w * 0.8 },
        { size: u * 2.7, ink: "muted", lh: 1.4 },
      ),
      g.art(
        drawn("Mood of a day", w, h, [
          { d: `M0 ${f(h / 2)}L${f(w)} ${f(h / 2)}`, stroke: "border", sw: 3 },
          { d, stroke: "accent", sw: u * 1.1 },
          ...mood.map(
            (_, i): Part => ({ oval: [pt(i)[0], pt(i)[1], u * 1.5, u * 1.5], fill: "text" }),
          ),
        ]),
        { x: m, y: H * 0.38, w, h },
      ),
      ...steps.map((t, i) =>
        g.put(
          t,
          { x: m + pt(i)[0] - u * 10, y: H - m - u * 5, w: u * 20 },
          { size: u * 2.6, weight: 600, align: "center" },
        ),
      ),
    ];
  },
  wall: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const ideas: [string, Ink][] = [
      ["A person at the door who knows your name", "accent"],
      ["Laptop ready the evening before", "pop"],
      ["Lunch is booked, and not with the boss", "surface"],
      ["One page instead of eleven", "pop"],
      ["A map with the good toilet", "accent"],
      ["Go home at three", "surface"],
      ["Somebody asks on Thursday how it was", "surface"],
      ["Keys in an envelope", "accent"],
    ];
    const cols = 4;
    const s = Math.min((W - m * 2 - u * 6) / cols, (H * 0.74 - m) / 2 - u * 2);
    return on(g, "border", [
      g.head(
        "What the wall said",
        { x: m, y: m * 0.8, w: W - m * 2 },
        { size: u * 7, weight: 800, lh: 1, ls: -0.035 },
      ),
      ...ideas.map(([t, ink], i) =>
        note(
          g,
          t,
          m + (i % cols) * ((W - m * 2 - s) / (cols - 1)),
          H * 0.21 + Math.floor(i / cols) * (s + u * 3),
          s,
          ink,
          [-2, 1.5, -1, 2.4, 1, -2.2, 2, -1.4][i] as number,
        ),
      ),
    ]);
  },
  next: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const who = (what: string, name: string, day: string) =>
      s.row(
        what,
        u * 3,
        [
          s.box("Box to tick", {
            width: Math.round(u * 5),
            height: Math.round(u * 5),
            flexShrink: 0,
            borderWidth: Math.max(2, Math.round(u * 0.5)),
            borderStyle: "solid",
            borderColor: token("onAccent"),
          }),
          g.text(what, {
            size: u * 4,
            weight: 600,
            ink: "onAccent",
            lh: 1.2,
            style: { flexGrow: 1 },
          }),
          g.text(name, { size: u * 3, ink: "onAccent", style: { width: Math.round(u * 16) } }),
          g.text(day, {
            size: u * 3,
            font: "mono",
            ink: "onAccent",
            align: "right",
            style: { width: Math.round(u * 16) },
          }),
        ],
        { alignSelf: "stretch" },
      );
    return on(g, "accent", [
      g.head(
        "By Friday",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 14, weight: 800, lh: 1, ls: -0.045, ink: "onAccent" },
      ),
      g.stack(
        { x: m, y: H * 0.42, w: W - m * 2, h: H * 0.58 - m },
        [
          who("One page instead of eleven", "Leyla", "Wed"),
          who("Keys and badge in an envelope", "Jonas", "Thu"),
          who("Ask the last five who started", "Imke, Dov", "Thu"),
          who("Book Monday’s lunch", "Whoever reads this", "Fri"),
        ],
        { justify: "space-between" },
      ),
    ]);
  },
};

// ── a thesis ──────────────────────────────────────────────────────────────────

export const thesis: Design = {
  title: (g) => {
    const { W, H, u } = g;
    const m = u * 8;
    // Two songs of a blackbird as lines of pitch.
    const song = (seed: number, y: number): Part[] =>
      Array.from({ length: 22 }, (_, i): Part => {
        const x = i * (W / 21);
        const a = Math.sin(i * 1.3 + seed) * u * 5 + Math.sin(i * 0.47 * seed) * u * 4;
        const l = u * (2 + 3 * Math.abs(Math.sin(i * 2.1 + seed)));
        return {
          d: `M${f(x)} ${f(y + a)}q${f(l / 2)} ${f(-u * 3 * Math.cos(i + seed))} ${f(l)} 0`,
          stroke: seed === 1 ? "text" : "accent",
          sw: u * 0.55,
        };
      });
    return [
      g.art(drawn("Two songs", W, u * 44, [...song(1, u * 12), ...song(2.4, u * 32)]), {
        x: 0,
        y: u * 4,
        w: W,
        h: u * 44,
      }),
      g.head(
        "Do blackbirds sing higher beside a road?",
        { x: m, y: H - m - u * 29, w: W * 0.74 },
        { size: u * 8.4, weight: 500, lh: 1.05, ls: -0.015 },
      ),
      g.put(
        "Ingrid Vasquez-Holm\nMaster’s thesis in behavioural ecology, supervised by Prof. Adaeze Lund",
        { x: m, y: H - m - u * 7, w: W * 0.8 },
        { size: u * 2.5, lh: 1.5, ink: "muted" },
      ),
    ];
  },
  question: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const item = (label: string, text: string) =>
      s.row(
        label,
        u * 4,
        [
          g.text(label, {
            size: u * 2.6,
            weight: 700,
            ink: g.s.readable("bg", "accent"),
            style: { width: Math.round(W * 0.16), flexShrink: 0 },
          }),
          g.text(text, { size: u * 3.2, lh: 1.45 }),
        ],
        { alignItems: "flex-start", paddingTop: Math.round(u * 2.6), ...edge("border") },
      );
    return [
      g.head(
        "If low notes drown in traffic, a bird can leave, wait or go up",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 6.2, weight: 500, lh: 1.12, ls: -0.01 },
      ),
      g.stack(
        { x: m, y: H * 0.42, w: W - m * 2, h: H * 0.58 - m },
        [
          item("Known", "Great tits in cities sing about a tenth higher than great tits in woods."),
          item("Unknown", "Whether single birds change their song within one morning."),
          item("Expected", "The lowest note rises with the noise of the last ten minutes."),
        ],
        { align: "stretch", justify: "space-between" },
      ),
    ];
  },
  method: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const w = W * 0.4;
    const h = H - m * 2;
    const spots = [
      [0.2, 0.18],
      [0.36, 0.3],
      [0.3, 0.52],
      [0.56, 0.2],
      [0.7, 0.4],
      [0.62, 0.62],
      [0.82, 0.7],
      [0.24, 0.78],
      [0.48, 0.84],
    ];
    const fact = (v: string, t: string) =>
      s.col(t, u * 0.6, [
        g.text(v, { size: u * 7, font: "display", weight: 500, lh: 1 }),
        g.text(t, { size: u * 2.5, ink: "muted", lh: 1.4 }),
      ]);
    return [
      g.art(
        drawn("Study site", w, h, [
          { rect: [0, 0, w, h], fill: "surface" },
          {
            d: `M${f(w * 0.94)} 0C${f(w * 0.5)} ${f(h * 0.34)} ${f(w * 0.9)} ${f(h * 0.5)} ${f(w * 0.36)} ${f(h)}`,
            stroke: "border",
            sw: w * 0.12,
          },
          {
            d: `M${f(w * 0.94)} 0C${f(w * 0.5)} ${f(h * 0.34)} ${f(w * 0.9)} ${f(h * 0.5)} ${f(w * 0.36)} ${f(h)}`,
            stroke: "bg",
            sw: 3,
          },
          ...spots.flatMap(([x, y], i): Part[] => [
            {
              oval: [(x as number) * w, (y as number) * h, u * 3.4, u * 3.4],
              stroke: "accent",
              sw: 2,
            },
            {
              oval: [(x as number) * w, (y as number) * h, u * 1.2, u * 1.2],
              fill: i % 3 ? "accent" : "text",
            },
          ]),
        ]),
        { x: W - m - w, y: m, w, h },
      ),
      g.head(
        "Nine birds, nine posts, one\u00a0road",
        { x: m, y: m, w: W * 0.42 },
        { size: u * 6.2, weight: 500, lh: 1.1, ls: -0.01 },
      ),
      g.stack(
        { x: m, y: H * 0.42, w: W * 0.4, h: H * 0.58 - m },
        [
          fact("41", "mornings between March and June"),
          fact("6,318", "songs, each at least two seconds"),
          fact("38–71 dB", "beside the post, every ten minutes"),
        ],
        { justify: "space-between" },
      ),
    ];
  },
  result: (g) => {
    const { W, H, u } = g;
    const m = u * 8;
    const w = W * 0.56;
    const h = H * 0.56;
    const pts = [
      [0.08, 0.2, 0.06],
      [0.2, 0.26, 0.05],
      [0.31, 0.24, 0.07],
      [0.42, 0.38, 0.05],
      [0.55, 0.46, 0.06],
      [0.66, 0.5, 0.08],
      [0.78, 0.66, 0.06],
      [0.9, 0.71, 0.09],
    ] as const;
    return [
      g.head(
        "They do, and within ten minutes",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 6.2, weight: 500, lh: 1.1, ls: -0.01 },
      ),
      g.art(
        drawn("Lowest note against noise", w, h, [
          {
            d: `M${f(w * 0.04)} ${f(h * 0.88)}L${f(w * 0.96)} ${f(h * 0.2)}L${f(w * 0.96)} ${f(h * 0.34)}L${f(w * 0.04)} ${f(h * 0.76)}Z`,
            fill: "accent",
            opacity: 0.16,
          },
          {
            d: `M${f(w * 0.04)} ${f(h * 0.83)}L${f(w * 0.96)} ${f(h * 0.26)}`,
            stroke: "accent",
            sw: 4,
          },
          ...pts.flatMap(([x, y, e]): Part[] => {
            const px = x * w;
            const py = h - y * h;
            return [
              {
                d: `M${f(px)} ${f(py - e * h)}L${f(px)} ${f(py + e * h)}M${f(px - 8)} ${f(py - e * h)}L${f(px + 8)} ${f(py - e * h)}M${f(px - 8)} ${f(py + e * h)}L${f(px + 8)} ${f(py + e * h)}`,
                stroke: "text",
                sw: 2.5,
              },
              { oval: [px, py, u, u], fill: "text" },
            ];
          }),
          { d: `M0 0L0 ${f(h)}L${f(w)} ${f(h)}`, stroke: "text", sw: 3 },
        ]),
        { x: m, y: H * 0.26, w, h },
      ),
      g.put("40 dB", { x: m, y: H * 0.82 + u * 1.6, w: u * 14 }, { size: u * 2.3, ink: "muted" }),
      g.put(
        "Noise beside the post",
        { x: m, y: H * 0.82 + u * 1.6, w },
        { size: u * 2.3, ink: "muted", align: "center" },
      ),
      g.put(
        "70 dB",
        { x: m + w - u * 14, y: H * 0.82 + u * 1.6, w: u * 14 },
        { size: u * 2.3, ink: "muted", align: "right" },
      ),
      g.stack(
        { x: m + w + u * 7, y: H * 0.26, w: W - m * 2 - w - u * 7, h },
        [
          g.text("+214 Hz", { size: u * 8, font: "display", weight: 500, lh: 1 }),
          g.text(
            "for every ten decibels, 95% interval 171 to 258. The same birds sing low again on Sundays.",
            { size: u * 2.8, lh: 1.5 },
          ),
        ],
        { justify: "flex-end", gap: u * 2.4 },
      ),
    ];
  },
  end: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const ref = (t: string) => g.text(t, { size: u * 2.2, lh: 1.5, ink: "bg" });
    return on(g, "text", [
      g.head(
        "A quieter road would not only be nicer. It would be lower.",
        { x: m, y: m, w: W * 0.72 },
        { size: u * 8, weight: 500, lh: 1.08, ls: -0.015, ink: "bg" },
      ),
      g.stack(
        { x: m, y: H - m - u * 26, w: W * 0.6, h: u * 26 },
        [
          g.text("Not answered here", { size: u * 2.8, weight: 700, ink: "bg" }),
          s.col("Open questions", u * 0.8, [
            ref("Whether females care about the higher song."),
            ref("Whether young birds learn it that way for good."),
            ref("What happens on roads that are never quiet."),
          ]),
          g.text("Recordings and code are open: archive.example/blackbirds", {
            size: u * 2.2,
            ink: "bg",
          }),
        ],
        { justify: "flex-end", gap: u * 2 },
      ),
    ]);
  },
};

// ── a first week ──────────────────────────────────────────────────────────────

const thick = (u: number): StyleProps => edge("text", "Top", Math.max(2, Math.round(u * 0.35)));
export const firstWeek: Design = {
  hello: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const d = H * 0.94;
    const door: Part[] = [
      { rect: [0, 0, 420, 640], fill: "text" },
      { d: "M24 24L300 66L300 616L24 640Z", fill: "pop" },
      { d: "M300 66L396 24L396 640L300 616Z", fill: "surface" },
      { oval: [270, 350, 15, 15], fill: "text" },
      { rect: [70, 110, 176, 150, 6], fill: "accent" },
      { rect: [70, 320, 176, 220, 6], fill: "accent", opacity: 0.55 },
    ];
    return [
      g.art(drawn("Open door", 420, 640, door), {
        x: W - m - d * 0.6,
        y: H - d * 0.92,
        w: d * 0.605,
        h: d * 0.922,
      }),
      g.lines(
        ["Hello,", "it is good", "you are here"],
        { x: m, y: m, w: W * 0.54, h: H * 0.56 },
        { weight: 600, lh: 1.02, ls: -0.03 },
      ),
      g.put(
        "Your first week at Tramontana Maps. Nobody expects anything from you before Thursday.",
        { x: m, y: H - m - u * 9, w: W * 0.42 },
        { size: u * 2.8, lh: 1.45 },
      ),
    ];
  },
  "five-days": (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const day = (name: string, title: string, body: string, ink: Ink) =>
      s.col(
        name,
        u * 1.6,
        [
          g.text(name, { size: u * 2.6, weight: 600, ink: s.readable(ink) }),
          s.box("Air", { flexGrow: 1 }),
          g.text(title, {
            size: u * 3.8,
            font: "display",
            weight: 600,
            lh: 1.1,
            ink: s.readable(ink),
          }),
          g.text(body, { size: u * 2.1, lh: 1.45, ink: s.readable(ink) }),
        ],
        {
          width: 10,
          flexGrow: 1,
          alignSelf: "stretch",
          backgroundColor: token(ink),
          ...padding(Math.round(u * 2.6)),
        },
      );
    return [
      g.head(
        "Five days, one thing each",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 7.4, weight: 600, lh: 1.05, ls: -0.025 },
      ),
      g.strip(
        { x: 0, y: H * 0.27, w: W, h: H * 0.73 },
        [
          day("Monday", "Arrive", "Keys, desk, coffee, lunch with Oriol", "surface"),
          day("Tuesday", "Listen", "Sit beside three people and ask why", "pop"),
          day("Wednesday", "Walk", "Follow a map from drawing to print", "surface"),
          day("Thursday", "Try", "Correct one small mistake on a real map", "accent"),
          day("Friday", "Tell", "What was strange? We write it down", "text"),
        ],
        { gap: 0, align: "stretch" },
      ),
    ];
  },
  people: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const who = (name: string, ask: string, ext: string) =>
      s.col(
        name,
        u * 1,
        [
          g.text(name, { size: u * 5, font: "display", weight: 600, lh: 1.1 }),
          g.text(ask, { size: u * 2.5, lh: 1.45, ink: "muted", style: { flexGrow: 1 } }),
          g.text(ext, { size: u * 2.4, font: "mono" }),
        ],
        { ...thick(u), paddingTop: Math.round(u * 1.8), alignSelf: "stretch" },
      );
    return [
      g.head(
        "Whom to ask",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 7.4, weight: 600, lh: 1.05, ls: -0.025 },
      ),
      s.grid(
        "People",
        3,
        u * 5,
        [
          who("Oriol", "Everything in the first week, also the silly things", "Desk 4"),
          who("Marguerite", "Paper, ink, and why the blue is never the same", "Print room"),
          who("Sanjay", "Computers, passwords, the coffee machine", "Ext. 12"),
          who("Pilar", "Money, holidays, doctors’ notes", "Second floor"),
          who("Yuki", "Mountains. Any mountain", "Desk 9"),
          who("The dog", "Is called Isobar and may not have cheese", "Under desk 9"),
        ],
        {
          ...g.place({ x: m, y: H * 0.28, w: W - m * 2, h: H * 0.72 - m }),
          alignContent: "space-between",
        },
      ),
    ];
  },
  house: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const w = W - m * 2;
    const h = H * 0.6;
    const rooms: [string, number, number, number, number, Ink][] = [
      ["Roof, for lunch", 0, 0, 1, 0.2, "pop"],
      ["Drawing room", 0, 0.2, 0.62, 0.4, "surface"],
      ["Quiet room", 0.62, 0.2, 0.38, 0.4, "accent"],
      ["Print room", 0, 0.6, 0.36, 0.4, "text"],
      ["Kitchen", 0.36, 0.6, 0.26, 0.4, "pop"],
      ["Door", 0.62, 0.6, 0.38, 0.4, "surface"],
    ];
    return [
      g.head(
        "Where things are",
        { x: m, y: m, w },
        { size: u * 7.4, weight: 600, lh: 1.05, ls: -0.025 },
      ),
      ...rooms.map(([name, x, y, rw, rh, ink]) =>
        g.stack(
          { x: m + x * w, y: H * 0.26 + y * h, w: rw * w - u * 0.8, h: rh * h - u * 0.8 },
          [g.text(name, { size: u * 3, weight: 600, ink: g.s.readable(ink) })],
          {
            name,
            justify: "flex-end",
            style: { ...padding(Math.round(u * 2)), backgroundColor: token(ink) },
          },
        ),
      ),
      g.put(
        "The lift stops between floors when it rains. Take the stairs, there are drawings on every landing.",
        { x: m, y: H - m - u * 2.4, w },
        { size: u * 2.5, ink: "muted" },
      ),
    ];
  },
  thursday: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    return on(g, "accent", [
      g.lines(
        ["On Thursday", "you will change", "a real map."],
        { x: m, y: m, w: W - m * 2, h: H * 0.7 },
        { weight: 600, lh: 1.02, ls: -0.035, ink: "onAccent" },
      ),
      g.put(
        "A path that moved, a hut that closed. Oriol looks over your shoulder, and in June it is on paper with your initials.",
        { x: m, y: H - m - u * 9, w: W * 0.6 },
        { size: u * 2.8, lh: 1.45, ink: "onAccent" },
      ),
    ]);
  },
};

/** Documents, second shelf: two CVs, a report, minutes, a programme, prices and an estimate. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Ink, Part } from "../art.ts";
import { padding, token } from "../scene.ts";
import { drawn, f, on } from "./decks-talks.ts";
import type { Design, Gfx } from "./kit.ts";
import { edge } from "./letter-kit.ts";

// Running text on paper has a size of its own, whatever the sheet.
const pt = (g: Gfx) => (v: number) =>
  Math.round(v * Math.min(1.06, Math.max(0.94, g.W / 794)) * 10) / 10;

// ── a CV in one voice ─────────────────────────────────────────────────────────

export const cvPlain: Design = {
  cv: (g) => {
    const { W, H, s } = g;
    const p = pt(g);
    const m = p(64);
    const col = p(150);
    const body = (t: string, ink: Ink = "text") => g.text(t, { size: p(12.6), lh: 1.55, ink });
    const job = (when: string, what: string, where: string, text: string) =>
      s.row(
        what,
        0,
        [
          g.text(when, {
            size: p(12.6),
            lh: 1.55,
            ink: "muted",
            style: { width: Math.round(col), flexShrink: 0 },
          }),
          s.col(
            "Words",
            2,
            [
              g.text(what, { size: p(15), weight: 600, lh: 1.35 }),
              body(where, "muted"),
              body(text),
            ],
            { flexGrow: 1, width: 10 },
          ),
        ],
        { alignItems: "flex-start", alignSelf: "stretch" },
      );
    const part = (name: string, children: NodeSpec[]) =>
      s.col(
        name,
        p(14),
        [g.text(name, { size: p(19), font: "display", weight: 500 }), ...children],
        { alignSelf: "stretch", paddingTop: Math.round(p(14)), ...edge("text") },
      );
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          s.row(
            "Head",
            p(20),
            [
              g.title("Henrike Aalto-Moss", {
                size: p(41),
                weight: 500,
                lh: 1.02,
                ls: -0.025,
                style: { flexGrow: 1, width: 10 },
              }),
              g.text(
                "henrike@aaltomoss.example\n+49 30 23125 177\nBerlin, and anywhere with a train",
                { size: p(12), lh: 1.55, align: "right", nowrap: true },
              ),
            ],
            { alignSelf: "stretch", alignItems: "flex-end" },
          ),
          g.text(
            "I turn long reports into things people finish reading. Eleven years as an editor, the last five for museums and public offices.",
            { size: p(17), font: "display", weight: 400, lh: 1.42 },
          ),
          part("Work", [
            job(
              "2021 to today",
              "Editor, plain language",
              "A city office in Potsdam",
              "Rewrote 140 letters to citizens. Questions at the desk fell by a third within a year.",
            ),
            job(
              "2016 to 2021",
              "Exhibition editor",
              "Museum of Small Necessities, Leipzig",
              "Labels, catalogues and the voice in the ear for nine exhibitions, in three languages with one tone.",
            ),
            job(
              "2014 to 2016",
              "Junior editor",
              "Rohrdommel Publishing",
              "Travel guides. Learned that nobody forgives a wrong bus number.",
            ),
          ]),
          part("Learning", [
            job(
              "2010 to 2014",
              "German and geography",
              "Greifswald",
              "Thesis on the instructions printed on seed packets, 1890 to 1990.",
            ),
            job(
              "2023",
              "Subtitling",
              "Evening course, forty hours",
              "Two lines, thirty seven characters, no mercy.",
            ),
          ]),
          s.row(
            "Two columns",
            p(28),
            [
              s.col(
                "Languages",
                p(8),
                [
                  g.text("Languages", { size: p(19), font: "display", weight: 500 }),
                  body("German and Finnish from home, English every day, French with patience"),
                ],
                { flexGrow: 1, width: 10, paddingTop: Math.round(p(14)), ...edge("text") },
              ),
              s.col(
                "Also",
                p(8),
                [
                  g.text("Also", { size: p(19), font: "display", weight: 500 }),
                  body("Reads aloud at the hospice on Thursdays. Repairs typewriters, owns four"),
                ],
                { flexGrow: 1, width: 10, paddingTop: Math.round(p(14)), ...edge("text") },
              ),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
        ],
        { justify: "space-between", align: "stretch", name: "CV" },
      ),
    ];
  },
};

// ── a CV as a line of years ───────────────────────────────────────────────────

export const cvYears: Design = {
  cv: (g) => {
    const { W, H, s } = g;
    const p = pt(g);
    const side = W * 0.34;
    const m = p(38);
    const top = p(56);
    const h = H - top * 2;
    // One bar for each thing done, as long as it lasted.
    const from = 2012;
    const to = 2027;
    const y = (year: number) => ((to - year) / (to - from)) * h;
    const bars: [number, number, number, Ink][] = [
      [2022.5, 2027, 0, "pop"],
      [2018, 2022.6, 1, "bg"],
      [2015.2, 2018, 0, "pop"],
      [2012, 2015.4, 1, "bg"],
      [2019.6, 2021, 2, "accent"],
    ];
    const line = drawn("Years", 90, h, [
      ...Array.from(
        { length: to - from + 1 },
        (_, i): Part => ({
          d: `M0 ${f(y(from + i))}L90 ${f(y(from + i))}`,
          stroke: "muted",
          sw: 1,
        }),
      ),
      ...bars.map(
        ([a, b, lane, ink]): Part => ({
          rect: [8 + lane * 28, y(b) + 2, 18, y(a) - y(b) - 4, 9],
          fill: ink,
        }),
      ),
    ]);
    const job = (year: string, name: string, where: string, text: string) =>
      s.col(name, p(3), [
        g.text(year, { size: p(12), font: "mono", ink: g.s.readable("bg", "accent") }),
        g.text(name, { size: p(19), font: "display", weight: 600, lh: 1.2 }),
        g.text(where, { size: p(12.6), weight: 600 }),
        g.text(text, { size: p(12.6), lh: 1.55, ink: "muted" }),
      ]);
    const white = (t: string, o: { size?: number; weight?: number; lh?: number } = {}) =>
      g.text(t, { size: p(o.size ?? 12.4), weight: o.weight ?? 400, lh: o.lh ?? 1.6, ink: "bg" });
    return [
      g.stack(
        { x: 0, y: 0, w: side, h: H },
        [
          s.col("Name", p(10), [
            g.title("Mateus\nOyelaran", {
              size: p(33),
              weight: 600,
              lh: 1.02,
              ls: -0.025,
              ink: "bg",
            }),
            white("Structural engineer for bridges you can walk on", { size: 14, lh: 1.45 }),
          ]),
          s.col("Can", p(6), [
            white("Can", { size: 15, weight: 600 }),
            white(
              "Timber and steel up to 90 m span\nFinite elements, and doubting them\nTalking to village councils\nPortuguese, English, Dutch",
            ),
          ]),
          s.col("Contact", p(6), [
            white("Contact", { size: 15, weight: 600 }),
            white("mateus@oyelaran.example\nVeerkade 7, Rotterdam"),
          ]),
        ],
        {
          justify: "space-between",
          name: "Side",
          style: { ...padding(Math.round(top), Math.round(m)), backgroundColor: token("text") },
        },
      ),
      s.box(
        "Line of years",
        { ...g.place({ x: side, y: 0, w: p(118), h: H }), backgroundColor: token("text") },
        [g.art(line, { x: 0, y: top, w: 90, h })],
      ),
      g.stack(
        { x: side + p(118) + m, y: top, w: W - side - p(118) - m * 1.9, h },
        [
          job(
            "2022",
            "Lead engineer",
            "Studio Brug, Rotterdam",
            "Six footbridges, two of them prizes, one of them moved by eleven centimetres after a neighbour was right.",
          ),
          job(
            "2018",
            "Engineer",
            "Wouda & Partners, Delft",
            "Checked old bridges for new trams. Wrote the handbook the office still uses.",
          ),
          job(
            "2019",
            "Teaching, two evenings",
            "Technical college",
            "Statics for people who had been told they could not do sums.",
          ),
          job(
            "2015",
            "Site engineer",
            "Ponte Nova, Porto",
            "Learned on the scaffold what the drawing had left out.",
          ),
          job(
            "2012",
            "Master of civil engineering",
            "Porto",
            "Thesis on why some footbridges begin to dance.",
          ),
        ],
        { justify: "space-between", name: "Work" },
      ),
    ];
  },
};

// ── an annual report ──────────────────────────────────────────────────────────

export const annual: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    // Rings on water, one for each home that joined.
    const parts: Part[] = [];
    for (const [x, y, n] of [
      [0.3, 0.3, 9],
      [0.74, 0.46, 13],
      [0.22, 0.68, 7],
    ] as [number, number, number][])
      for (let i = 1; i <= n; i++)
        parts.push({
          oval: [x * W, y * H, i * u * 3.1, i * u * 3.1],
          stroke: i % 4 === 0 ? "pop" : "onAccent",
          sw: u * (0.62 - i * 0.03),
          opacity: f(1 - i * 0.055),
        });
    return on(g, "accent", [
      g.art(drawn("Rings on water", W, H, parts), { x: 0, y: 0, w: W, h: H }),
      g.stack(
        { x: 0, y: H - u * 41, w: W, h: u * 41 },
        [
          g.title("What one stone does", {
            size: u * 12,
            weight: 500,
            lh: 0.98,
            ls: -0.03,
            ink: "onAccent",
          }),
          g.text("Annual report 2026, Weir Street Energy cooperative", {
            size: u * 2.4,
            ink: "onAccent",
          }),
        ],
        {
          justify: "flex-end",
          gap: u * 3,
          name: "Title",
          style: { ...padding(Math.round(m)), backgroundColor: token("accent") },
        },
      ),
    ]);
  },
  numbers: (g) => {
    const { W, H, u, s } = g;
    const p = pt(g);
    const m = u * 7;
    const w = W - m * 2;
    const h = H * 0.27;
    const years: [string, number, number][] = [
      ["2021", 0.4, 0.18],
      ["2022", 0.52, 0.26],
      ["2023", 0.61, 0.38],
      ["2024", 0.72, 0.49],
      ["2025", 0.85, 0.63],
      ["2026", 0.97, 0.74],
    ];
    const gw = w / years.length;
    const row = (a: string, b: string, c: string, strong = false) =>
      s.row(
        a,
        0,
        [
          g.text(a, { size: p(13), weight: strong ? 600 : 400, style: { flexGrow: 1 } }),
          g.text(b, {
            size: p(13),
            font: "mono",
            align: "right",
            ink: "muted",
            style: { width: Math.round(p(110)) },
          }),
          g.text(c, {
            size: p(13),
            font: "mono",
            weight: strong ? 600 : 400,
            align: "right",
            style: { width: Math.round(p(110)) },
          }),
        ],
        {
          alignSelf: "stretch",
          paddingTop: Math.round(p(8)),
          paddingBottom: Math.round(p(8)),
          ...edge(strong ? "text" : "border"),
        },
      );
    return [
      g.head(
        "Three quarters of our power is now our own",
        { x: m, y: m, w: w * 0.86 },
        { size: p(37), weight: 500, lh: 1.06, ls: -0.02 },
      ),
      g.art(
        drawn(
          "Used and made",
          w,
          h,
          years.flatMap(([, used, made], i): Part[] => [
            { rect: [i * gw, h - used * h, gw * 0.84, used * h], fill: "border" },
            { rect: [i * gw, h - made * h, gw * 0.84, made * h], fill: "accent" },
          ]),
        ),
        { x: m, y: H * 0.24, w, h },
      ),
      ...years.map(([t], i) =>
        g.put(t, { x: m + i * gw, y: H * 0.24 + h + p(8), w: gw }, { size: p(12.6) }),
      ),
      g.put(
        "Coloured: made on our roofs. Grey: bought. In megawatt hours, scale from 0 to 1,000.",
        { x: m, y: H * 0.24 + h + p(30), w },
        { size: p(12), ink: "muted" },
      ),
      g.stack(
        { x: m, y: H * 0.64, w, h: H * 0.36 - m },
        [
          row("In euros", "2025", "2026"),
          row("Fees and power sold", "318,400", "356,900"),
          row("Upkeep of 212 roofs", "−91,200", "−88,700"),
          row("Wages, three people", "−124,000", "−131,500"),
          row("Interest", "−22,600", "−17,900"),
          row("Left over", "80,600", "118,800", true),
          row("Paid back to members", "40,300", "71,300", true),
        ],
        { align: "stretch", justify: "flex-end" },
      ),
    ];
  },
  story: (g) => {
    const { W, H, u, s } = g;
    const p = pt(g);
    const m = u * 7;
    const w = W - m * 2;
    const para = (t: string) => s.text(t, { size: p(13), lh: 1.62 });
    return [
      g.photo("bicycle", { x: 0, y: 0, w: W, h: H * 0.54 }, { y: 70 }),
      g.head(
        "The school roof took one summer and two apologies",
        { x: m, y: H * 0.54 + m * 0.7, w: w * 0.9 },
        { size: p(33), weight: 500, lh: 1.08, ls: -0.02 },
      ),
      s.box(
        "Text",
        {
          ...g.place({ x: m, y: H * 0.54 + m * 0.7 + p(100), w, h: H * 0.46 - m * 1.7 - p(100) }),
          display: "flex",
          flexDirection: "row",
          gap: Math.round(p(26)),
        },
        [
          s.col(
            "Left",
            Math.round(p(11)),
            [
              para(
                "We had promised to be finished before the first bell in September. On the last day of August there were still forty panels in the yard and a crane that did not start.",
              ),
              para(
                "The head teacher moved physics outside. For three weeks the older children counted volts, and one of them found a wrongly wired string that two electricians had walked past.",
              ),
            ],
            { flexGrow: 1, width: 10 },
          ),
          s.col(
            "Right",
            Math.round(p(11)),
            [
              para(
                "Since October the roof has made more than the school uses on every sunny day. What is left over runs the bakery opposite, which starts work when the last lamps go out.",
              ),
              s.box("Quote", { paddingTop: Math.round(p(12)), ...edge("accent", "Top", 3) }, [
                g.text("“We got our playground back with a power station on top.”", {
                  size: p(19),
                  font: "display",
                  weight: 500,
                  lh: 1.25,
                  ink: g.s.readable("bg", "accent"),
                }),
              ]),
            ],
            { flexGrow: 1, width: 10 },
          ),
        ],
      ),
    ];
  },
};

// ── minutes ───────────────────────────────────────────────────────────────────

export const minutes: Design = {
  minutes: (g) => {
    const { W, H, s } = g;
    const p = pt(g);
    const m = p(60);
    const topic = (no: string, title: string, text: string, who: string) =>
      s.row(
        title,
        p(18),
        [
          g.text(no, {
            size: p(30),
            font: "display",
            weight: 500,
            lh: 1,
            ink: g.s.readable("bg", "accent", 3),
            style: { width: Math.round(p(30)), flexShrink: 0 },
          }),
          s.col(
            "Words",
            p(5),
            [
              g.text(title, { size: p(15.5), weight: 600, lh: 1.35 }),
              g.text(text, { size: p(12.8), lh: 1.55 }),
              ...(who
                ? [
                    s.row(
                      "Task",
                      p(8),
                      [
                        s.box("Box to tick", {
                          width: Math.round(p(13)),
                          height: Math.round(p(13)),
                          flexShrink: 0,
                          borderWidth: 2,
                          borderStyle: "solid",
                          borderColor: token("accent"),
                        }),
                        g.text(who, {
                          size: p(12.8),
                          weight: 600,
                          ink: g.s.readable("bg", "accent"),
                        }),
                      ],
                      { paddingTop: Math.round(p(3)) },
                    ),
                  ]
                : []),
            ],
            { flexGrow: 1, width: 10 },
          ),
        ],
        {
          alignSelf: "stretch",
          alignItems: "flex-start",
          paddingTop: Math.round(p(15)),
          ...edge("border"),
        },
      );
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          s.row(
            "Head",
            p(20),
            [
              g.title("House meeting, Lindenhof", {
                size: p(33),
                weight: 500,
                lh: 1.08,
                ls: -0.02,
                style: { flexGrow: 1, width: 10 },
              }),
              g.text(
                "Tuesday 9 March, 19:00 to 20:25\nLaundry room\nWritten by Farida, second floor",
                { size: p(12), lh: 1.55, ink: "muted", nowrap: true },
              ),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
          s.box(
            "People",
            {
              ...padding(Math.round(p(13)), Math.round(p(16))),
              backgroundColor: token("surface"),
              alignSelf: "stretch",
            },
            [
              g.text(
                "There: Farida, Mr Bloch, both Petersens, Tuan, Mrs Eze with the key. Excused: the third floor.",
                { size: p(12.8), lh: 1.5 },
              ),
            ],
          ),
          topic(
            "1",
            "The lift",
            "It stops at the wrong height again. The company offers a new control for €6,400 or the old one with a guarantee for €1,900. Six for the new one, none against.",
            "Mr Bloch signs the offer by Friday",
          ),
          topic(
            "2",
            "Bicycles in the hall",
            "Eleven bicycles, seven owners. Whatever has no name on it by the end of April goes to the repair café.",
            "Tuan hangs up a note and brings labels",
          ),
          topic(
            "3",
            "The yard",
            "The lime tree stays. The benches get a new coat of paint, green won against yellow after some discussion.",
            "The Petersens buy paint, everybody paints on 17 April",
          ),
          topic(
            "4",
            "Anything else",
            "Mrs Eze asks whoever plays the trumpet to go on, but earlier.",
            "",
          ),
        ],
        { justify: "space-between", align: "stretch", name: "Minutes" },
      ),
    ];
  },
};

// ── a programme ───────────────────────────────────────────────────────────────

export const programme: Design = {
  cover: (g) => {
    const { W, H, u } = g;
    const m = u * 7;
    // Four strings, bowed one after the other.
    const strings = [0.2, 0.4, 0.6, 0.8].map((x, i): Part => {
      const a = W * (0.035 + i * 0.022);
      const n = 3 + i * 2;
      let d = `M${f(x * W)} 0`;
      for (let k = 0; k <= 80; k++) {
        const t = k / 80;
        d += `L${f(x * W + Math.sin(t * Math.PI * n) * a * Math.sin(t * Math.PI))} ${f(t * H)}`;
      }
      return { d, stroke: i === 2 ? "pop" : "onAccent", sw: u * (1.3 - i * 0.25) };
    });
    return on(g, "accent", [
      g.art(drawn("Four strings", W, H, strings), { x: 0, y: 0, w: W, h: H }),
      g.stack(
        { x: 0, y: H * 0.66, w: W, h: H * 0.34 },
        [
          g.title("Quartet for the end of the season", {
            size: u * 9.4,
            weight: 400,
            lh: 1,
            ls: -0.02,
            ink: "onAccent",
          }),
          g.text("Sunday 27 June, 18:00, boat shed", { size: u * 3.2, ink: "onAccent" }),
        ],
        {
          justify: "space-between",
          name: "Title",
          style: { ...padding(Math.round(m)), backgroundColor: token("accent") },
        },
      ),
    ]);
  },
  evening: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const piece = (who: string, what: string, parts: string, time: string) =>
      s.row(
        what,
        u * 3,
        [
          s.col(
            "Piece",
            u * 0.6,
            [
              g.text(who, { size: u * 2.7, ink: "muted" }),
              g.text(what, { size: u * 5, font: "display", weight: 400, lh: 1.1 }),
              g.text(parts, { size: u * 2.5, lh: 1.5, ink: "muted" }),
            ],
            { flexGrow: 1, width: 10 },
          ),
          g.text(time, { size: u * 2.6, font: "mono" }),
        ],
        {
          alignSelf: "stretch",
          alignItems: "flex-start",
          paddingTop: Math.round(u * 2.6),
          ...edge("text"),
        },
      );
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          g.text("This evening", { size: u * 3, weight: 600 }),
          piece(
            "Joseph Haydn",
            "Quartet in D, “The Lark”",
            "Allegro moderato, Adagio, Menuet, Vivace",
            "18 min",
          ),
          piece(
            "Fanny Hensel",
            "Quartet in E flat",
            "Adagio, Allegretto, Romanze, Allegro molto",
            "21 min",
          ),
          g.text(
            "Pause. The doors to the lake are open, the bar is not a bar but Jule with two crates.",
            { size: u * 2.8, lh: 1.5, ink: g.s.readable("bg", "accent") },
          ),
          piece(
            "Claude Debussy",
            "Quartet in G minor",
            "Animé, Assez vif, Andantino, Très modéré",
            "26 min",
          ),
          g.text("Please leave your telephone in your coat, and your coat in the boat.", {
            size: u * 2.6,
            lh: 1.5,
            ink: "muted",
          }),
        ],
        { justify: "space-between", align: "stretch" },
      ),
    ];
  },
  players: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const who = (name: string, plays: string, text: string) =>
      s.col(name, u * 0.7, [
        g.text(name, { size: u * 4.6, font: "display", weight: 400, lh: 1.1 }),
        g.text(plays, { size: u * 2.6, weight: 600, ink: g.s.readable("bg", "accent") }),
        g.text(text, { size: u * 2.6, lh: 1.5, ink: "muted" }),
      ]);
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          g.text("The Boathouse Quartet", {
            size: u * 8,
            font: "display",
            weight: 400,
            lh: 1,
            ls: -0.02,
          }),
          who(
            "Yael Brandt",
            "First violin",
            "Plays a violin from 1911 that was once under a bed for forty years.",
          ),
          who(
            "Conrad Oduya",
            "Second violin",
            "Teaches in the mornings, repairs outboard motors in the afternoons.",
          ),
          who("Lise Marchetti", "Viola", "Joined for one concert in 2017."),
          who("Per Anders Quist", "Cello", "Chose the programme, so complain to him."),
          s.box(
            "Thanks",
            { paddingTop: Math.round(u * 2.6), alignSelf: "stretch", ...edge("text") },
            [
              g.text("With thanks to the rowing club, who moved eleven boats.", {
                size: u * 2.6,
                lh: 1.5,
              }),
            ],
          ),
        ],
        { justify: "space-between" },
      ),
    ];
  },
};

// ── a price list ──────────────────────────────────────────────────────────────

export const prices: Design = {
  prices: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const line = (what: string, long: string, much: string): NodeSpec =>
      s.row(
        what,
        u * 1.6,
        [
          g.text(what, { size: u * 3.5, font: "display", weight: 700, lh: 1.1 }),
          g.text(long, { size: u * 2, ink: "muted", style: { flexGrow: 1 } }),
          g.text(much, { size: u * 3.5, font: "display", weight: 700 }),
        ],
        {
          alignSelf: "stretch",
          alignItems: "baseline",
          paddingTop: Math.round(u * 1.5),
          ...edge("text", "Top", 2),
        },
      );
    // Hair, from very short to very long.
    const w = W - m * 2;
    const h = H * 0.25;
    const strands = Array.from({ length: 34 }, (_, i): Part => {
      const x = (i + 0.5) * (w / 34);
      const l = h * (0.08 + 0.92 * (i / 33) ** 1.5);
      const sway = w * 0.012 * (1 + i / 12);
      return {
        d: `M${f(x)} 0C${f(x + sway)} ${f(l * 0.35)} ${f(x - sway)} ${f(l * 0.65)} ${f(x)} ${f(l)}`,
        stroke: i % 9 === 5 ? "pop" : "accent",
        sw: w * 0.013,
      };
    });
    return [
      g.art(drawn("From short to long", w, h, strands), { x: m, y: 0, w, h }),
      g.lines(
        ["Shorter,", "please"],
        { x: m, y: H * 0.13, w: W * 0.51, h: H * 0.2 },
        { weight: 700, lh: 0.94, ls: -0.04, to: "bottom" },
      ),
      g.stack(
        { x: m, y: H * 0.38, w, h: H * 0.62 - m },
        [
          line("A centimetre", "ends only, 20 min", "18"),
          line("Three fingers", "wash and cut, 40 min", "34"),
          line("A new head", "wash, cut, long talk, 70 min", "52"),
          line("All of it", "clippers, 15 min", "14"),
          line("Beard", "with a hot towel, 25 min", "21"),
          line("Fringe", "between two visits, 5 min", "0"),
          line("Children", "with a story, 30 min", "17"),
          s.row(
            "Foot",
            0,
            [
              g.text("Prices in euros and the same for everybody, whatever is on your head.", {
                size: u * 2.1,
                lh: 1.45,
                style: { width: Math.round(w * 0.5) },
              }),
              g.text("Salon Drossel, Marktgasse 5\nTuesday to Saturday", {
                size: u * 2.1,
                lh: 1.45,
                align: "right",
                style: { flexGrow: 1 },
              }),
            ],
            { alignSelf: "stretch", alignItems: "flex-end" },
          ),
        ],
        { justify: "space-between", align: "stretch" },
      ),
    ];
  },
};

// ── an estimate ───────────────────────────────────────────────────────────────

export const estimate: Design = {
  estimate: (g) => {
    const { W, H, s } = g;
    const p = pt(g);
    const m = p(58);
    const cell = (w: number, extra: StyleProps = {}): StyleProps => ({
      width: Math.round(p(w)),
      flexShrink: 0,
      ...extra,
    });
    const item = (no: string, what: string, note: string, much: string, sum: string) =>
      s.row(
        what,
        0,
        [
          g.text(no, { size: p(12.6), font: "mono", ink: "muted", style: cell(34) }),
          s.col(
            "Words",
            2,
            [
              g.text(what, { size: p(13.6), weight: 600 }),
              g.text(note, { size: p(12.2), lh: 1.45, ink: "muted" }),
            ],
            { flexGrow: 1, width: 10 },
          ),
          g.text(much, { size: p(12.6), font: "mono", align: "right", style: cell(92) }),
          g.text(sum, { size: p(12.6), font: "mono", align: "right", style: cell(96) }),
        ],
        {
          alignSelf: "stretch",
          alignItems: "flex-start",
          paddingTop: Math.round(p(11)),
          paddingBottom: Math.round(p(11)),
          ...edge("border"),
        },
      );
    const total = (what: string, sum: string, strong = false) =>
      s.row(
        what,
        0,
        [
          g.text(what, {
            size: p(strong ? 16 : 13),
            weight: strong ? 700 : 400,
            style: { flexGrow: 1 },
          }),
          g.text(sum, { size: p(strong ? 16 : 13), font: "mono", weight: strong ? 600 : 400 }),
        ],
        { alignSelf: "stretch" },
      );
    const stair: Part[] = Array.from(
      { length: 9 },
      (_, i): Part => ({
        rect: [i * 40, 360 - (i + 1) * 40, 360 - i * 40, 34],
        fill: i === 5 ? "pop" : "bg",
      }),
    );
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H * 0.27 },
        [
          g.text("Holm Joinery", {
            size: p(15),
            weight: 700,
            ink: s.readable("accent", "onAccent"),
          }),
          g.title("A staircase in ash, nine steps", {
            size: p(35),
            weight: 700,
            lh: 1.04,
            ls: -0.03,
            ink: s.readable("accent", "onAccent"),
            style: { width: Math.round(W * 0.52) },
          }),
        ],
        {
          justify: "space-between",
          name: "Head",
          style: { ...padding(Math.round(p(48)), Math.round(m)), backgroundColor: token("accent") },
        },
      ),
      g.art(drawn("Nine steps", 360, 360, stair), {
        x: W - H * 0.27,
        y: 0,
        w: H * 0.27,
        h: H * 0.27,
      }),
      g.strip(
        { x: m, y: H * 0.27 + p(30), w: W - m * 2 },
        [
          g.text("For Aylin and Joost Terpstra\nDijkweg 18, 9101 Dokkum", {
            size: p(13),
            lh: 1.55,
            style: { flexGrow: 1 },
          }),
          g.text("Estimate 118\n4 February\nGood until 31 March", {
            size: p(13),
            lh: 1.55,
            align: "right",
          }),
        ],
        { align: "flex-start", name: "For whom" },
      ),
      g.stack(
        { x: m, y: H * 0.41, w: W - m * 2, h: H * 0.59 - p(48) },
        [
          s.col(
            "Items",
            0,
            [
              item(
                "1",
                "Measuring and drawing",
                "Two visits. You get the drawing, whatever you decide",
                "6 h",
                "372.00",
              ),
              item(
                "2",
                "Ash, planed, 42 mm",
                "From the storm of 2021, stored in our yard since then",
                "0.9 m³",
                "1,485.00",
              ),
              item(
                "3",
                "Making",
                "Nine steps, two strings, one rail, all joints without screws",
                "58 h",
                "3,596.00",
              ),
              item(
                "4",
                "Taking out the old one",
                "And carrying it to the neighbour who wants it",
                "5 h",
                "310.00",
              ),
              item(
                "5",
                "Fitting",
                "Two people, two days. You sleep downstairs once",
                "32 h",
                "1,984.00",
              ),
            ],
            { alignSelf: "stretch" },
          ),
          s.row(
            "Close",
            p(40),
            [
              g.text(
                "The price holds even if we have miscounted. If you change your mind about the rail, tell us before the wood is cut. That will be about 1 March.",
                { size: p(12.8), lh: 1.6, style: { flexGrow: 1, width: 10 } },
              ),
              s.col(
                "Sum",
                p(7),
                [
                  total("Together", "7,747.00"),
                  total("Tax, 21%", "1,626.87"),
                  total("To pay", "€9,373.87", true),
                ],
                {
                  width: Math.round(p(250)),
                  paddingTop: Math.round(p(12)),
                  ...edge("text", "Top", 2),
                },
              ),
            ],
            { alignSelf: "stretch", alignItems: "flex-start" },
          ),
          s.row(
            "Signature",
            0,
            [
              g.text("Yes, please begin", { size: p(12), ink: "muted", style: { flexGrow: 1 } }),
              g.text("Date and name", { size: p(12), ink: "muted" }),
            ],
            { alignSelf: "stretch", paddingTop: Math.round(p(8)), ...edge("text") },
          ),
        ],
        { justify: "space-between", align: "stretch" },
      ),
    ];
  },
};

/** Print, second shelf: calendars, invitations, a folded brochure and a poster. */
import type { NodeSpec } from "@rune/document";
import { type Art, at, type Ink, type Part } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { padding, token } from "../scene.ts";
import { drawn, f, on } from "./decks-talks.ts";
import type { Design, Gfx } from "./kit.ts";
import { edge } from "./letter-kit.ts";

const YEAR = 2027;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const daysIn = (m: number) => new Date(Date.UTC(YEAR, m + 1, 0)).getUTCDate();
/** 0 is Monday. */
const weekday = (m: number, d: number) => (new Date(Date.UTC(YEAR, m, d)).getUTCDay() + 6) % 7;
/** Hours of daylight at 52 degrees north. */
const daylight = (m: number, d: number) => {
  const n = (Date.UTC(YEAR, m, d) - Date.UTC(YEAR, 0, 0)) / 86_400_000;
  const tilt = 0.4093 * Math.sin((2 * Math.PI * (284 + n)) / 365);
  return (24 / Math.PI) * Math.acos(-Math.tan((52 * Math.PI) / 180) * Math.tan(tilt));
};

// ── a year of light ───────────────────────────────────────────────────────────

export const lightYear: Design = {
  year: (g) => {
    const { W, H, u } = g;
    const m = u * 6;
    const top = H * 0.17;
    const name = W * 0.075;
    const cell = (W - m * 2 - name) / 31;
    const row = (H - top - m) / 12;
    const parts: Part[] = [];
    for (let mo = 0; mo < 12; mo++)
      for (let d = 1; d <= daysIn(mo); d++) {
        const h = (daylight(mo, d) / 24) * row * 1.02;
        parts.push({
          rect: [
            name + (d - 1) * cell + cell * 0.09,
            mo * row + (row * 0.8 - h),
            cell * 0.82,
            h,
            cell * 0.12,
          ],
          fill: weekday(mo, d) > 4 ? "accent" : "pop",
        });
      }
    return [
      g.put(
        `${YEAR}`,
        { x: m, y: m * 0.7, w: W * 0.6 },
        { size: H * 0.115, font: "display", weight: 700, lh: 1, ls: -0.05 },
      ),
      g.put(
        "Every bar is a day, as high as its light. Weekends are red.",
        { x: W * 0.62, y: m, w: W * 0.38 - m },
        { size: u * 2.2, lh: 1.4, align: "right" },
      ),
      g.art(drawn("Days", W - m * 2, H - top - m, parts), {
        x: m,
        y: top,
        w: W - m * 2,
        h: H - top - m,
      }),
      ...MONTHS.map((t, i) =>
        g.put(
          t.slice(0, 3),
          { x: m, y: top + i * row + row * 0.62, w: name },
          { size: u * 2.3, weight: 600, lh: 1 },
        ),
      ),
      ...MONTHS.map((t, mo) =>
        g.s.row(
          `Numbers of ${t}`,
          0,
          Array.from({ length: daysIn(mo) }, (_, i) =>
            g.text(`${i + 1}`, {
              size: u * 1.35,
              align: "center",
              name: `Day ${i + 1}`,
              style: { width: Math.round(cell * 100) / 100, flexShrink: 0 },
            }),
          ),
          g.place({ x: m + name, y: top + mo * row + row * 0.82, w: W - m * 2 - name }),
        ),
      ),
    ];
  },
};

// ── a wall calendar ───────────────────────────────────────────────────────────

const PLATES: [PictureKey, string][] = [
  ["peaks", "Nobody up there yet"],
  ["forest", "The light finds a way in"],
  ["apples", "A little ahead of itself"],
  ["lilac", "Do not cut, only smell"],
  ["rose", "The first one is always too early"],
  ["surf", "Cold until the knees"],
  ["melon", "Lunch, and lunch again"],
  ["parasols", "Row four"],
  ["dunes", "The wind has been here"],
  ["pumpkins", "Pick the crooked one"],
  ["leaves", "Leave some of them lying"],
  ["fire", "Nobody goes home"],
];
const month =
  (mo: number) =>
  (g: Gfx): NodeSpec[] => {
    const { W, H, u, s } = g;
    const [key, words] = PLATES[mo] as [PictureKey, string];
    const m = u * 6;
    const split = H * 0.56;
    const cell = (W - m * 2) / 7;
    const first = weekday(mo, 1);
    const weeks = Math.ceil((first + daysIn(mo)) / 7);
    const gridTop = split + u * 25;
    const rh = (H - gridTop - m * 0.7) / weeks;
    const size = Math.min(
      u * 13,
      g.fill(MONTHS[mo] as string, W * 0.62, { weight: 400, ls: -0.03 }),
    );
    return [
      g.photo(key, { x: 0, y: 0, w: W, h: split }),
      g.head(
        MONTHS[mo] as string,
        { x: m, y: split + u * 3, w: W * 0.7 },
        { size, weight: 400, lh: 1.1, ls: -0.03, nowrap: true },
      ),
      g.put(
        words,
        { x: W * 0.56, y: split + u * 5.4, w: W * 0.44 - m },
        { size: u * 2.3, ink: "muted", align: "right", lh: 1.4 },
      ),
      s.row(
        "Weekdays",
        0,
        ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((t, i) =>
          g.text(t, {
            size: u * 2,
            weight: 600,
            ink: i > 4 ? g.s.readable("bg", "accent") : "muted",
            style: { width: Math.floor(cell) },
          }),
        ),
        g.place({ x: m, y: split + u * 20, w: W - m * 2 }),
      ),
      ...Array.from({ length: weeks }, (_, w) =>
        s.row(
          `Week ${w + 1}`,
          0,
          Array.from({ length: 7 }, (_, i) => {
            const d = w * 7 + i - first + 1;
            const there = d >= 1 && d <= daysIn(mo);
            return s.box(
              there ? `${d}` : "Empty",
              { width: Math.floor(cell), height: Math.round(rh), ...edge("border") },
              there
                ? [
                    g.text(`${d}`, {
                      size: Math.min(u * 3.2, rh * 0.46),
                      font: "display",
                      weight: 400,
                      ink: i > 4 ? g.s.readable("bg", "accent", 3) : "text",
                    }),
                  ]
                : [],
            );
          }),
          { ...g.place({ x: m, y: gridTop + w * rh, w: W - m * 2 }), alignItems: "stretch" },
        ),
      ),
    ];
  };
export const wallCalendar: Design = Object.fromEntries(
  MONTHS.map((t, i) => [t.toLowerCase(), month(i)]),
);
export const MONTH_PAGES = MONTHS;

// ── seventy ───────────────────────────────────────────────────────────────────

export const seventy: Design = {
  front: (g) => {
    const { W, H, u } = g;
    // Seventy candles; the wind has already taken a few.
    const cols = 10;
    const m = u * 7;
    const cw = (W - m * 2) / cols;
    const ch = (H * 0.62) / 7;
    const inks: Ink[] = ["accent", "text", "surface", "muted"];
    const parts = Array.from({ length: 70 }, (_, i): Part[] => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = c * cw + cw / 2;
      const y = r * ch;
      const out = i === 23 || i === 48 || i === 61;
      return [
        {
          rect: [x - cw * 0.15, y + ch * 0.42, cw * 0.3, ch * 0.5, cw * 0.05],
          fill: inks[(c + r * 3) % 4] as Ink,
        },
        out
          ? {
              d: `M${f(x)} ${f(y + ch * 0.36)}q${f(cw * 0.16)} ${f(-ch * 0.08)} 0 ${f(-ch * 0.16)}t${f(cw * 0.06)} ${f(-ch * 0.16)}`,
              stroke: "muted",
              sw: cw * 0.05,
            }
          : {
              d: `M${f(x)} ${f(y + ch * 0.06)}C${f(x + cw * 0.2)} ${f(y + ch * 0.22)} ${f(x + cw * 0.17)} ${f(y + ch * 0.38)} ${f(x)} ${f(y + ch * 0.38)}C${f(x - cw * 0.17)} ${f(y + ch * 0.38)} ${f(x - cw * 0.2)} ${f(y + ch * 0.22)} ${f(x)} ${f(y + ch * 0.06)}Z`,
              fill: "pop",
            },
      ];
    }).flat();
    return [
      g.art(drawn("Seventy candles", W - m * 2, H * 0.62, parts), {
        x: m,
        y: m,
        w: W - m * 2,
        h: H * 0.62,
      }),
      g.lines(
        ["Help me", "blow"],
        { x: m, y: H * 0.72, w: W - m * 2, h: H * 0.28 - m * 0.8 },
        { weight: 700, lh: 0.95, ls: -0.035, to: "bottom" },
      ),
    ];
  },
  inside: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const line = (a: string, b: string) =>
      s.row(
        a,
        u * 3,
        [
          g.text(a, {
            size: u * 2.9,
            ink: "onAccent",
            style: { width: Math.round(W * 0.22), flexShrink: 0 },
          }),
          g.text(b, { size: u * 2.9, weight: 600, lh: 1.4, ink: "onAccent" }),
        ],
        {
          alignSelf: "stretch",
          alignItems: "flex-start",
          paddingTop: Math.round(u * 2),
          ...edge("onAccent"),
        },
      );
    return on(g, "accent", [
      g.put(
        "I am seventy on the fifth of June and would like to be so in company.",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 8.4, font: "display", weight: 700, lh: 1.05, ls: -0.025, ink: "onAccent" },
      ),
      g.stack(
        { x: m, y: H * 0.52, w: W - m * 2, h: H * 0.48 - m },
        [
          line("When", "Saturday 5 June, from three until the birds start again"),
          line("Where", "Our garden, Birkenweg 11. If it rains, our kitchen"),
          line("Bring", "A song or a salad. No presents, I have a shed"),
          line("Say yes to", "Hedda, 0176 040690 42, by the end of April"),
        ],
        { gap: u * 2.4, justify: "flex-end" },
      ),
    ]);
  },
};

// ── a wedding ─────────────────────────────────────────────────────────────────

export const wedding: Design = {
  front: (g) => {
    const { W, H, u } = g;
    const m = u * 8;
    return [
      g.photo(
        "magnolia",
        { x: 0, y: H * 0.16, w: W, h: H * 0.84 },
        { y: 30, alt: "Magnolia, drawn by Redouté", style: { mixBlendMode: "multiply" } },
      ),
      g.put(
        "Noor",
        { x: m, y: m * 0.8, w: W * 0.6 },
        { size: W * 0.17, font: "display", weight: 500, lh: 1, ls: -0.02 },
      ),
      g.put(
        "Elias",
        { x: m, y: m * 0.8 + W * 0.13, w: W - m * 2 },
        { size: W * 0.17, font: "display", weight: 500, lh: 1, ls: -0.02, align: "right" },
      ),
    ];
  },
  back: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const block = (title: string, text: string) =>
      s.col(title, u * 0.8, [
        g.text(title, { size: u * 4.6, font: "display", weight: 600, lh: 1.1 }),
        g.text(text, { size: u * 2.7, lh: 1.55, ink: "muted" }),
      ]);
    return [
      g.stack(
        { x: m, y: m, w: W - m * 2, h: H - m * 2 },
        [
          g.text("We are getting married and want you to see it.", {
            size: u * 8.6,
            font: "display",
            weight: 500,
            lh: 1.04,
            ls: -0.015,
          }),
          s.col("Day", u * 4, [
            block(
              "Friday 18 June, two o’clock",
              "Registry office, Old Weighhouse. It takes twelve minutes, so be on time.",
            ),
            block(
              "After that",
              "Boats from the bridge to the orchard. Food until it is gone, music until Uncle Rafi is tired.",
            ),
            block("Answer", "By 1 April, with what you cannot eat, to noorandelias.example"),
          ]),
        ],
        { justify: "space-between" },
      ),
    ];
  },
};

// ── a folded brochure ─────────────────────────────────────────────────────────

/** A walk as a section: hills, huts and the distance in between. */
const section = (w: number, h: number): Art => {
  const pts = [
    [0, 0.72],
    [0.1, 0.6],
    [0.2, 0.66],
    [0.32, 0.28],
    [0.41, 0.4],
    [0.52, 0.16],
    [0.63, 0.46],
    [0.72, 0.38],
    [0.84, 0.66],
    [1, 0.78],
  ] as const;
  let d = `M0 ${f(h * 0.72)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1] as [number, number];
    const [x1, y1] = pts[i] as [number, number];
    d += `C${f(((x0 + x1) / 2) * w)} ${f(y0 * h)} ${f(((x0 + x1) / 2) * w)} ${f(y1 * h)} ${f(x1 * w)} ${f(y1 * h)}`;
  }
  const hut = (x: number, y: number): Part[] =>
    at(
      [
        { d: "M-13 0L-13 -14L0 -26L13 -14L13 0Z", fill: "accent" },
        { rect: [-4, -10, 8, 10], fill: "bg" },
      ],
      x * w,
      y * h,
      { scale: h / 150 },
    );
  return drawn("The way from hut to hut", w, h, [
    { d: `${d}L${f(w)} ${f(h)}L0 ${f(h)}Z`, fill: "muted" },
    { d, stroke: "text", sw: h * 0.012 },
    ...hut(0.1, 0.6),
    ...hut(0.32, 0.28),
    ...hut(0.52, 0.16),
    ...hut(0.72, 0.38),
    ...hut(0.9, 0.7),
  ]);
};
export const folded: Design = {
  outside: (g) => {
    const { W, H, u, s } = g;
    const t = W / 3;
    const m = u * 5;
    return [
      // back, spine, front: folded so that the right third lies on top
      g.stack(
        { x: 0, y: 0, w: t, h: H },
        [
          g.text("What you need", { size: u * 5, font: "display", weight: 400, lh: 1.1 }),
          s.col(
            "List",
            0,
            [
              "Boots that know you",
              "A sheet to sleep in",
              "Cash, the huts have no signal",
              "Two plasters more than last time",
              "Something to share on day three",
            ].map((x) =>
              g.text(x, {
                size: u * 2.4,
                lh: 1.4,
                style: {
                  paddingTop: Math.round(u * 1.5),
                  paddingBottom: Math.round(u * 1.5),
                  ...edge("border"),
                  alignSelf: "stretch",
                },
              }),
            ),
            { alignSelf: "stretch", alignItems: "stretch" },
          ),
          g.text("Book before 1 May and the last night is on the house.", {
            size: u * 2.4,
            lh: 1.45,
            ink: "muted",
          }),
        ],
        { justify: "space-between", name: "Flap", style: padding(Math.round(m)) },
      ),
      g.stack(
        { x: t, y: 0, w: t, h: H },
        [
          g.text("Alpine Huts Association of Val Serra", {
            size: u * 2.6,
            weight: 600,
            lh: 1.4,
            ink: "bg",
          }),
          g.text(
            "Via Molino 8, 7543 Lavin\nhuts@valserra.example\n\nThe bus from the station waits for the train, even when it is late.",
            { size: u * 2.3, lh: 1.55, ink: "bg" },
          ),
        ],
        {
          justify: "flex-end",
          gap: u * 2,
          name: "Back",
          style: { ...padding(Math.round(m)), backgroundColor: token("text") },
        },
      ),
      g.cover(
        "ridges",
        { x: t * 2, y: 0, w: W - t * 2, h: H },
        [
          g.title("Five huts,\nfour days", {
            size: u * 10.4,
            weight: 400,
            lh: 0.98,
            ls: -0.03,
            style: { color: "#FFFFFF" },
          }),
          g.text("Walking in Val Serra\nJune to October", {
            size: u * 2.6,
            lh: 1.45,
            weight: 500,
            style: { color: "#FFFFFF" },
          }),
        ],
        {
          pad: m,
          justify: "space-between",
          shade: [
            ["#1C2A33b8", 0],
            ["#1C2A3322", 55],
            ["#1C2A33c4", 100],
          ],
        },
      ),
    ];
  },
  inside: (g) => {
    const { W, H, u, s } = g;
    const m = u * 5;
    const h = H * 0.34;
    const day = (n: string, way: string, km: string, text: string) =>
      s.col(
        n,
        u * 1.2,
        [
          g.text(n, { size: u * 2.4, weight: 600, ink: g.s.readable("bg", "accent") }),
          g.text(way, { size: u * 4, font: "display", weight: 400, lh: 1.1 }),
          g.text(km, { size: u * 2.2, font: "mono" }),
          g.text(text, { size: u * 2.3, lh: 1.5, ink: "muted" }),
        ],
        { width: 10, flexGrow: 1 },
      );
    return [
      g.head(
        "Up, along, up again, down",
        { x: m, y: m, w: W - m * 2 },
        { size: u * 8.6, weight: 400, lh: 1, ls: -0.03 },
      ),
      g.art(section(W, h), { x: 0, y: H * 0.21, w: W, h }),
      g.block("muted", { x: 0, y: H * 0.21 + h - 1, w: W, h: u * 2 }),
      g.strip(
        { x: m, y: H * 0.21 + h + u * 6, w: W - m * 2, h: H * 0.45 - u * 6 - m },
        [
          day(
            "Day 1",
            "Lavin to Alp Mora",
            "9 km, 720 m up",
            "Forest until noon. The first hut has the best soup, so do not start too late.",
          ),
          day(
            "Day 2",
            "Alp Mora to Fuorcla",
            "11 km, 540 m up",
            "Two lakes. In the second you can swim, briefly.",
          ),
          day(
            "Day 3",
            "Along the ridge",
            "14 km, 310 m up",
            "The long one. You see three countries and hardly anybody.",
          ),
          day(
            "Day 4",
            "Down to Zuort",
            "8 km, 60 m up",
            "Your knees will talk to you. The station sells ice cream.",
          ),
        ],
        { gap: u * 4, align: "flex-start" },
      ),
    ];
  },
};

// ── a repair café ─────────────────────────────────────────────────────────────

export const repairPoster: Design = {
  poster: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    // A toaster, taken apart in a straight line.
    const x = W * 0.5;
    const parts: Part[] = [
      { d: `M${f(x)} ${f(H * 0.24)}L${f(x)} ${f(H * 0.83)}`, stroke: "border", sw: u * 0.35 },
      ...at(
        [
          // bread, still hopeful
          {
            d: "M-90 40L-90 -30C-118 -46 -104 -92 -62 -92L62 -92C104 -92 118 -46 90 -30L90 40Z",
            fill: "pop",
          },
          {
            d: "M-70 26L-70 -34C-88 -46 -80 -74 -54 -74L54 -74C80 -74 88 -46 70 -34L70 26Z",
            fill: "surface",
          },
        ],
        x,
        H * 0.3,
        { scale: u * 0.092 },
      ),
      ...at(
        [
          { d: "M-150 -8L150 -8L150 8L-150 8Z", fill: "text" },
          { rect: [-110, -4, 84, 8], fill: "bg" },
          { rect: [26, -4, 84, 8], fill: "bg" },
        ],
        x,
        H * 0.4,
        { scale: u * 0.1 },
      ),
      ...at(
        [
          { d: "M-120 -46L120 -46L120 46L-120 46Z", stroke: "accent", sw: 7 },
          {
            d: "M-120 -26L120 -26M-120 -6L120 -6M-120 14L120 14M-120 34L120 34",
            stroke: "accent",
            sw: 4,
          },
        ],
        x,
        H * 0.485,
        { scale: u * 0.092 },
      ),
      ...at(
        [
          {
            d: "M-16 0L-10 -14L6 16L22 -16L38 16L54 -16L70 16L80 0L96 0M-16 0L-96 0",
            stroke: "text",
            sw: 8,
          },
        ],
        x,
        H * 0.565,
        { scale: u * 0.1 },
      ),
      ...at(
        [
          {
            d: "M-160 70L-160 -40C-160 -76 -134 -90 -104 -90L104 -90C134 -90 160 -76 160 -40L160 70Z",
            fill: "accent",
          },
          { rect: [120, -30, 60, 18, 9], fill: "text" },
          { d: "M-120 -52C-116 -64 -108 -68 -96 -68L-10 -68", stroke: "surface", sw: 8 },
        ],
        x,
        H * 0.67,
        { scale: u * 0.1 },
      ),
      ...at(
        [
          { rect: [-150, -12, 300, 24, 6], fill: "text" },
          { rect: [-126, 12, 36, 16], fill: "text" },
          { rect: [90, 12, 36, 16], fill: "text" },
        ],
        x,
        H * 0.765,
        { scale: u * 0.1 },
      ),
      ...[-0.2, -0.07, 0.07, 0.2].flatMap((q): Part[] =>
        at(
          [
            { oval: [0, 0, 13, 13], fill: "text" },
            { d: "M-8 0L8 0", stroke: "bg", sw: 4 },
          ],
          x + W * q,
          H * 0.83,
          { scale: u * 0.1, rotate: q * 400 },
        ),
      ),
    ];
    const tag = (t: string, fx: number, fy: number, right = false) =>
      g.put(
        t,
        { x: right ? W * fx - W * 0.24 : W * fx, y: H * fy, w: W * 0.24 },
        { size: u * 2.2, weight: 500, lh: 1.3, align: right ? "right" : "left" },
      );
    return [
      g.art(drawn("A toaster in seven parts", W, H, parts), { x: 0, y: 0, w: W, h: H }),
      g.lines(
        ["It is not broken.", "It is in seven parts."],
        { x: m, y: m, w: W - m * 2, h: H * 0.16 },
        { weight: 800, lh: 0.98, ls: -0.035 },
      ),
      tag("Your bread", 0.7, 0.28),
      tag("Crumbs since 2009", 0.72, 0.475),
      tag("Here it was. A wire for forty cents", 0.32, 0.55, true),
      tag("The lid, quite proud of itself", 0.74, 0.65),
      tag("Four screws. Do not breathe", 0.24, 0.8, true),
      g.strip(
        { x: m, y: H * 0.885, w: W - m * 2, h: H * 0.115 - m * 0.7 },
        [
          g.text("Repair café", {
            size: u * 5,
            font: "display",
            weight: 800,
            lh: 1,
            style: { flexGrow: 1 },
          }),
          s.col("When", 0, [
            g.text("First Saturday of the month, 10 to 2", {
              size: u * 2.4,
              weight: 600,
              align: "right",
            }),
            g.text("Library, ground floor. Bring the thing and the screws", {
              size: u * 2.2,
              align: "right",
            }),
          ]),
        ],
        { align: "flex-end", name: "Foot" },
      ),
    ];
  },
};

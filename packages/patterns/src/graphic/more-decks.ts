import { arches, barChart, bauhaus, donut, lineChart, rings } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

const head = (g: Gfx, kicker: string, heading: string, w = g.W * 0.8) =>
  g.stack(
    { x: g.u * 9, y: g.u * 9, w },
    [
      g.text(kicker, {
        size: g.u * 2.2,
        weight: 700,
        ink: g.s.readable("bg", "accent"),
        upper: true,
        ls: 0.16,
      }),
      g.title(heading, { size: g.u * 7, lh: 1.05 }),
    ],
    { gap: g.u * 1.8, name: "Slide title" },
  );

const foot = (g: Gfx, brand: string, page: number) =>
  g.strip({ x: g.u * 9, y: g.H - g.u * 8, w: g.W - g.u * 18 }, [
    g.text(brand, {
      size: g.u * 1.9,
      weight: 700,
      ink: "muted",
      upper: true,
      ls: 0.18,
      style: { flexGrow: 1 },
    }),
    g.text(String(page).padStart(2, "0"), { size: g.u * 1.9, weight: 700, ink: "muted" }),
  ]);

const REVIEW = "Marlow & Pine · Q4";

export const review: Design = {
  title: (g) => {
    const { W, H, u } = g;
    return [
      g.art(arches(600, 700), { x: W * 0.56, y: H * 0.14, w: W * 0.38, h: H * 0.86 }),
      g.stack(
        { x: u * 9, y: u * 10, w: W * 0.45, h: H - u * 20 },
        [
          g.text("Marlow & Pine", { size: u * 3, weight: 700, upper: true, ls: 0.24 }),
          g.title("The fourth quarter, in review", {
            size: g.fit("quarter,", W * 0.45, u * 12, 0.5),
            weight: 400,
          }),
          g.text("All hands · 9 January", { size: u * 2.8, ink: "muted" }),
        ],
        { justify: "space-between", name: "Cover" },
      ),
    ];
  },
  highlights: (g) => {
    const { W, H, u, s } = g;
    const items: [string, string, string][] = [
      ["38%", "more repeat orders", "The loyalty card did the heavy lifting."],
      ["2", "new shops opened", "Harbour Street and the station kiosk."],
      ["4.8", "average review score", "Up from 4.5 in September."],
    ];
    const col = (W - u * 18 - u * 8) / 3;
    return [
      head(g, "Highlights", "Three things went right"),
      ...items.map(([value, label, note], i) =>
        g.stack(
          { x: u * 9 + i * (col + u * 4), y: H * 0.4, w: col, h: H * 0.44 },
          [
            g.title(value, { size: u * 15, weight: 400, lh: 1 }),
            g.text(label, { size: u * 3.2, weight: 700 }),
            g.text(note, { size: u * 2.4, ink: "muted", lh: 1.4 }),
          ],
          {
            gap: u * 2,
            name: "Highlight",
            style: { backgroundColor: token("surface"), ...padding(Math.round(u * 4)) },
          },
        ),
      ),
      foot(g, REVIEW, 2),
    ];
  },
  revenue: (g) => {
    const { W, H, u, s } = g;
    return [
      head(g, "Revenue", "€1.42M, our best quarter"),
      g.art(barChart([620, 700, 690, 810, 880, 940, 1010, 1090, 1180, 1420], 9, 1100, 500), {
        x: u * 9,
        y: H * 0.36,
        w: W * 0.58,
        h: H * 0.48,
      }),
      g.stack(
        { x: W * 0.7, y: H * 0.36, w: W * 0.3 - u * 9, h: H * 0.48 },
        [
          s.vec(donut([54, 31, 15]), Math.round(u * 24), Math.round(u * 24)),
          ...(["Shops 54%", "Online 31%", "Wholesale 15%"] as const).map((label, i) =>
            s.row("Key", Math.round(u * 1.4), [
              s.box("Swatch", {
                width: Math.round(u * 2),
                height: Math.round(u * 2),
                flexShrink: 0,
                backgroundColor: token((["accent", "pop", "text"] as const)[i]!),
              }),
              g.text(label, { size: u * 2.4 }),
            ]),
          ),
        ],
        { gap: u * 1.6, name: "Channels" },
      ),
      foot(g, REVIEW, 3),
    ];
  },
  timeline: (g) => {
    const { W, H, u, s } = g;
    const steps: [string, string, string][] = [
      ["October", "Menu rewrite", "Cut twelve slow dishes."],
      ["November", "Second oven", "Morning queue halved."],
      ["December", "Gift boxes", "Sold out in nine days."],
      ["January", "Kiosk opens", "Coffee at platform two."],
    ];
    const col = (W - u * 18) / 4;
    return [
      head(g, "Timeline", "What we shipped, and what is next"),
      g.block("accent", { x: u * 9, y: H * 0.52, w: W - u * 18, h: Math.max(2, u * 0.5) }),
      ...steps.map(([month, name, note], i) =>
        g.stack(
          { x: u * 9 + i * col, y: H * 0.52 - u * 1.6, w: col - u * 3 },
          [
            s.box("Marker", {
              width: Math.round(u * 3.6),
              height: Math.round(u * 3.6),
              borderRadius: 9999,
              backgroundColor: token(i === 3 ? "pop" : "accent"),
            }),
            g.text(month, { size: u * 2.2, weight: 700, upper: true, ls: 0.14, ink: "muted" }),
            g.title(name, { size: u * 4, lh: 1.15 }),
            g.text(note, { size: u * 2.4, ink: "muted", lh: 1.4 }),
          ],
          { gap: u * 2.4, name: "Milestone" },
        ),
      ),
      foot(g, REVIEW, 4),
    ];
  },
  next: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    const actions = [
      "Open the station kiosk on 20 January",
      "Hire two weekend bakers",
      "Move wholesale orders online",
    ];
    return [
      g.stack(
        { x: 0, y: 0, w: W * 0.42, h: H },
        [
          g.text("Next quarter", { size: u * 2.4, weight: 700, ink: on, upper: true, ls: 0.16 }),
          g.title("Three promises", {
            size: g.fit("promises", W * 0.3, u * 12, 0.5),
            ink: on,
            weight: 400,
          }),
          g.text("marlowandpine.example", { size: u * 2.2, ink: on }),
        ],
        {
          justify: "space-between",
          name: "Panel",
          style: { backgroundColor: token("accent"), ...padding(Math.round(u * 9)) },
        },
      ),
      g.stack(
        { x: W * 0.48, y: u * 12, w: W * 0.45, h: H - u * 24 },
        actions.map((a, i) =>
          s.col(
            "Promise",
            Math.round(u * 1.5),
            [
              g.title(`0${i + 1}`, {
                size: u * 6,
                weight: 400,
                ink: s.readable("bg", "accent", 3),
              }),
              g.text(a, { size: u * 3.4, weight: 600, lh: 1.3 }),
              s.divider(),
            ],
            { alignSelf: "stretch" },
          ),
        ),
        { justify: "space-between", name: "Promises" },
      ),
    ];
  },
};

const AGENCY = "Studio Norr";

export const proposal: Design = {
  cover: (g) => {
    const { W, H, u, s } = g;
    return [
      g.art(bauhaus(500, Math.round((500 * H) / (W * 0.5)), 4), {
        x: W * 0.5,
        y: 0,
        w: W * 0.5,
        h: H,
      }),
      g.stack(
        { x: u * 8, y: u * 9, w: W * 0.4, h: H - u * 18 },
        [
          g.text(AGENCY, { size: u * 3, weight: 700 }),
          g.title("A new face for Halden Ferries", {
            size: g.fit("Ferries", W * 0.4, u * 13, 0.56),
            lh: 1,
          }),
          g.text("Proposal · January", { size: u * 2.6, ink: "muted" }),
        ],
        { justify: "space-between", name: "Cover" },
      ),
    ];
  },
  brief: (g) => {
    const { W, H, u, s } = g;
    const rows: [string, string][] = [
      ["Who", "Commuters and summer visitors on three fjord routes."],
      ["Problem", "Signs, tickets and boats look like three companies."],
      ["Goal", "One identity people can read from the pier."],
    ];
    return [
      head(g, "The brief", "Make the crossing feel like one company"),
      g.stack(
        { x: u * 9, y: H * 0.4, w: W - u * 18, h: H * 0.46 },
        rows.map(([label, value]) =>
          s.col(
            "Brief row",
            Math.round(u * 2),
            [
              s.divider("text"),
              s.row(
                "Brief text",
                Math.round(u * 4),
                [
                  g.text(label, {
                    size: u * 2.6,
                    weight: 700,
                    upper: true,
                    ls: 0.14,
                    style: { width: Math.round(W * 0.2), flexShrink: 0 },
                  }),
                  g.text(value, { size: u * 4, lh: 1.3, style: { flexGrow: 1 } }),
                ],
                { alignItems: "flex-start" },
              ),
            ],
            { alignSelf: "stretch" },
          ),
        ),
        { justify: "space-between", name: "Brief" },
      ),
      foot(g, AGENCY, 2),
    ];
  },
  idea: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    return [
      g.stack(
        { x: 0, y: 0, w: W, h: H },
        [
          g.text("The idea", { size: u * 2.8, weight: 700, ink: on, upper: true, ls: 0.2 }),
          g.title("The line on the water", {
            size: g.fit("The line on", W - u * 18, u * 22, 0.58),
            ink: on,
            lh: 0.95,
          }),
          g.text("One bold stripe that runs from the timetable to the hull.", {
            size: u * 3.6,
            ink: on,
          }),
        ],
        {
          justify: "space-between",
          name: "Idea",
          style: { backgroundColor: token("accent"), ...padding(Math.round(u * 9)) },
        },
      ),
    ];
  },
  plan: (g) => {
    const { W, H, u, s } = g;
    const phases: [string, string, string, number][] = [
      ["Listen", "Weeks 1–2", "Ride every route, talk to crews.", 20],
      ["Shape", "Weeks 3–6", "Identity, signs and ticket screens.", 55],
      ["Launch", "Weeks 7–10", "Boats, piers and staff guide.", 90],
    ];
    const col = (W - u * 18 - u * 8) / 3;
    return [
      head(g, "Plan", "Ten weeks, three phases"),
      ...phases.map(([name, when, note, percent], i) =>
        g.stack(
          { x: u * 9 + i * (col + u * 4), y: H * 0.38, w: col, h: H * 0.46 },
          [
            s.vec(rings([percent]), Math.round(u * 16), Math.round(u * 16)),
            g.title(name, { size: u * 5 }),
            g.text(when, { size: u * 2.4, weight: 700, ink: s.readable("bg", "accent", 3) }),
            g.text(note, { size: u * 2.6, ink: "muted", lh: 1.4 }),
          ],
          { gap: u * 2.4, name: "Phase" },
        ),
      ),
      foot(g, AGENCY, 4),
    ];
  },
  budget: (g) => {
    const { W, H, u, s } = g;
    const lines: [string, string][] = [
      ["Research and strategy", "€9,000"],
      ["Identity design", "€22,000"],
      ["Wayfinding and tickets", "€14,500"],
      ["Rollout support", "€6,500"],
    ];
    return [
      head(g, "Budget", "Fixed price, paid in three parts", W * 0.7),
      g.stack(
        { x: u * 9, y: H * 0.38, w: W * 0.55, h: H * 0.46 },
        lines.map(([name, price]) =>
          s.col(
            "Budget line",
            Math.round(u * 2),
            [
              s.row("Line", Math.round(u * 2), [
                g.text(name, { size: u * 3, style: { flexGrow: 1 } }),
                g.text(price, { size: u * 3, weight: 700, nowrap: true }),
              ]),
              s.divider(),
            ],
            { alignSelf: "stretch" },
          ),
        ),
        { gap: u * 3, name: "Lines" },
      ),
      g.stack(
        { x: W * 0.68, y: H * 0.38, w: W * 0.32 - u * 9 },
        [
          g.text("Total", { size: u * 2.6, weight: 700, upper: true, ls: 0.14, ink: "muted" }),
          g.title("€52,000", {
            size: g.fitLine("€52,000", W * 0.32 - u * 9, u * 11, 0.62),
            ink: s.readable("bg", "accent", 3),
          }),
          g.text("40% to start, 40% at sign-off, 20% at launch.", {
            size: u * 2.6,
            ink: "muted",
            lh: 1.4,
          }),
          s.vec(
            lineChart([40, 40, 80, 80, 100], 300, 100),
            Math.round(W * 0.2),
            Math.round(u * 12),
          ),
        ],
        { gap: u * 2, name: "Total" },
      ),
      foot(g, AGENCY, 5),
    ];
  },
};

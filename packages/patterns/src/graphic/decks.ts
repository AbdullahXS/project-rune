import { avatar, barChart, blobs, lineChart, sunWaves } from "../art.ts";
import { padding, token } from "../scene.ts";
import type { Design, Gfx } from "./kit.ts";

/** Running footer shared by every content slide. */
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

const slideHead = (g: Gfx, kicker: string, heading: string, w: number) =>
  g.stack(
    { x: g.u * 9, y: g.u * 10, w },
    [
      g.text(kicker, {
        size: g.u * 2.2,
        weight: 700,
        ink: g.s.readable("bg", "accent", 3),
        upper: true,
        ls: 0.16,
      }),
      g.title(heading, { size: g.u * 7, lh: 1.05 }),
    ],
    { gap: g.u * 1.8, name: "Slide title" },
  );

const BRAND = "Tidewell";

export const pitch: Design = {
  title: (g) => {
    const { W, H, u } = g;
    return [
      g.art(blobs(), { x: W - H * 0.89, y: -u * 2, w: H * 1.04, h: H * 1.04 }),
      g.stack(
        { x: u * 9, y: u * 9, w: W * 0.45, h: H - u * 18 },
        [
          g.text(BRAND, { size: u * 2.8, weight: 700, upper: true, ls: 0.3 }),
          g.s.col("Promise", Math.round(u * 3), [
            g.title("Water that looks after itself", {
              size: g.fit("itself", W * 0.5, u * 11, 0.55),
            }),
            g.text("Leak detection for buildings, before the ceiling tells you.", {
              size: u * 3,
              ink: "muted",
            }),
          ]),
          g.text("Seed round · Spring 2027", { size: u * 2.2, ink: "muted" }),
        ],
        { justify: "space-between", name: "Cover" },
      ),
    ];
  },
  problem: (g) => {
    const { W, H, u } = g;
    const col = (W - u * 18 - u * 6) / 3;
    const facts: [string, string][] = [
      ["1 in 4", "buildings reports water damage every year"],
      ["11 days", "is the usual time before a slow leak is noticed"],
      ["€9,400", "average repair once a ceiling gives way"],
    ];
    return [
      slideHead(g, "The problem", "Leaks hide until they are expensive", W * 0.7),
      ...facts.map(([value, label], i) =>
        g.stack(
          { x: u * 9 + i * (col + u * 3), y: H * 0.46, w: col, h: H * 0.36 },
          [
            g.rule(u * 8, u * 0.8, i === 1 ? "pop" : "accent"),
            g.title(value, { size: g.fitLine(value, col, u * 11, 0.56), lh: 1 }),
            g.text(label, { size: u * 2.8, ink: "muted", lh: 1.4 }),
          ],
          { gap: u * 3, name: "Fact" },
        ),
      ),
      foot(g, BRAND, 2),
    ];
  },
  solution: (g) => {
    const { W, H, u, s } = g;
    const steps: [string, string, string][] = [
      ["droplet", "Clip-on sensors", "Listen to pipes without cutting them."],
      ["activity", "Pattern model", "Learns each building's normal night."],
      ["bell", "One clear alert", "Names the riser and the floor."],
    ];
    return [
      slideHead(g, "The solution", "Hear the leak on\u00a0night\u00a0one", W * 0.42),
      g.stack(
        { x: u * 9, y: H * 0.48, w: W * 0.42, h: H * 0.38 },
        steps.map(([icon, name, note]) =>
          s.row(
            "Step",
            Math.round(u * 2.4),
            [
              s.badge(icon, Math.round(u * 8), "surface", "accent"),
              s.col(
                "Step text",
                4,
                [
                  g.text(name, { size: u * 2.8, weight: 700 }),
                  g.text(note, { size: u * 2.2, ink: "muted" }),
                ],
                { flexGrow: 1 },
              ),
            ],
            { alignSelf: "stretch" },
          ),
        ),
        { gap: u * 3, name: "Steps" },
      ),
      g.art(
        sunWaves(),
        { x: W * 0.56, y: u * 10, w: W * 0.44 - u * 9, h: H - u * 22 },
        { borderRadius: Math.round(u * 3), overflow: "hidden", backgroundColor: token("surface") },
      ),
      foot(g, BRAND, 3),
    ];
  },
  traction: (g) => {
    const { W, H, u, s } = g;
    const side = W * 0.24;
    return [
      slideHead(g, "Traction", "Buildings protected, by month", W * 0.7),
      g.art(lineChart([12, 18, 26, 31, 45, 52, 70, 88, 104, 131, 158, 196], 1100, 460), {
        x: u * 9,
        y: H * 0.36,
        w: W - side - u * 24,
        h: H * 0.5,
      }),
      g.stack(
        { x: W - side - u * 9, y: H * 0.36, w: side, h: H * 0.5 },
        (
          [
            ["196", "buildings live"],
            ["38%", "growth each quarter"],
            ["0", "missed leaks in pilots"],
          ] as const
        ).map(([value, label]) =>
          s.card(
            "Metric",
            [
              g.title(value, { size: u * 6, lh: 1 }),
              g.text(label, { size: u * 2.2, ink: "muted" }),
            ],
            { alignSelf: "stretch", flexGrow: 1, ...padding(Math.round(u * 2.4)) },
            4,
          ),
        ),
        { gap: u * 2, name: "Metrics" },
      ),
      foot(g, BRAND, 4),
    ];
  },
  team: (g) => {
    const { W, H, u } = g;
    const people: [string, string, string][] = [
      ["Sofia Marek", "Chief executive", "Ran facilities for 40 sites"],
      ["Deniz Kaya", "Engineering", "Built acoustic sensors for rail"],
      ["Jonas Weber", "Data", "Signal processing, ten years"],
      ["Amara Cole", "Sales", "Sold to property groups in 6 countries"],
    ];
    const col = (W - u * 18 - u * 9) / 4;
    return [
      slideHead(g, "Team", "People who have mopped up before", W * 0.75),
      ...people.map(([name, role, note], i) =>
        g.stack(
          { x: u * 9 + i * (col + u * 3), y: H * 0.44, w: col },
          [
            g.art(avatar(i), { x: 0, y: 0, w: u * 16, h: u * 16 }, { position: "static" }),
            g.text(name, { size: u * 2.8, weight: 700 }),
            g.text(role, { size: u * 2.2, weight: 700, ink: g.s.readable("bg", "accent", 3) }),
            g.text(note, { size: u * 2.1, ink: "muted", lh: 1.4 }),
          ],
          { gap: u * 1.4, name },
        ),
      ),
      foot(g, BRAND, 5),
    ];
  },
  ask: (g) => {
    const { W, H, u, s } = g;
    const on = s.readable("accent", "onAccent");
    return [
      g.stack(
        { x: 0, y: 0, w: W * 0.48, h: H },
        [
          g.text("The ask", { size: u * 2.2, weight: 700, ink: on, upper: true, ls: 0.16 }),
          s.col("Amount", Math.round(u * 2), [
            g.title("€1.8M", { size: g.fitLine("€1.8M", W * 0.34, u * 20, 0.56), ink: on }),
            g.text("18 months of runway to reach 1,000 buildings.", { size: u * 3, ink: on }),
          ]),
          g.text("hello@tidewell.example", { size: u * 2.4, weight: 700, ink: on }),
        ],
        {
          justify: "space-between",
          name: "Ask",
          style: {
            backgroundColor: token("accent"),
            paddingLeft: Math.round(u * 9),
            paddingRight: Math.round(u * 5),
            paddingTop: Math.round(u * 10),
            paddingBottom: Math.round(u * 10),
          },
        },
      ),
      g.stack(
        { x: W * 0.55, y: u * 10, w: W * 0.45 - u * 9, h: H - u * 20 },
        [
          g.title("Where it goes", { size: u * 5 }),
          g.art(
            barChart([45, 30, 15, 10], 0, 640, 320),
            { x: 0, y: 0, w: W * 0.45 - u * 9, h: H * 0.38 },
            { position: "static" },
          ),
          s.row(
            "Uses",
            0,
            ["Engineering 45%", "Sales 30%", "Hardware 15%", "Other 10%"].map((t) =>
              g.text(t, { size: u * 1.8, ink: "muted", align: "center", style: { width: "25%" } }),
            ),
            { alignSelf: "stretch" },
          ),
        ],
        { gap: u * 4, justify: "center", name: "Use of funds" },
      ),
    ];
  },
};

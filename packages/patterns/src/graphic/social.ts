import { bauhaus, bottle, burst, concentric, dots, hoop, quoteMarks, squiggle } from "../art.ts";
import { token } from "../scene.ts";
import type { Design } from "./kit.ts";

export const launch: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const head = H * (H > W * 1.5 ? 0.09 : 0.065);
    const disc = Math.min(W * 0.72, H * 0.5);
    const cy = H * 0.66;
    return [
      g.art(
        concentric(600, 2),
        { x: W - disc * 0.95, y: cy - disc / 2, w: disc, h: disc },
        { opacity: 0.16 },
      ),
      g.art(
        hoop("accent", 100, 1),
        { x: W - disc * 1.12, y: cy - disc * 0.67, w: disc * 1.34, h: disc * 1.34 },
        { opacity: 0.5 },
      ),
      g.art(bottle(), {
        x: W - disc * 0.82 - m * 0.3,
        y: cy - disc * 0.62,
        w: disc * 0.74,
        h: disc * 1.29,
      }),
      g.stack(
        { x: m, y: head, w: W - m * 2 },
        [
          g.tag("New in the range", u * 2.4),
          g.title("Cold brew, bottled.", {
            size: g.fit("bottled.", W * 0.8, u * 12.6, 0.6),
            weight: 800,
          }),
        ],
        { gap: u * 3, name: "Headline" },
      ),
      g.stack(
        { x: m, y: H - u * 27, w: W * 0.36, h: u * 22 },
        [
          g.text("Steeped for eighteen hours. Smooth, bright and ready when you are.", {
            size: u * 2.9,
            ink: "muted",
            lh: 1.35,
          }),
          s.button("Order this week", {
            height: Math.round(u * 8),
            size: Math.round(u * 2.8),
            padX: Math.round(u * 4),
            radius: 9999,
            icon: "arrow-right",
            side: "end",
          }),
        ],
        { gap: u * 3, justify: "flex-end", name: "Details" },
      ),
    ];
  },
};

export const quote: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 10;
    return [
      g.block("surface", { x: u * 5, y: u * 5, w: W - u * 10, h: H - u * 10 }, u * 4),
      g.art(quoteMarks(), { x: m, y: m + (H - W) * 0.18, w: u * 17, h: u * 12 }),
      g.stack(
        {
          x: m,
          y: m + u * 16 + (H - W) * 0.18,
          w: W - m * 2,
          h: H - m * 2 - u * 34 - (H - W) * 0.3,
        },
        [
          g.title("Good design is the quiet part of a very loud day.", {
            size: u * 8.2,
            weight: 400,
            lh: 1.12,
            ls: -0.01,
          }),
        ],
        { justify: "center", name: "Quote" },
      ),
      g.strip(
        { x: m, y: H - m - u * 9, w: W - m * 2 },
        [
          s.badge(
            "user-round",
            Math.round(u * 9),
            "accent",
            s.readable("accent", "onAccent", 3),
            9999,
          ),
          s.col(
            "Attribution",
            4,
            [
              g.text("Imani Osei", { size: u * 3, weight: 700 }),
              g.text("Founder, Kiln & Kind", { size: u * 2.4, ink: "muted" }),
            ],
            { flexGrow: 1 },
          ),
          g.art(squiggle("pop"), { x: 0, y: 0, w: u * 16, h: u * 2.4 }, { position: "static" }),
        ],
        { gap: u * 2.6 },
      ),
    ];
  },
};

export const sale: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const star = u * 30;
    const big = Math.min(W * 0.62, H * 0.45);
    const mid = H * 0.5;
    return [
      g.art(
        dots(8, 8, 24, "text"),
        { x: W - star - u * 13, y: H - star - u * 9, w: u * 20, h: u * 20 },
        { opacity: 0.35 },
      ),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          g.text("Teasel & Ash", { size: u * 3.4, weight: 700, upper: true, ls: 0.2 }),
          g.title("End of season", {
            size: g.fit("season", W - m * 2 - u * 20, u * 13, 0.8),
            weight: 800,
            upper: true,
          }),
        ],
        { gap: u * 1.5, name: "Heading" },
      ),
      g.stack(
        { x: 0, y: mid - big * 0.34, w: W },
        [
          g.text("-40%", {
            size: g.fitLine("-40%", W - m * 2, big * 0.55, 1.02),
            weight: 800,
            font: "display",
            lh: 1,
            ls: -0.05,
            nowrap: true,
          }),
        ],
        { align: "center", name: "Discount" },
      ),
      g.art(burst(400, 18), { x: W - star - u * 4, y: H - star - u * 5, w: star, h: star }),
      g.stack(
        { x: W - star * 0.86 - u * 4, y: H - star * 0.86 - u * 5, w: star * 0.72, h: star * 0.72 },
        [
          g.text("This week", {
            size: u * 3.6,
            weight: 800,
            ink: s.readable("pop", "text", 3),
            upper: true,
            align: "center",
          }),
        ],
        {
          justify: "center",
          align: "center",
          name: "Burst label",
          style: { backgroundColor: token("pop"), borderRadius: 9999 },
        },
      ),
      g.stack(
        { x: m, y: H - u * 28, w: W - m * 2 - star - u * 2, h: u * 22 },
        [
          s.button("Shop the sale", {
            fill: "text",
            ink: "bg",
            height: Math.round(u * 9),
            size: Math.round(u * 3.2),
            padX: Math.round(u * 6),
            radius: 9999,
          }),
          g.text("Linen, knitwear and homeware. Until 31 December.", {
            size: u * 2.8,
            weight: 600,
          }),
        ],
        { justify: "flex-end", gap: u * 3, name: "Offer" },
      ),
    ];
  },
};

export const event: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 6;
    const top = H > W * 1.5 ? H * 0.54 : H * 0.4;
    const cell = (label: string, value: string, x: number, w: number) =>
      g.stack(
        { x, y: H - u * 17, w },
        [
          g.text(label, { size: u * 2.2, weight: 700, ink: "muted", upper: true, ls: 0.1 }),
          g.text(value, { size: u * 3.6, weight: 700, lh: 1.15 }),
        ],
        { gap: u, name: label },
      );
    return [
      g.art(bauhaus(1000, Math.round((1000 * top) / W), 9), { x: 0, y: 0, w: W, h: top }),
      g.stack(
        { x: m, y: top + u * 4, w: W - m * 2 },
        [
          g.tag("Open studios", u * 2.3, "text", "bg"),
          g.title("Makers after dark", {
            size: g.fitLine("Makers after", W - m * 2, u * 10.5, 0.72),
            upper: true,
            lh: 0.95,
          }),
          g.text("Twelve workshops open their doors for one long evening.", {
            size: u * 3,
            ink: "muted",
          }),
        ],
        { gap: u * 2.4, name: "Headline" },
      ),
      g.block("text", { x: m, y: H - u * 20, w: W - m * 2, h: Math.max(2, u * 0.4) }),
      cell("Date", "Fri 16 May", m, u * 26),
      cell("Time", "18:00 – 23:00", m + u * 28, u * 30),
      cell("Place", "Canal Yard", W - m - u * 24, u * 24),
      g.art(hoop("accent", 100, 6), { x: W - m - u * 8, y: top + u * 2, w: u * 8, h: u * 8 }),
      s.box(
        "Pin",
        {
          position: "absolute",
          left: Math.round(W - m - u * 5.75),
          top: Math.round(top + u * 4.25),
          width: Math.round(u * 3.5),
          height: Math.round(u * 3.5),
        },
        [s.icon("map-pin", Math.round(u * 3.5), "accent")],
      ),
    ];
  },
};

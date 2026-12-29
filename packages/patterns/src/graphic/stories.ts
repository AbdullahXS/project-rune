import { concentric, cup, dot, dots, squiggle } from "../art.ts";
import { padding, token } from "../scene.ts";
import { mountains } from "../scenery.ts";
import type { Design } from "./kit.ts";

export const storyDrink: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 8;
    const on = s.readable("accent", "onAccent");
    return [
      g.block("accent", { x: 0, y: H * 0.56, w: W, h: H * 0.44 }),
      g.art(dot("bg"), { x: W * 0.14, y: H * 0.34, w: W * 0.72, h: W * 0.72 }),
      g.stack(
        { x: m, y: H * 0.07, w: W - m * 2 },
        [
          g.tag("Winter menu", u * 3),
          g.title("Cardamom oat latte", {
            size: g.fit("Cardamom", W - m * 2, u * 18, 0.62),
            weight: 400,
            lh: 0.98,
            align: "center",
          }),
        ],
        { align: "center", gap: u * 4, name: "Headline" },
      ),
      g.art(cup(), { x: W * 0.14, y: H * 0.34, w: W * 0.72, h: W * 0.72 }),
      g.stack(
        { x: m, y: H * 0.76, w: W - m * 2, h: H * 0.18 },
        [
          g.text("Slow-steeped spice, steamed oat milk and a little brown sugar.", {
            size: u * 4,
            ink: on,
            align: "center",
            lh: 1.35,
          }),
          g.text("€4.80 · from 1 December", {
            size: u * 4.6,
            weight: 700,
            ink: on,
            align: "center",
          }),
          g.text("Saucer & Rye, Canal Yard", {
            size: u * 2.8,
            ink: on,
            upper: true,
            ls: 0.16,
            align: "center",
          }),
        ],
        {
          align: "center",
          justify: "space-between",
          name: "Offer",
          style: { backgroundColor: token("accent") },
        },
      ),
    ];
  },
};

export const storyCountdown: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 9;
    const ring = W * 0.92;
    const top = H * 0.27;
    return [
      g.art(
        dots(12, 6, 24, "accent"),
        { x: m, y: H * 0.67, w: W - m * 2, h: u * 18 },
        { opacity: 0.25 },
      ),
      g.art(concentric(600, 2), { x: (W - ring) / 2, y: top, w: ring, h: ring }, { opacity: 0.22 }),
      g.stack(
        { x: m, y: H * 0.08, w: W - m * 2 },
        [
          g.text("Night Market returns", {
            size: u * 3.4,
            weight: 700,
            upper: true,
            ls: 0.2,
            align: "center",
          }),
          g.title("Doors open in", { size: u * 8, align: "center" }),
        ],
        { align: "center", gap: u * 3, name: "Headline" },
      ),
      g.stack(
        { x: 0, y: top, w: W, h: ring },
        [
          g.text("12", {
            size: u * 36,
            weight: 800,
            font: "display",
            lh: 0.9,
            ink: s.readable("bg", "accent", 3),
            nowrap: true,
          }),
          g.text("days", { size: u * 7, weight: 700, font: "display", upper: true, ls: 0.3 }),
        ],
        { align: "center", justify: "center", gap: u, name: "Count" },
      ),
      g.stack(
        { x: m, y: H * 0.78, w: W - m * 2, h: H * 0.15 },
        [
          g.text("Saturday 4 January · 17:00 to late", {
            size: u * 3.8,
            weight: 700,
            align: "center",
          }),
          g.text("Old Tram Depot, free entry", { size: u * 3.4, ink: "muted", align: "center" }),
          s.button("Save the date", {
            height: Math.round(u * 11),
            size: Math.round(u * 3.6),
            padX: Math.round(u * 7),
            radius: 9999,
            icon: "calendar",
          }),
        ],
        { align: "center", justify: "space-between", name: "Details" },
      ),
    ];
  },
};

export const storyTravel: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    return [
      g.art(
        mountains(700, Math.round((700 * H * 0.56) / W)),
        { x: 0, y: 0, w: W, h: H * 0.56 },
        { overflow: "hidden" },
      ),
      g.stack(
        { x: 0, y: H * 0.52, w: W, h: H * 0.48 },
        [
          g.text("Slow trains north", {
            size: u * 3.2,
            weight: 700,
            upper: true,
            ls: 0.2,
            ink: s.readable("bg", "accent"),
          }),
          g.title("Eight days in Lofoten", { size: g.fit("Lofoten", W - m * 2, u * 13, 0.6) }),
          g.text("Small groups, red cabins and long evenings by the water.", {
            size: u * 3.8,
            ink: "muted",
            lh: 1.4,
          }),
          g.art(squiggle("pop"), { x: 0, y: 0, w: u * 18, h: u * 3 }, { position: "static" }),
          g.text("From €1,240 · June to August", { size: u * 4.2, weight: 700 }),
          g.text("fernandfjord.example", { size: u * 3, ink: "muted" }),
        ],
        {
          gap: u * 3.2,
          name: "Trip",
          style: {
            backgroundColor: token("bg"),
            borderTopLeftRadius: Math.round(u * 8),
            borderTopRightRadius: Math.round(u * 8),
            ...padding(Math.round(u * 8), Math.round(m)),
          },
        },
      ),
    ];
  },
};

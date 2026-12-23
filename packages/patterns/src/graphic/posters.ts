import { concentric } from "../art.ts";
import type { Design } from "./kit.ts";

export const jazz: Design = {
  artwork: (g) => {
    const { W, H, u, s } = g;
    const m = u * 7;
    const ring = Math.min(W * 0.88, H * 0.62);
    return [
      g.art(
        concentric(600, 12),
        { x: (W - ring) / 2, y: H * 0.475, w: ring, h: ring },
        { opacity: 0.9 },
      ),
      g.block("bg", { x: 0, y: H * 0.69, w: W, h: H * 0.31 }),
      g.stack(
        { x: m, y: m, w: W - m * 2 },
        [
          g.text("The Lantern Room presents", {
            size: u * 2.6,
            weight: 700,
            ink: "muted",
            upper: true,
            ls: 0.22,
          }),
          g.title("Blue Hour", {
            size: g.fit("Blue Hour", W - m * 2, u * 26, 0.3),
            weight: 700,
            lh: 0.9,
          }),
          g.text("an evening of late jazz", {
            size: u * 5,
            italic: true,
            font: "display",
            ink: s.readable("bg", "accent", 3),
          }),
        ],
        { align: "center", gap: u * 2, style: { textAlign: "center" }, name: "Masthead" },
      ),
      g.stack(
        { x: m, y: H * 0.72, w: W - m * 2, h: H * 0.28 - m },
        [
          g.text("Mara Lind Quartet", {
            size: u * 6.4,
            weight: 700,
            font: "display",
            align: "center",
          }),
          g.text("with Tobias Renn and the Night Choir", {
            size: u * 3,
            ink: "muted",
            align: "center",
          }),
          g.rule(u * 14, Math.max(2, u * 0.5)),
          g.text("Saturday 8 February · doors 19:30", {
            size: u * 3.4,
            weight: 700,
            align: "center",
          }),
          g.text("22 Harbour Street · tickets €18 at the door", {
            size: u * 2.6,
            ink: "muted",
            align: "center",
          }),
        ],
        { align: "center", justify: "space-between", gap: u, name: "Line-up" },
      ),
      g.block("accent", { x: 0, y: 0, w: W, h: u * 1.6 }),
    ];
  },
};

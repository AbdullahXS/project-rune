/** What the illustrations share. */
import type { Ink, Part } from "../art.ts";
import type { Design } from "./kit.ts";

/** Drawn for the shape of its sheet, with the short side as 1200. */
export const drawing = (name: string, make: (w: number, h: number) => Part[]): Design => ({
  drawing: (g) => {
    const k = 1200 / Math.min(g.W, g.H);
    const w = Math.round(g.W * k);
    const h = Math.round(g.H * k);
    return [
      g.art({ name, width: w, height: h, parts: make(w, h) }, { x: 0, y: 0, w: g.W, h: g.H }),
    ];
  },
});
export const f = (v: number) => Math.round(v * 10) / 10;
export const sheet = (w: number, h: number, fill: Ink): Part => ({ rect: [0, 0, w, h], fill });
export const disc = (x: number, y: number, r: number, fill: Ink, opacity?: number): Part => ({
  oval: [x, y, r, r],
  fill,
  ...(opacity !== undefined && { opacity }),
});

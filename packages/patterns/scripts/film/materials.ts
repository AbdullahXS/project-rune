/** Balls and dice of the ready materials, fifteen to a sheet, in front of stripes that glass can bend. */
import { MATERIAL_LOOKS, type MaterialLook } from "@rune/document";
import type { ScenePart } from "../../src/film/part-kit.ts";

const KEYS = Object.keys(MATERIAL_LOOKS) as MaterialLook[];
const COLUMNS = 5;
const ROWS = 3;

export function materialSheet(id: string): ScenePart | null {
  const sheet = /^materials-(\d+)$/.exec(id)?.[1];
  if (!sheet) return null;
  const from = (Number(sheet) - 1) * COLUMNS * ROWS;
  return {
    id,
    name: "Materials",
    group: "Look",
    words: "",
    suits: ["three-d"],
    wide: 15,
    tall: 10,
    build(s, parent) {
      const dark = s.paint("matte", "Stripe", "#3b4148");
      for (let i = 0; i < 12; i++)
        s.solid("box", "Stripe", [0.55, 10, 0.1], dark, { parent, at: [-6.9 + i * 1.25, 5, -2] });
      const ink = s.paint("matte", "Ink", "#111111");
      KEYS.slice(from, from + COLUMNS * ROWS).forEach((key, i) => {
        const [x, y] = [-6 + (i % COLUMNS) * 3, 8.4 - Math.floor(i / COLUMNS) * 3.3];
        const look = s.paint(key, MATERIAL_LOOKS[key].label);
        s.solid("sphere", key, [1.9, 1.9, 1.9], look, { parent, at: [x - 0.45, y, 0] });
        const turn = [18, 35, 0] as [number, number, number];
        s.solid("box", key, [1, 1, 1], look, { parent, at: [x + 0.95, y - 0.4, 0.4], turn }, 0.08);
        s.text(
          key,
          MATERIAL_LOOKS[key].label,
          0.42,
          0.02,
          { front: ink, side: ink },
          {
            parent,
            at: [x, y - 1.45, 1],
          },
        );
      });
    },
  };
}
export const MATERIAL_SHEETS = Array.from(
  { length: Math.ceil(KEYS.length / (COLUMNS * ROWS)) },
  (_, i) => ({ id: `materials-${i + 1}` }),
);

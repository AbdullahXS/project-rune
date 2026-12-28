/** New drawings: their layers, and scales that fit the paper. */
import type { Drafting, DraftLayer, DraftUnit } from "@rune/document";
import type { P } from "./geom.ts";
import { SCALES } from "./units.ts";

/** Line widths after ISO 128: outlines twice as wide as everything written about them. */
export const LAYERS: readonly DraftLayer[] = [
  { id: "l_outline", name: "Outline", color: "#111111", width: 0.5, line: "solid" },
  { id: "l_thin", name: "Thin", color: "#111111", width: 0.25, line: "solid" },
  { id: "l_hidden", name: "Hidden edges", color: "#111111", width: 0.25, line: "dashed" },
  { id: "l_centre", name: "Centre lines", color: "#c02020", width: 0.25, line: "centre" },
  { id: "l_hatch", name: "Hatches", color: "#5a5a5a", width: 0.25, line: "solid" },
  { id: "l_dims", name: "Dimensions", color: "#1a56b0", width: 0.25, line: "solid" },
];

export const isImperial = (unit: DraftUnit): boolean => unit === "in" || unit === "ft";

export const blankDrafting = (unit: DraftUnit = "mm"): Drafting => ({
  unit,
  precision: { mm: 1, cm: 1, m: 2, in: 4, ft: 3 }[unit],
  scale: { mm: 1, cm: 10, m: 50, in: 1, ft: 48 }[unit],
  origin: [0, 0],
  textHeight: 2.5,
  ...((unit === "m" || unit === "ft") && { ends: "tick" as const }),
  layers: LAYERS.map((l) => ({ ...l })),
  entities: {},
});

/** The largest usual scale at which something this large (in millimetres) fits on an A3 sheet. */
export function scaleToFit(size: P, unit: DraftUnit, paper: P = [380, 260]): number {
  const need = Math.min(
    Math.max(size[0] / paper[0], size[1] / paper[1]),
    Math.max(size[1] / paper[0], size[0] / paper[1]),
  );
  if (!(need > 0)) return 1;
  const list = [...(isImperial(unit) ? [0.25, 0.5, 1, 2, ...SCALES.imperial] : SCALES.metric)].sort(
    (a, b) => a - b,
  );
  const usual = list.find((s) => s >= need);
  if (usual) return usual;
  // Beyond the usual ones: 1, 2 or 5 times a power of ten.
  const ten = 10 ** Math.floor(Math.log10(need));
  return Math.min(1e6, [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= need) ?? need);
}

import { contrastRatio } from "./color.ts";
import type { PaletteRole } from "./palettes.ts";

export interface PaletteCheck {
  role: string;
  pair: [PaletteRole, PaletteRole];
  ratio: number;
  ok: boolean;
}

const CHECKS: readonly { role: string; pair: [PaletteRole, PaletteRole]; min: number }[] = [
  { role: "text on bg", pair: ["text", "bg"], min: 4.5 },
  { role: "muted on bg", pair: ["muted", "bg"], min: 3 },
  { role: "onAccent on accent", pair: ["onAccent", "accent"], min: 4.5 },
  { role: "border on bg", pair: ["border", "bg"], min: 1.3 },
];

/** Contrast audit of a palette: text/bg and onAccent/accent AA, muted/bg AA-large, border visible. */
export function checkPalette(colors: Record<PaletteRole, string>): PaletteCheck[] {
  return CHECKS.map(({ role, pair, min }) => {
    const ratio = contrastRatio(colors[pair[0]], colors[pair[1]]);
    return { role, pair: [pair[0], pair[1]], ratio, ok: ratio >= min };
  });
}

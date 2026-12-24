/** Lengths on paper. A point is 1/72 inch; a design pixel is `1/ppi` inch. */
export type Unit = "mm" | "cm" | "in" | "pt";

const POINTS: Record<Unit, number> = { mm: 72 / 25.4, cm: 72 / 2.54, in: 72, pt: 1 };

export const toPt = (value: number, unit: Unit): number => value * POINTS[unit];
export const fromPt = (pt: number, unit: Unit): number => pt / POINTS[unit];
export const pxToPt = (px: number, ppi: number): number => (px * 72) / ppi;

/** Common sheets, portrait, in millimetres. */
export const PAPERS = {
  a5: { label: "A5", width: 148, height: 210 },
  a4: { label: "A4", width: 210, height: 297 },
  a3: { label: "A3", width: 297, height: 420 },
  sra3: { label: "SRA3", width: 320, height: 450 },
  letter: { label: "US Letter", width: 215.9, height: 279.4 },
  tabloid: { label: "Tabloid", width: 279.4, height: 431.8 },
} as const;
export type PaperId = keyof typeof PAPERS;

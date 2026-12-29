/** The choices of a print export, kept apart so that the dialog does not load the writer. */
import type { Layout, PaperId } from "@rune/print";

export interface PrintSettings {
  /** Design pixels in an inch of paper. */
  ppi: number;
  /** Millimetres. */
  bleed: number;
  slug: number;
  crop: boolean;
  registration: boolean;
  bars: boolean;
  layout: Layout["type"];
  paper: PaperId;
  /** Millimetres between copies. */
  gap: number;
  repeat: boolean;
  colour: "rgb" | "cmyk";
  inkLimit: number;
  overprint: boolean;
  /** Spot colours and cutting lines as inks of their own. Missing in settings saved earlier: yes. */
  spots?: boolean | undefined;
}

export const DEFAULT_PRINT: PrintSettings = {
  ppi: 96,
  bleed: 3,
  slug: 0,
  crop: true,
  registration: false,
  bars: false,
  layout: "pages",
  paper: "a4",
  gap: 6,
  repeat: true,
  colour: "rgb",
  inkLimit: 300,
  overprint: true,
  spots: true,
};

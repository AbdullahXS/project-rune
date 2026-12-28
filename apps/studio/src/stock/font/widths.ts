/** Reads the advance widths of a font file, as the browser draws it. */
import { COUNT, type Widths } from "./lines.ts";

let probe = 0;

/** Undefined where nothing can be measured. */
export async function widthsOf(bytes: ArrayBuffer | Uint8Array): Promise<Widths | undefined> {
  if (typeof FontFace === "undefined") return undefined;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return undefined;
  const family = `rune-widths-${++probe}`;
  const face = await new FontFace(family, new Uint8Array(bytes).buffer as ArrayBuffer).load();
  document.fonts.add(face);
  try {
    context.font = `1000px "${family}"`;
    context.fontKerning = "none";
    return Array.from({ length: COUNT }, (_, i) =>
      Math.min(
        8000,
        Math.max(0, Math.round(context.measureText(String.fromCharCode(32 + i)).width)),
      ),
    );
  } finally {
    document.fonts.delete(face);
  }
}

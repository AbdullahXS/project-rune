/** What the export check adds from a measured layout: small pictures and what gets flattened. */
import { type ExportSettings, isRaster } from "../export/settings.ts";
import type { MeasuredPage } from "./measure.ts";

/** Enlarging by less than this cannot be seen. */
const ENLARGED = 1.15;

export interface ExportNote {
  id: "small" | "slide-text" | "effects";
  label: string;
  detail: string;
  nodeIds: string[];
}

/** How many output pixels one page pixel becomes. */
function factor(page: MeasuredPage, settings: ExportSettings): number {
  const { width, height, scales } = settings;
  if (width && height) return Math.max(width / page.frame.width, height / page.frame.height);
  if (width) return width / page.frame.width;
  if (height) return height / page.frame.height;
  return Math.max(...scales, 0) || 1;
}

export function exportNotes(
  pages: readonly MeasuredPage[],
  settings: ExportSettings,
): ExportNote[] {
  const { format } = settings;
  const notes: ExportNote[] = [];
  const add = (id: ExportNote["id"], label: string, detail: string, ids: readonly string[]) => {
    const nodeIds = [...new Set(ids)];
    if (nodeIds.length) notes.push({ id, label, detail, nodeIds });
  };
  // Paper has its own, stricter measure in dots per inch.
  if (isRaster(format) && format !== "tiff") {
    add(
      "small",
      "Pictures too small for this size",
      "They have fewer pixels than the exported file needs and will look soft.",
      pages.flatMap((page) =>
        page.pictures
          .filter((p) => p.stretch * factor(page, settings) > ENLARGED)
          .map((p) => p.nodeId),
      ),
    );
  }
  if (format === "pptx") {
    add(
      "slide-text",
      "Text that becomes a picture",
      "Turned, filtered or shadowed text cannot be edited in the presentation.",
      pages.flatMap((page) => page.pictureText),
    );
  }
  if (format === "print") {
    add(
      "effects",
      "Effects that become pictures",
      "Shadows and filters are drawn as pictures in the file.",
      pages.filter((page) => page.frame.safe).flatMap((page) => page.effects),
    );
  }
  return notes;
}

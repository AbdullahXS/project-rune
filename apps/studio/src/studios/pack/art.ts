/** The artwork of each face as a picture: cut out of the page, or a blank with its name. */
import { boundsOf, type Dieline, flat } from "@rune/dielines";
import type { RuneDocument } from "@rune/document";
import { renderPageImage } from "../../editor/export/raster.ts";
import type { Placed } from "./model.ts";

interface Face {
  picture: Blob;
  mask?: Blob;
  width: number;
  height: number;
}
export interface Pictures {
  /** By panel id. */
  faces: Map<string, Face>;
}

const blobOf = (canvas: OffscreenCanvas) => canvas.convertToBlob({ type: "image/png" });

function surface(width: number, height: number) {
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height)),
  );
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser could not create a drawing surface.");
  return { canvas, context };
}

/** The box on its page without its lines. */
async function pageArt(doc: RuneDocument, placed: Placed, side: number, signal?: AbortSignal) {
  if (!placed.pageId) return null;
  const bare: RuneDocument = {
    ...doc,
    nodes: { ...doc.nodes, [placed.lines.id]: { ...placed.lines, hidden: true } },
  };
  const { width, height } = placed.box.style.base;
  if (typeof width !== "number" || typeof height !== "number") return null;
  const { blob } = await renderPageImage(bare, placed.pageId, {
    selection: [placed.box.id],
    width: Math.round((width * side) / Math.max(width, height, 1)),
    ...(signal && { signal }),
  });
  return createImageBitmap(blob);
}

/** `side`: longest side of the whole flat box in pixels. */
export async function picturesOf(
  d: Dieline,
  from: { doc: RuneDocument; placed: Placed } | null,
  side: number,
  signal?: AbortSignal,
): Promise<Pictures> {
  const sheet = from ? await pageArt(from.doc, from.placed, side, signal) : null;
  const k = side / Math.max(d.frame.width, d.frame.height);
  const faces: Pictures["faces"] = new Map();
  try {
    for (const panel of d.net.panels) {
      if (panel.use !== "face") continue;
      signal?.throwIfAborted();
      const box = boundsOf(panel.outline);
      const { canvas, context } = surface(box.width * k, box.height * k);
      const { width, height } = canvas;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      if (sheet) {
        const [sx, sy] = [sheet.width / d.frame.width, sheet.height / d.frame.height];
        context.imageSmoothingQuality = "high";
        context.drawImage(
          sheet,
          (box.x - d.frame.x) * sx,
          (box.y - d.frame.y) * sy,
          box.width * sx,
          box.height * sy,
          0,
          0,
          width,
          height,
        );
      } else {
        const size = Math.min(height * 0.3, (width / panel.name.length) * 1.5, side * 0.05);
        context.fillStyle = "#6b7280";
        context.font = `500 ${size}px "Geist Variable", Geist, sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(panel.name, width / 2, height / 2);
      }
      const made: Face = { picture: await blobOf(canvas), width, height };
      if (panel.outline.some((c) => c[2]) || panel.holes) {
        const cut = surface(width, height);
        cut.context.fillStyle = "#000000";
        cut.context.fillRect(0, 0, width, height);
        cut.context.fillStyle = "#ffffff";
        const path = new Path2D();
        for (const ring of [panel.outline, ...(panel.holes ?? [])]) {
          flat(ring).forEach(([x, y], i) => {
            const at = [(x - box.x) * k, (y - box.y) * k] as const;
            if (i) path.lineTo(...at);
            else path.moveTo(...at);
          });
          path.closePath();
        }
        cut.context.fill(path, "evenodd");
        made.mask = await blobOf(cut.canvas);
      }
      faces.set(panel.id, made);
    }
  } finally {
    sheet?.close();
  }
  return { faces };
}

/** Artwork as a picture: for previews, and where a background has to be pixels. */
import type { RuneDocument, VectorAsset } from "@rune/document";
import { serializeElement, vectorToElement } from "@rune/graphics";

export const tokenColour = (doc: Pick<RuneDocument, "dna">) => (path: string) =>
  doc.dna.color[path.replace(/^color\./, "")]?.value;

export function svgText(asset: VectorAsset, resolve: (path: string) => string | undefined): string {
  // Drawn artwork would stretch; previews and backgrounds keep their proportions.
  return serializeElement(
    vectorToElement({ ...asset, origin: "generated" }, { standalone: true, resolveColor: resolve }),
  );
}

export const svgUrl = (asset: VectorAsset, resolve: (path: string) => string | undefined) =>
  `data:image/svg+xml,${encodeURIComponent(svgText(asset, resolve))}`;

/** Pixels of the artwork with its longest side at `side`. */
export async function rasterise(
  asset: VectorAsset,
  resolve: (path: string) => string | undefined,
  side = 2048,
): Promise<{ blob: Blob; width: number; height: number }> {
  const [, , w, h] = asset.viewBox;
  const k = side / Math.max(w, h, 1);
  const width = Math.max(1, Math.round(w * k));
  const height = Math.max(1, Math.round(h * k));
  const svg = svgText(asset, resolve).replace("<svg", `<svg data-raster="1"`);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
    return {
      blob: await canvas.convertToBlob({ type: "image/webp", quality: 0.95 }),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

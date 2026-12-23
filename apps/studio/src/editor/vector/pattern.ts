/** A seamless tile made from artwork. Whatever crosses an edge comes back in on the other side. */
import type { VectorAsset } from "@rune/document";
import { type ElementNode, element, serializeElement, vectorToElement } from "@rune/graphics";

export interface PatternOptions {
  layout: "grid" | "brick" | "drop";
  /** Width of one motif, in pixels. */
  size: number;
  /** Space between motifs, in percent of the motif. */
  gap: number;
  turn: number;
  /** Every second one turned the other way. */
  alternate: boolean;
  background: string | null;
}

export interface Tile {
  svg: string;
  width: number;
  height: number;
}

/** What is repeated: artwork, or a picture of several elements together. */
export type Motif = VectorAsset | { picture: string };

export function patternTile(
  source: Motif,
  ratio: number,
  options: PatternOptions,
  resolveColor: (path: string) => string | undefined,
  pixels = 1,
): Tile {
  const { layout, size, gap, turn, alternate, background } = options;
  const w = size;
  const h = size / (ratio || 1);
  const stepX = Math.max(1, Math.round(w + (w * gap) / 100));
  const stepY = Math.max(1, Math.round(h + (w * gap) / 100));
  // Shifted rows and alternating turns repeat after two steps.
  const columns = layout === "drop" || alternate ? 2 : 1;
  const rows = layout === "brick" || alternate ? 2 : 1;
  const width = stepX * columns;
  const height = stepY * rows;
  let drawings = 0;
  const motif = (cx: number, cy: number, angle: number): ElementNode => {
    const drawn =
      "picture" in source
        ? element("image", { href: source.picture, preserveAspectRatio: "none" })
        : vectorToElement(source, {
            idPrefix: `p${drawings++}-`,
            resolveColor,
            standalone: true,
          });
    delete drawn.attrs.xmlns;
    Object.assign(drawn.attrs, {
      x: String(-w / 2),
      y: String(-h / 2),
      width: String(w),
      height: String(h),
      overflow: "visible",
    });
    return element("g", { transform: `translate(${cx} ${cy}) rotate(${angle})` }, [drawn]);
  };
  const reach = Math.hypot(w, h) / 2 + 2;
  const out: ElementNode[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = (column + 0.5) * stepX + (layout === "brick" && row % 2 ? stepX / 2 : 0);
      const y = (row + 0.5) * stepY + (layout === "drop" && column % 2 ? stepY / 2 : 0);
      const angle = alternate && (row + column) % 2 ? -turn : turn;
      for (const dx of [-2, -1, 0, 1, 2]) {
        for (const dy of [-2, -1, 0, 1, 2]) {
          const cx = x + dx * width;
          const cy = y + dy * height;
          if (cx + reach < 0 || cx - reach > width || cy + reach < 0 || cy - reach > height) {
            continue;
          }
          out.push(motif(cx, cy, angle));
        }
      }
    }
  }
  const svg = element(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${width} ${height}`,
      width: String(width * pixels),
      height: String(height * pixels),
    },
    [
      ...(background
        ? [element("rect", { width: String(width), height: String(height), fill: background })]
        : []),
      ...out,
    ],
  );
  return { svg: serializeElement(svg), width: width * pixels, height: height * pixels };
}

export const svgUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The tile as a PNG, because repeating pictures are what every export can show. */
export async function tilePng(tile: Tile): Promise<Uint8Array> {
  const image = new Image();
  image.src = svgUrl(tile.svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = tile.width;
  canvas.height = tile.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2d context");
  context.drawImage(image, 0, 0, tile.width, tile.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("Encoding failed");
  return new Uint8Array(await blob.arrayBuffer());
}

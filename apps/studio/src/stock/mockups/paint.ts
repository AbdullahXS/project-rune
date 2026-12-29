/** Lays the picture of a page on a face: filled, whole with its own ground around it, or on cloth. */
import type { FaceSpec } from "./kit.ts";

/** Where the page lies on a face of `w` × `h`, and whether paper shows around it. */
export function lay(
  page: { width: number; height: number },
  w: number,
  h: number,
  kind: FaceSpec["kind"],
): { x: number; y: number; width: number; height: number } {
  const across = w / page.width;
  const down = h / page.height;
  const off = Math.max(across, down) / Math.min(across, down);
  // A screen is filled and shows the top; a sheet of nearly the right shape loses its edge.
  const k = kind === "screen" || off < 1.12 ? Math.max(across, down) : Math.min(across, down);
  const [width, height] = [page.width * k, page.height * k];
  return {
    width,
    height,
    x: (w - width) / 2,
    y: kind === "screen" && height > h ? 0 : (h - height) / 2,
  };
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** The colour most of the edge has, and which share of the edge has it. */
function edgeColour(
  context: CanvasRenderingContext2D,
  w: number,
  h: number,
): { colour: string; share: number } {
  const count = new Map<string, number>();
  const strips = [
    [0, 0, w, 1],
    [0, h - 1, w, 1],
    [0, 0, 1, h],
    [w - 1, 0, 1, h],
  ] as const;
  let all = 0;
  for (const [x, y, sw, sh] of strips) {
    const { data } = context.getImageData(x, y, Math.max(1, sw), Math.max(1, sh));
    for (let i = 0; i < data.length; i += 4 * 7) {
      if ((data[i + 3] as number) < 250) continue;
      const key = [0, 1, 2]
        .map((k) => (data[i + k] as number).toString(16).padStart(2, "0"))
        .join("");
      count.set(key, (count.get(key) ?? 0) + 1);
      all++;
    }
  }
  let best = "ffffff";
  let most = 0;
  for (const [key, n] of count) if (n > most) [best, most] = [key, n];
  return { colour: `#${best}`, share: all ? most / all : 1 };
}

/** Puts `cloth` where the pixels have the colour `ground`; edges in between are mixed. */
export function ontoCloth(data: Uint8ClampedArray, ground: string, cloth: string): void {
  const from = rgb(ground);
  const to = rgb(cloth);
  const [near, far] = [10, 90];
  for (let i = 0; i < data.length; i += 4) {
    const off = Math.hypot(...from.map((c, k) => (data[i + k] as number) - c));
    if (off >= far) continue;
    const x = Math.max(0, (off - near) / (far - near));
    const ink = x * x * (3 - 2 * x);
    for (let k = 0; k < 3; k++)
      data[i + k] = (data[i + k] as number) * ink + (to[k] as number) * (1 - ink);
  }
}

/** The page as it lies on a face of `width` × `height` pixels. */
export function paintFace(
  page: HTMLCanvasElement,
  width: number,
  height: number,
  { kind, cloth }: Pick<FaceSpec, "kind" | "cloth">,
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const context = out.getContext("2d");
  const from = page.getContext("2d");
  if (!context || !from) throw new Error("The browser could not create a drawing surface.");
  const edge = edgeColour(from, page.width, page.height);
  const place = lay(page, width, height, kind);
  context.fillStyle = edge.colour;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(page, place.x, place.y, place.width, place.height);
  // A photograph to the edge stays as it is; a mark on a plain ground is printed without it.
  if (cloth && edge.share > 0.6) {
    const pixels = context.getImageData(0, 0, width, height);
    ontoCloth(pixels.data, edge.colour, cloth);
    context.putImageData(pixels, 0, 0);
  }
  return out;
}

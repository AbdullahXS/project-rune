/** Many pictures on one: sprite sheets for games and web, contact sheets for people. */
import type { Raster } from "./bytes.ts";

export interface Placed {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Shelf packing, tallest first: simple, and close to best for frames of like sizes. */
export function packSprites(
  sizes: readonly { name: string; width: number; height: number }[],
  padding = 2,
): { width: number; height: number; frames: Placed[] } {
  if (!sizes.length) throw new Error("A sheet needs at least one picture.");
  const area = sizes.reduce((n, s) => n + (s.width + padding) * (s.height + padding), 0);
  const widest = Math.max(...sizes.map((s) => s.width));
  const limit = Math.max(widest, Math.ceil(Math.sqrt(area)));
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b]!.height - sizes[a]!.height || a - b);
  const frames: Placed[] = new Array(sizes.length);
  let x = 0;
  let y = 0;
  let shelf = 0;
  let width = 0;
  for (const i of order) {
    const size = sizes[i]!;
    if (x > 0 && x + size.width > limit) {
      x = 0;
      y += shelf + padding;
      shelf = 0;
    }
    frames[i] = { name: size.name, x, y, width: size.width, height: size.height };
    width = Math.max(width, x + size.width);
    x += size.width + padding;
    shelf = Math.max(shelf, size.height);
  }
  return { width, height: y + shelf, frames };
}

/** Copies pictures into one, without blending: places do not overlap. */
export function compose(
  width: number,
  height: number,
  items: readonly { raster: Raster; x: number; y: number }[],
): Raster {
  const data = new Uint8Array(width * height * 4);
  for (const { raster, x, y } of items) {
    for (let row = 0; row < raster.height; row++) {
      if (y + row < 0 || y + row >= height) continue;
      const from = row * raster.width * 4;
      data.set(
        raster.data.subarray(from, from + Math.min(raster.width, width - x) * 4),
        ((y + row) * width + x) * 4,
      );
    }
  }
  return { width, height, data };
}

/** The description game engines and tools expect (the TexturePacker "hash" shape). */
export function spriteJson(
  sheet: { width: number; height: number; frames: readonly Placed[] },
  image: string,
  durations?: readonly number[],
): string {
  return `${JSON.stringify(
    {
      frames: Object.fromEntries(
        sheet.frames.map((f, i) => [
          f.name,
          {
            frame: { x: f.x, y: f.y, w: f.width, h: f.height },
            rotated: false,
            trimmed: false,
            spriteSourceSize: { x: 0, y: 0, w: f.width, h: f.height },
            sourceSize: { w: f.width, h: f.height },
            ...(durations && { duration: durations[i] }),
          },
        ]),
      ),
      meta: {
        app: "Rune",
        image,
        format: "RGBA8888",
        size: { w: sheet.width, h: sheet.height },
        scale: "1",
      },
    },
    null,
    2,
  )}\n`;
}

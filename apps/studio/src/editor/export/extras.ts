/** Icon sets, sprite sheets and contact sheets: several pictures made into one product. */
import { compose, packSprites, type Raster, spriteJson, writeIco } from "@rune/print";
import { encode } from "./encode.ts";
import { rasterOf } from "./vector.ts";

/** Fits a picture into a square, centred, with room around it. */
export function squared(
  source: CanvasImageSource & { width: number; height: number },
  size: number,
  margin = 0,
  background?: string,
): Raster {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d")!;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
  }
  const room = size * (1 - margin * 2);
  const k = Math.min(room / source.width, room / source.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    source,
    (size - source.width * k) / 2,
    (size - source.height * k) / 2,
    source.width * k,
    source.height * k,
  );
  return rasterOf(canvas, size, size);
}

const png = (raster: Raster, signal?: AbortSignal) =>
  encode({ kind: "png", raster, options: {} }, signal);

/** Everything a website or app asks for, from one picture drawn at `draw(size)`. */
export async function iconSet(
  draw: (size: number) => Promise<HTMLCanvasElement>,
  name: string,
  background: string,
  signal?: AbortSignal,
): Promise<Map<string, Uint8Array | string>> {
  const files = new Map<string, Uint8Array | string>();
  const large = await draw(1024);
  const ico = [];
  for (const size of [16, 32, 48, 256]) {
    ico.push({ size, png: await png(squared(large, size), signal) });
  }
  files.set("favicon.ico", writeIco(ico));
  for (const [file, size] of [
    ["favicon-32.png", 32],
    ["icon-192.png", 192],
    ["icon-512.png", 512],
  ] as const) {
    files.set(file, await png(squared(large, size), signal));
  }
  // Phones put their own shape over these two, so the mark keeps clear of the edges.
  files.set("apple-touch-icon.png", await png(squared(large, 180, 0.08, background), signal));
  files.set("icon-maskable-512.png", await png(squared(large, 512, 0.1, background), signal));
  files.set(
    "site.webmanifest",
    `${JSON.stringify(
      {
        name,
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        background_color: background,
        display: "standalone",
      },
      null,
      2,
    )}\n`,
  );
  files.set(
    "head.html",
    '<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" href="/favicon-32.png" type="image/png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">\n',
  );
  return files;
}

export interface Named {
  name: string;
  raster: Raster;
}

export async function spriteSheet(
  pictures: readonly Named[],
  signal?: AbortSignal,
  durations?: readonly number[],
): Promise<Map<string, Uint8Array | string>> {
  const sheet = packSprites(
    pictures.map((p) => ({ name: p.name, width: p.raster.width, height: p.raster.height })),
  );
  if (sheet.width > 16_384 || sheet.height > 16_384) {
    throw new Error("The sheet would be larger than 16 384 pixels a side. Choose a smaller size.");
  }
  const whole = compose(
    sheet.width,
    sheet.height,
    sheet.frames.map((f, i) => ({ raster: pictures[i]!.raster, x: f.x, y: f.y })),
  );
  return new Map<string, Uint8Array | string>([
    ["sprites.png", await png(whole, signal)],
    ["sprites.json", spriteJson(sheet, "sprites.png", durations)],
  ]);
}

/** All pictures on one page, each with its name below. */
export function contactSheet(
  pictures: readonly { name: string; source: HTMLCanvasElement }[],
  title: string,
): HTMLCanvasElement {
  const columns = Math.min(pictures.length, Math.max(2, Math.ceil(Math.sqrt(pictures.length))));
  const cell = 480;
  const gap = 40;
  const label = 32;
  const head = 64;
  const rows = Math.ceil(pictures.length / columns);
  const canvas = document.createElement("canvas");
  canvas.width = columns * cell + (columns + 1) * gap;
  canvas.height = head + rows * (cell + label + gap) + gap;
  if (canvas.height > 16_384) throw new Error("Too many pages for one sheet. Choose fewer.");
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#111111";
  context.textBaseline = "middle";
  context.font = "600 24px system-ui, sans-serif";
  context.fillText(title, gap, gap + 8, canvas.width - gap * 2);
  context.font = "16px system-ui, sans-serif";
  context.textAlign = "center";
  context.imageSmoothingQuality = "high";
  pictures.forEach(({ name, source }, i) => {
    const x = gap + (i % columns) * (cell + gap);
    const y = head + gap + Math.floor(i / columns) * (cell + label + gap);
    const k = Math.min(cell / source.width, cell / source.height, 1);
    const w = source.width * k;
    const h = source.height * k;
    context.strokeStyle = "#d0d0d0";
    context.drawImage(source, x + (cell - w) / 2, y + (cell - h) / 2, w, h);
    context.strokeRect(x + (cell - w) / 2 - 0.5, y + (cell - h) / 2 - 0.5, w + 1, h + 1);
    context.fillStyle = "#444444";
    context.fillText(name, x + cell / 2, y + cell + label / 2, cell);
  });
  return canvas;
}

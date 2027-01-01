import {
  type Asset,
  createId,
  type FontAsset,
  type ImageAsset,
  type MediaAsset,
} from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import { pack, WORKERS_DRAW } from "../../platform/web-canvas.ts";
import { isWideFile } from "../../raw/wide.ts";
import { widthsOf } from "../../stock/font/widths.ts";
import type { EncodeJob } from "./encode.worker.ts";
import { importMedia } from "./media-import.ts";
import { importSceneFile } from "./scene-import.ts";
import {
  type ImageMime,
  looksLikeCamera,
  looksLikeMedia,
  looksLikeSceneFile,
  sniffFont,
  sniffImage,
} from "./sniff.ts";

export const MAX_INPUT_BYTES = 50 * 1024 * 1024;
/** The longest side of a picture that is made smaller. */
export const MAX_DIMENSION = 4096;
/** What the server takes of one picture (services/media.py). Larger ones are made smaller. */
const KEPT = { side: 16_384, pixels: 40_000_000, bytes: 25 * 1024 * 1024 };
/** What the photo editor can hold (MAX_SIDE and MAX_PIXELS of @rune/raster). */
const WHOLE = { side: 16_384, pixels: 100_000_000 };
/** RAW files of cameras: opened by `raw/raw-asset.ts`, loaded when the first one comes. */
const RAW_ACCEPT = [".dng", ".cr2", ".nef", ".arw", ".raf", ".orf", ".rw2", ".pef", ".cr3"];
export const IMAGE_ACCEPT = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  ...RAW_ACCEPT,
];
export const FONT_ACCEPT = [".woff2", ".woff", ".ttf", ".otf"];

/** `note`: for the person to read, although it worked. */
export type ImportResult<T = Asset> =
  { ok: true; asset: T; note?: string } | { ok: false; message: string };

export const assetName = (fileName: string) =>
  fileName
    .replace(/\.[^.]+$/, "")
    .trim()
    .slice(0, 120) || "Untitled";

/** Target size that keeps the aspect ratio within `max` on both sides. */
export function fitWithin(width: number, height: number, max = MAX_DIMENSION) {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** The worker takes the bitmap over; it is closed there. */
function encodeAside(job: EncodeJob): Promise<Blob | null> {
  const worker = new Worker(new URL("./encode.worker.ts", import.meta.url), { type: "module" });
  return new Promise<Blob | null>((done) => {
    worker.onmessage = (e: MessageEvent<Blob | null>) => done(e.data);
    worker.onerror = () => done(null);
    worker.postMessage(job, [job.bitmap]);
  }).finally(() => worker.terminate());
}

function encodeHere({ bitmap, width, height, type, colorSpace }: EncodeJob): Promise<Blob | null> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { colorSpace });
  if (!ctx) throw new Error("No 2d context");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return pack(canvas, type, 0.9, colorSpace);
}

async function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  mime: string,
  colorSpace: PredefinedColorSpace,
) {
  // JPEG stays JPEG; everything else becomes WebP, which keeps transparency.
  const type = mime === "image/jpeg" ? "image/jpeg" : "image/webp";
  const blob = await (WORKERS_DRAW ? encodeAside : encodeHere)({
    bitmap,
    width,
    height,
    type,
    colorSpace,
  });
  if (!blob) throw new Error("Encoding failed");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type as ImageMime };
}

/**
 * Sniffs, decodes and stores an image, made smaller if it is very large. The caller adds the asset.
 * `whole` keeps every pixel of those too, for a photo that is going to be worked on.
 */
export async function importImage(
  file: File,
  { whole = false }: { whole?: boolean } = {},
): Promise<ImportResult<ImageAsset>> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
  if (looksLikeCamera(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) {
    return (await import("../../raw/raw-asset.ts")).importRaw(file);
  }
  if (file.size > MAX_INPUT_BYTES) return fail("is larger than 50 MB.");
  let bytes = new Uint8Array(await file.arrayBuffer());
  let mime = sniffImage(bytes);
  if (!mime) return fail("is not a PNG, JPEG, GIF, WebP or AVIF image.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  } catch {
    return fail("could not be decoded. The file may be damaged.");
  }
  let { width, height } = bitmap;
  const most = whole ? { ...WHOLE, bytes: MAX_INPUT_BYTES } : KEPT;
  let note: string | undefined;
  if (
    Math.max(width, height) > most.side ||
    width * height > most.pixels ||
    bytes.byteLength > most.bytes
  ) {
    if (mime === "image/gif") {
      bitmap.close();
      return fail("is too large. Animated images are not resized; use a smaller GIF.");
    }
    const target = fitWithin(width, height);
    let out: Awaited<ReturnType<typeof encode>>;
    try {
      out = await encode(
        bitmap,
        target.width,
        target.height,
        mime,
        (await isWideFile(file)) ? "display-p3" : "srgb",
      );
    } catch {
      return fail("could not be made smaller. Try a smaller picture.");
    }
    const now = `${target.width} × ${target.height}`;
    note =
      target.width === width
        ? `${file.name}: is a very large file and was compressed.`
        : `${file.name}: is very large and was made smaller, from ${width} × ${height} to ${now} pixels.`;
    ({ width, height } = target);
    bytes = out.bytes;
    mime = out.mime;
  }
  bitmap.close();
  const info = await getPlatform().blobs.put(bytes, mime);
  // Asked of what is stored: a browser that cannot write Display P3 has made sRGB of it.
  const wide = await isWideFile(new Blob([bytes]));
  return {
    ok: true,
    ...(note && { note }),
    asset: {
      id: createId("a"),
      kind: "image",
      name: assetName(file.name),
      origin: "upload",
      ...(wide && { wide: true as const }),
      storage: {
        key: `local/${info.sha256}`,
        mime,
        bytes: info.size,
        width,
        height,
        sha256: info.sha256,
      },
    },
  };
}

export async function importFont(file: File): Promise<ImportResult<FontAsset>> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
  if (file.size > 20 * 1024 * 1024) return fail("is larger than 20 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffFont(bytes);
  if (!mime) return fail("is not a WOFF2, WOFF, TTF or OTF font.");
  try {
    await new FontFace("rune-probe", bytes).load();
  } catch {
    return fail("could not be read as a font.");
  }
  const widths = await widthsOf(bytes).catch(() => undefined);
  const info = await getPlatform().blobs.put(bytes, mime);
  return {
    ok: true,
    asset: {
      id: createId("a"),
      kind: "font",
      name: assetName(file.name),
      ...(widths && { widths: [...widths] }),
      storage: { key: `local/${info.sha256}`, mime, bytes: info.size, sha256: info.sha256 },
    },
  };
}

export async function importFile(
  file: File,
): Promise<ImportResult<ImageAsset | FontAsset | MediaAsset>> {
  if (/\.(woff2?|ttf|otf)$/i.test(file.name) || file.type.startsWith("font/")) {
    return importFont(file);
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (looksLikeSceneFile(head) || /\.obj$/i.test(file.name)) return importSceneFile(file);
  return looksLikeMedia(head) ? importMedia(file) : importImage(file);
}

import { type Asset, createId, type FontAsset, type ImageAsset } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import { type ImageMime, sniffFont, sniffImage } from "./sniff.ts";

export const MAX_INPUT_BYTES = 50 * 1024 * 1024;
/** Larger images are scaled down on import. */
export const MAX_DIMENSION = 4096;
const REENCODE_ABOVE = 8 * 1024 * 1024;
export const IMAGE_ACCEPT = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];
export const FONT_ACCEPT = [".woff2", ".woff", ".ttf", ".otf"];

export type ImportResult<T = Asset> = { ok: true; asset: T } | { ok: false; message: string };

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

async function encode(bitmap: ImageBitmap, width: number, height: number, mime: string) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2d context");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  // JPEG stays JPEG; everything else becomes WebP, which keeps transparency.
  const type = mime === "image/jpeg" ? "image/jpeg" : "image/webp";
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
  if (!blob) throw new Error("Encoding failed");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type as ImageMime };
}

/** Sniffs, decodes, shrinks if needed and stores an image. The caller adds the asset. */
export async function importImage(file: File): Promise<ImportResult<ImageAsset>> {
  const fail = (message: string) => ({ ok: false, message: `${file.name}: ${message}` }) as const;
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
  if (width > MAX_DIMENSION || height > MAX_DIMENSION || bytes.byteLength > REENCODE_ABOVE) {
    if (mime === "image/gif") {
      bitmap.close();
      return fail("is too large. Animated images are not resized; use a smaller GIF.");
    }
    const target = fitWithin(width, height);
    const out = await encode(bitmap, target.width, target.height, mime);
    ({ width, height } = target);
    bytes = out.bytes;
    mime = out.mime;
  }
  bitmap.close();
  const info = await getPlatform().blobs.put(bytes, mime);
  return {
    ok: true,
    asset: {
      id: createId("a"),
      kind: "image",
      name: assetName(file.name),
      origin: "upload",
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
  const info = await getPlatform().blobs.put(bytes, mime);
  return {
    ok: true,
    asset: {
      id: createId("a"),
      kind: "font",
      name: assetName(file.name),
      storage: { key: `local/${info.sha256}`, mime, bytes: info.size, sha256: info.sha256 },
    },
  };
}

export const importFile = (file: File): Promise<ImportResult<ImageAsset | FontAsset>> =>
  /\.(woff2?|ttf|otf)$/i.test(file.name) || file.type.startsWith("font/")
    ? importFont(file)
    : importImage(file);

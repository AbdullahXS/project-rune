/** The part both workers share: answers, reasons in plain words, and pictures packed as files. */
import { CannotOpen, type ImportedFile, type ImportedPicture } from "@rune/import";
import { saveLayers } from "@rune/raster";
import { pack } from "../platform/web-canvas.ts";
import type { Answer, PackedPicture, ReadFile } from "./protocol.ts";

/** Up to here a picture is kept without loss. */
const EXACT = 1_500_000;

async function packed(key: string, from: ImportedPicture): Promise<PackedPicture> {
  if (from.kind === "file") {
    return { key, file: new Blob([from.bytes as Uint8Array<ArrayBuffer>]), wide: false };
  }
  const { width, height, rgba, wide = false, layers } = from;
  const colorSpace: PredefinedColorSpace = wide ? "display-p3" : "srgb";
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { colorSpace });
  if (!context) throw new Error("No 2d context");
  context.putImageData(
    new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height, { colorSpace }),
    0,
    0,
  );
  const file =
    width * height <= EXACT
      ? await canvas.convertToBlob({ type: "image/png" })
      : await pack(canvas, "image/webp", 0.94, colorSpace);
  canvas.width = canvas.height = 0;
  return {
    key,
    file,
    wide,
    ...(layers && {
      layers: await saveLayers(layers.picture, layers.active, null, wide ? "display-p3" : "srgb"),
    }),
  };
}

/** One after the other, and each freed when it is packed. */
export async function ready(file: ImportedFile): Promise<ReadFile> {
  const pictures: PackedPicture[] = [];
  for (const [key, picture] of file.pictures) {
    pictures.push(await packed(key, picture));
    file.pictures.delete(key);
  }
  const { format, name, pages, changes } = file;
  return { format, name, pages, pictures, changes };
}

export function failed(id: number, error: unknown): Answer {
  const e = error as Error & { wrong?: boolean };
  if (e?.name === "NeedsPassword") {
    return { id, ok: false, message: e.message, password: e.wrong ? "wrong" : "needed" };
  }
  if (e instanceof CannotOpen) return { id, ok: false, message: e.message };
  if (e instanceof RangeError || /memory|allocation/i.test(String(e?.message))) {
    return { id, ok: false, message: "There is not enough memory for this file." };
  }
  return { id, ok: false };
}

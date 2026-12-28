/** A small copy of a picture to send: scaled down, cropped as shown, without its hidden details. */
import type { ImageAsset, RuneNode } from "@rune/document";
import { develop } from "../editor/picture/develop.ts";
import { AiProblem, stopped } from "./problem.ts";
import type { Picture } from "./providers/types.ts";

/** Enough to see what a picture shows; more only costs more. */
const SIDE = 768;
/** Decoding needs four bytes a pixel. */
const MOST_PIXELS = 64_000_000;

export async function smallPicture(
  node: RuneNode,
  asset: ImageAsset,
  signal: AbortSignal,
): Promise<Picture> {
  if (signal.aborted) throw stopped();
  const { width, height } = asset.storage;
  if (width * height > MOST_PIXELS) {
    throw new AiProblem(`${asset.name} is too large to look at.`);
  }
  const crop = (node.type === "image" && node.props.crop) || { x: 0, y: 0, width: 1, height: 1 };
  const shown = Math.max(width * crop.width, height * crop.height);
  const scale = Math.min(1, SIDE / shown);
  const max = Math.min(4096, Math.ceil(Math.max(width, height) * scale));
  const made = await develop(asset.storage, {}, { max, mime: "image/webp" }).catch(() => {
    throw new AiProblem(`${asset.name} could not be opened.`);
  });
  if (signal.aborted) throw stopped();
  const bitmap = await createImageBitmap(made.blob);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * crop.width));
  canvas.height = Math.max(1, Math.round(bitmap.height * crop.height));
  const context = canvas.getContext("2d");
  if (!context) throw new AiProblem(`${asset.name} could not be opened.`);
  // JPEG has no transparency, and black would hide dark drawings.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, -bitmap.width * crop.x, -bitmap.height * crop.y);
  bitmap.close();
  // Drawing it anew leaves out the place, the camera and everything else a file may tell.
  const data = canvas.toDataURL("image/jpeg", 0.8);
  return {
    mime: "image/jpeg",
    base64: data.slice(data.indexOf(",") + 1),
    width: canvas.width,
    height: canvas.height,
  };
}

/** The mask while it is being made: a list of steps, played back from the last whole one. */
import { createId, type ImageAsset } from "@rune/document";
import type { Matte } from "@rune/local-ai";
import { getPlatform } from "../platform/index.ts";

export interface Dab {
  /** Pixels of the picture. */
  x: number;
  y: number;
}
export type Step =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "invert" }
  /** A whole mask, or one thing added to or taken from what is there. */
  | { kind: "matte"; matte: Matte; how: "set" | "add" | "take" }
  | { kind: "stroke"; keep: boolean; size: number; dabs: Dab[] };

type Context = OffscreenCanvasRenderingContext2D;

function layerOf(matte: Matte): OffscreenCanvas {
  const { width, height, data } = matte;
  const canvas = new OffscreenCanvas(width, height);
  const image = new ImageData(width, height);
  for (let i = 0; i < data.length; i++) image.data[i * 4 + 3] = data[i] as number;
  (canvas.getContext("2d") as Context).putImageData(image, 0, 0);
  return canvas;
}

/** One round mark with a soft rim. */
function dab(context: Context, { x, y }: Dab, size: number, keep: boolean) {
  const r = size / 2;
  const paint = context.createRadialGradient(x, y, r * 0.75, x, y, r);
  paint.addColorStop(0, "#000");
  paint.addColorStop(1, "transparent");
  context.globalCompositeOperation = keep ? "source-over" : "destination-out";
  context.fillStyle = paint;
  context.fillRect(x - r, y - r, size, size);
}

/** Marks along a line, close enough together to look like one. */
export function between(from: Dab | undefined, to: Dab, size: number): Dab[] {
  if (!from) return [to];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(length / Math.max(1, size / 8)));
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / count;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  });
}

export function play(context: Context, step: Step): void {
  const { width, height } = context.canvas;
  context.globalCompositeOperation = "source-over";
  if (step.kind === "all") {
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
  } else if (step.kind === "none") context.clearRect(0, 0, width, height);
  else if (step.kind === "invert") {
    context.globalCompositeOperation = "source-out";
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, height);
  } else if (step.kind === "stroke") {
    for (const d of step.dabs) dab(context, d, step.size, step.keep);
  } else {
    if (step.how === "set") context.clearRect(0, 0, width, height);
    const layer = layerOf(step.matte);
    if (step.how === "take") context.globalCompositeOperation = "destination-out";
    context.drawImage(layer, 0, 0, width, height);
  }
  context.globalCompositeOperation = "source-over";
}

const whole = (step: Step) =>
  step.kind === "all" || step.kind === "none" || (step.kind === "matte" && step.how === "set");

export function replay(context: Context, steps: readonly Step[]): void {
  play(context, { kind: "none" });
  const from = Math.max(0, steps.findLastIndex(whole));
  for (const step of steps.slice(from)) play(context, step);
}

/** Keeps a mask with the project, as a picture in greys. */
export async function maskAsset(name: string, mask: OffscreenCanvas): Promise<ImageAsset> {
  const { width, height } = mask;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d") as Context;
  const image = (mask.getContext("2d") as Context).getImageData(0, 0, width, height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i + 3] as number;
    data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const { sha256, size } = await getPlatform().blobs.put(
    new Uint8Array(await blob.arrayBuffer()),
    "image/png",
  );
  return {
    id: createId("a"),
    kind: "image",
    name: `${name} mask`.slice(0, 120),
    origin: "generated",
    storage: { key: `local/${sha256}`, mime: "image/png", bytes: size, width, height, sha256 },
  };
}

export function matteCanvas(matte: Matte): OffscreenCanvas {
  const canvas = new OffscreenCanvas(matte.width, matte.height);
  play(canvas.getContext("2d", { willReadFrequently: true }) as Context, {
    kind: "matte",
    matte,
    how: "set",
  });
  return canvas;
}

/** A stored mask as a step to go on from. */
export async function matteOf(file: Blob, width: number, height: number): Promise<Matte> {
  const bitmap = await createImageBitmap(file);
  const context = new OffscreenCanvas(width, height).getContext("2d") as Context;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const grey = context.getImageData(0, 0, width, height).data;
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0; i < data.length; i++) data[i] = grey[i * 4] as number;
  return { width, height, data };
}

export async function fileOf(storage: ImageAsset["storage"]): Promise<Blob> {
  const found = await getPlatform().blobs.get(storage.sha256);
  if (!found) throw new Error("The picture file is missing");
  return new Blob([found.bytes as Uint8Array<ArrayBuffer>], { type: storage.mime });
}

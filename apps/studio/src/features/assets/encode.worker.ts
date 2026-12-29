/** Scales and encodes a picture away from the interface, which a large photo would freeze. */
import { pack } from "../../platform/web-canvas.ts";

export interface EncodeJob {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  type: string;
  colorSpace: PredefinedColorSpace;
}

self.onmessage = async ({ data }: MessageEvent<EncodeJob>) => {
  try {
    const canvas = new OffscreenCanvas(data.width, data.height);
    const ctx = canvas.getContext("2d", { colorSpace: data.colorSpace });
    if (!ctx) throw new Error("No 2d context");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(data.bitmap, 0, 0, data.width, data.height);
    data.bitmap.close();
    self.postMessage(await pack(canvas, data.type, 0.9, data.colorSpace));
  } catch {
    self.postMessage(null);
  }
};

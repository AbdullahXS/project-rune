/** Packs frames into a sheet and encodes it, away from the interface. */
import { type Frame, type Listed, makeSheet, type SheetOptions } from "@rune/sprites";

export interface SheetJob {
  frames: Frame[];
  options: SheetOptions;
}
export type SheetReply =
  | { blob: Blob; width: number; height: number; frames: Listed[]; filled: number }
  | { error: string };

self.onmessage = async ({ data }: MessageEvent<SheetJob>) => {
  const reply = (r: SheetReply) => self.postMessage(r);
  try {
    const made = makeSheet(data.frames, data.options);
    if (!made) return reply({ error: "The frames do not fit. Allow a larger sheet." });
    const { width, height } = made.pixels;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not create a drawing surface.");
    const image = context.createImageData(width, height);
    image.data.set(made.pixels.data);
    context.putImageData(image, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    reply({ blob, width, height, frames: made.frames, filled: made.filled });
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : "The sheet could not be made." });
  }
};

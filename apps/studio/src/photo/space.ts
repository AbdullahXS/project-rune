/**
 * Colours of the open picture. A photograph with more colours than sRGB is worked on in Display P3;
 * what a person picks from the palette stays sRGB and is brought over on its way in.
 */
import { between, type GradientStop, hexToRgb, type Space } from "@rune/raster";
import { isWideFile } from "../raw/wide.ts";
import type { Command } from "./protocol.ts";

const rgb = (from: Space, to: Space, values: readonly number[]): [number, number, number] => {
  const px = Uint8ClampedArray.from([...values.slice(0, 3), 255]);
  between(from, to)?.(px);
  return [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];
};
const toHex = (values: readonly number[]) =>
  `#${values.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** A colour of the picture as the palette writes it. */
export const paletteColour = (space: Space, values: readonly number[]): string =>
  toHex(rgb(space, "srgb", values));

const hexInto = (space: Space, hex: string): string =>
  space === "srgb"
    ? hex
    : toHex(
        rgb(
          "srgb",
          space,
          hexToRgb(hex).map((v) => v * 255),
        ),
      );

/** The arguments of a command with its colours as the picture holds them. */
export function inSpace(space: Space, name: Command, args: readonly unknown[]): unknown[] {
  if (space === "srgb") return [...args];
  switch (name) {
    case "fill":
      return [hexInto(space, args[0] as string), ...args.slice(1)];
    case "bucket":
      return [args[0], hexInto(space, args[1] as string), ...args.slice(2)];
    case "gradient":
      return [
        ...args.slice(0, 3),
        (args[3] as GradientStop[]).map((s) => ({ ...s, color: hexInto(space, s.color) })),
        ...args.slice(4),
      ];
    case "strokeStart": {
      const tool = args[1] as { kind: string; color?: [number, number, number] };
      if (tool.kind !== "paint" || !tool.color) return [...args];
      const color = hexToRgb(hexInto(space, toHex(tool.color.map((v) => Math.round(v * 255)))));
      return [args[0], { ...tool, color }, ...args.slice(2)];
    }
    default:
      return [...args];
  }
}

/** Whether this browser can hold the space at all; an older one answers with sRGB. */
export function holds(space: Space): boolean {
  if (space === "srgb") return true;
  const context = new OffscreenCanvas(1, 1).getContext("2d", { colorSpace: space });
  // A picture made by it says so; one that does not know the word leaves it out.
  return context?.getImageData(0, 0, 1, 1).colorSpace === space;
}

/** The space to work on a picture in. */
export async function workSpace(
  original: Blob,
  layers: { file: Blob; space: Space } | null,
): Promise<Space> {
  // Layers painted by a version that knew only sRGB keep meaning what they meant.
  const wanted = layers ? layers.space : (await isWideFile(original)) ? "display-p3" : "srgb";
  return holds(wanted) ? wanted : "srgb";
}

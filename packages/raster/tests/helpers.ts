import { fromPixels, type Picture, picture, pixelLayer, type Rect } from "../src/index.ts";

/** Pixels from a function of the position: `[r, g, b, a?]`, 0 to 255. */
export function drawn(
  width: number,
  height: number,
  f: (x: number, y: number) => readonly number[],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r = 0, g = 0, b = 0, a = 255] = f(x, y);
      out.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return out;
}
export const layerOf = (
  width: number,
  height: number,
  f: (x: number, y: number) => readonly number[],
  name = "Picture",
) => pixelLayer(name, fromPixels(drawn(width, height, f), { x: 0, y: 0, width, height }, 4));

export const pictureOf = (
  width: number,
  height: number,
  f: (x: number, y: number) => readonly number[],
): Picture => picture(width, height, [layerOf(width, height, f)]);

export const one = (x: number, y: number): Rect => ({ x, y, width: 1, height: 1 });
export const mulberry = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

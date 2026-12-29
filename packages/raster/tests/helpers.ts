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

/** A colour profile as files carry it: a name, three primaries under D50 and one curve. */
function profileOf(name: string, primaries: number[][], gamma: number | "srgb"): Uint8Array {
  const out = new Uint8Array(132 + 7 * 12 + 120 + 60 + 40);
  const v = new DataView(out.buffer);
  const word = (at: number, s: string) =>
    out.set(
      [...s].map((c) => c.charCodeAt(0)),
      at,
    );
  v.setUint32(0, out.length);
  word(16, "RGB XYZ ");
  word(36, "acsp");
  v.setUint32(128, 7);
  let at = 132 + 7 * 12;
  const tag = (i: number, key: string, from: number) => {
    word(132 + i * 12, key);
    v.setUint32(136 + i * 12, from);
  };
  tag(0, "desc", at);
  word(at, "desc");
  v.setUint32(at + 8, name.length + 1);
  word(at + 12, name);
  at += 120;
  primaries.forEach((p, i) => {
    tag(i + 1, ["rXYZ", "gXYZ", "bXYZ"][i] as string, at);
    word(at, "XYZ ");
    p.forEach((n, k) => {
      v.setInt32(at + 8 + k * 4, Math.round(n * 65536));
    });
    at += 20;
  });
  for (const [i, key] of ["rTRC", "gTRC", "bTRC"].entries()) tag(i + 4, key, at);
  if (gamma === "srgb") {
    word(at, "para");
    v.setUint16(at + 8, 3);
    [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].forEach((n, i) => {
      v.setInt32(at + 12 + i * 4, Math.round(n * 65536));
    });
  } else {
    word(at, "curv");
    v.setUint32(at + 8, 1);
    v.setUint16(at + 12, Math.round(gamma * 256));
  }
  return out;
}
export const srgbProfile = () =>
  profileOf(
    "sRGB IEC61966-2.1",
    [
      [0.4361, 0.2225, 0.0139],
      [0.3851, 0.7169, 0.0971],
      [0.1431, 0.0606, 0.7139],
    ],
    "srgb",
  );
export const p3Profile = () =>
  profileOf(
    "Display P3",
    [
      [0.5151, 0.2412, -0.0011],
      [0.292, 0.6922, 0.0419],
      [0.1571, 0.0666, 0.7841],
    ],
    "srgb",
  );
export const adobeRgb = () =>
  profileOf(
    "Adobe RGB (1998)",
    [
      [0.60974, 0.31111, 0.01947],
      [0.20528, 0.62567, 0.06087],
      [0.14919, 0.06322, 0.74457],
    ],
    2.19921875,
  );

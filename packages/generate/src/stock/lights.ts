/** Studio and sky light for 3D scenes, written as Radiance pictures on the device. */

export interface Softbox {
  /** Degrees round the horizon and above it. */
  azimuth: number;
  elevation: number;
  width: number;
  height: number;
  color: [number, number, number];
  power: number;
}

export interface LightRig {
  id: string;
  name: string;
  sky: [number, number, number];
  horizon: [number, number, number];
  floor: [number, number, number];
  boxes: Softbox[];
}

const box = (
  azimuth: number,
  elevation: number,
  width: number,
  height: number,
  power: number,
  color: [number, number, number] = [1, 1, 1],
): Softbox => ({ azimuth, elevation, width, height, power, color });
const rig = (
  name: string,
  sky: LightRig["sky"],
  horizon: LightRig["sky"],
  floor: LightRig["sky"],
  boxes: Softbox[],
): LightRig => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  sky,
  horizon,
  floor,
  boxes,
});
const grey = (v: number): [number, number, number] => [v, v, v];

export const LIGHTS: readonly LightRig[] = [
  rig("Studio soft", grey(0.35), grey(0.5), grey(0.18), [
    box(-40, 40, 60, 40, 4),
    box(70, 15, 30, 50, 1.8),
  ]),
  rig("Studio contrast", grey(0.04), grey(0.06), grey(0.02), [
    box(-60, 30, 25, 50, 12),
    box(140, 20, 12, 60, 6),
  ]),
  rig("Top light", grey(0.1), grey(0.14), grey(0.05), [box(0, 85, 140, 30, 6)]),
  rig("Two strips", grey(0.03), grey(0.04), grey(0.02), [
    box(-90, 5, 10, 80, 9),
    box(90, 5, 10, 80, 9),
  ]),
  rig("Product white", grey(0.9), grey(1), grey(0.6), [box(-30, 50, 70, 40, 2.5)]),
  rig("Warm and cool", grey(0.08), grey(0.1), grey(0.04), [
    box(-70, 25, 40, 40, 6, [1, 0.55, 0.25]),
    box(80, 25, 40, 40, 5, [0.3, 0.55, 1]),
  ]),
  rig("Neon pair", grey(0.02), grey(0.03), grey(0.01), [
    box(-100, 10, 14, 60, 10, [1, 0.15, 0.7]),
    box(100, 10, 14, 60, 10, [0.1, 0.8, 1]),
  ]),
  rig(
    "Clear noon",
    [0.35, 0.55, 1],
    [0.8, 0.88, 1],
    [0.25, 0.2, 0.15],
    [box(30, 65, 7, 7, 90, [1, 0.96, 0.9])],
  ),
  rig(
    "Golden evening",
    [0.25, 0.3, 0.6],
    [1.2, 0.6, 0.3],
    [0.12, 0.08, 0.06],
    [box(-80, 7, 9, 9, 50, [1, 0.6, 0.25])],
  ),
  rig("Overcast sky", grey(0.85), grey(0.7), grey(0.25), []),
  rig("Night", [0.01, 0.015, 0.05], [0.04, 0.05, 0.1], grey(0.01), [
    box(45, 50, 6, 6, 14, [0.7, 0.8, 1]),
  ]),
  rig(
    "Window room",
    [0.14, 0.12, 0.1],
    [0.2, 0.17, 0.14],
    [0.1, 0.07, 0.05],
    [box(-90, 15, 45, 35, 7, [0.95, 0.97, 1])],
  ),
];

const smooth = (t: number) => {
  const k = t < 0 ? 0 : Math.min(t, 1);
  return k * k * (3 - 2 * k);
};

/** Light arriving from a direction, in linear units that may exceed 1. */
export function lightAt(
  rigged: LightRig,
  azimuth: number,
  elevation: number,
): [number, number, number] {
  const up = elevation / 90;
  const toward = up >= 0 ? rigged.sky : rigged.floor;
  const t = smooth(Math.abs(up) * (up >= 0 ? 1.4 : 6));
  const out: [number, number, number] = [0, 1, 2].map(
    (c) => rigged.horizon[c]! + (toward[c]! - rigged.horizon[c]!) * t,
  ) as [number, number, number];
  for (const b of rigged.boxes) {
    const turn = ((((azimuth - b.azimuth) % 360) + 540) % 360) - 180;
    const x = Math.abs(turn * Math.cos((elevation * Math.PI) / 180)) / (b.width / 2);
    const y = Math.abs(elevation - b.elevation) / (b.height / 2);
    const k = smooth((1.25 - Math.max(x, y)) / 0.5);
    if (k > 0) for (let c = 0; c < 3; c++) out[c] = out[c]! + b.color[c]! * b.power * k;
  }
  return out;
}

/** A Radiance .hdr file, equirectangular, flat RGBE scanlines. */
export function radiance(rigged: LightRig, width = 512): Uint8Array<ArrayBuffer> {
  const height = width / 2;
  const header = new TextEncoder().encode(
    `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`,
  );
  const out = new Uint8Array(header.length + width * height * 4);
  out.set(header);
  let at = header.length;
  for (let y = 0; y < height; y++) {
    const elevation = 90 - ((y + 0.5) / height) * 180;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = lightAt(rigged, ((x + 0.5) / width) * 360 - 180, elevation);
      const max = Math.max(r, g, b);
      if (max >= 1e-32) {
        const exp = Math.floor(Math.log2(max)) + 1;
        const scale = 256 / 2 ** exp;
        out[at] = Math.min(255, r * scale);
        out[at + 1] = Math.min(255, g * scale);
        out[at + 2] = Math.min(255, b * scale);
        out[at + 3] = exp + 128;
      }
      at += 4;
    }
  }
  return out;
}

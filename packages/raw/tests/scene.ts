/** A made-up scene with fine detail, edges and strong colours, and a sensor looking at it. */
import type { RawPhoto } from "../src/photo.ts";
import { RGGB } from "../src/photo.ts";
import { dice } from "./make.ts";

/** Linear red, green, blue, 0 to about 0.9, of a place. */
export function scene(x: number, y: number): [number, number, number] {
  const d = Math.hypot(x - 90, y - 70);
  const rings = 0.5 + 0.4 * Math.cos((d * d) / 260);
  if (x > 190) {
    // Slanted stripes of brick and slate, soft at the edges as a lens makes them.
    const t = Math.min(1, Math.max(0, 0.5 + 1.4 * Math.sin((x + y * 0.4) / 4)));
    return [0.15 + 0.55 * t, 0.2 + 0.05 * t, 0.3 - 0.15 * t];
  }
  return [rings * 0.8, rings * 0.7, rings * 0.55];
}

export const XTRANS = [
  1, 1, 0, 1, 1, 2, 1, 1, 2, 1, 1, 0, 2, 0, 1, 0, 2, 1, 1, 1, 2, 1, 1, 0, 1, 1, 0, 1, 1, 2, 0, 2, 1,
  2, 0, 1,
];

export interface Shot {
  width: number;
  height: number;
  see?: (x: number, y: number) => [number, number, number];
  crossed?: boolean;
  /** Variance is `shot` · light + `read`. */
  shot?: number;
  read?: number;
  balance?: [number, number, number];
  more?: Partial<RawPhoto>;
}

/** What a camera with the colours of linear sRGB would have stored: black 512, white 16383. */
export function photograph(o: Shot): RawPhoto {
  const { width, height, see = scene, balance = [2, 1, 1.6] } = o;
  const random = dice(5);
  const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
  const mosaic = o.crossed
    ? { width: 6, height: 6, colours: Uint8Array.from(XTRANS) }
    : RGGB("RGGB");
  const samples = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = mosaic.colours[(y % mosaic.height) * mosaic.width + (x % mosaic.width)]!;
      let v = see(x, y)[c]! / balance[c]!;
      if (o.shot || o.read) v += Math.sqrt(v * (o.shot ?? 0) + (o.read ?? 0)) * gauss();
      samples[y * width + x] = Math.max(0, Math.min(16383, Math.round(512 + v * 15871)));
    }
  }
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic,
    active: { x: 0, y: 0, width, height },
    black: { width: 1, height: 1, values: Float64Array.of(512) },
    white: 16383,
    camera: { make: "Rune", model: "Test" },
    colour: {
      matrices: [
        {
          kelvin: 6504,
          toCamera: [3.2405, -1.5371, -0.4985, -0.9693, 1.876, 0.0416, 0.0556, -0.204, 1.0572].map(
            (v, i) => v / balance[Math.floor(i / 3)]!,
          ),
        },
      ],
      balance,
    },
    orientation: 1,
    baseline: 0,
    lens: null,
    preview: null,
    notes: [],
    ...o.more,
  };
}

/** How near two pictures are, in decibels, inside a border. */
export function near(
  a: ArrayLike<number>[],
  b: ArrayLike<number>[],
  w: number,
  h: number,
  edge = 16,
): number {
  let sum = 0;
  let n = 0;
  for (let c = 0; c < a.length; c++) {
    for (let y = edge; y < h - edge; y++) {
      for (let x = edge; x < w - edge; x++) {
        const d =
          Math.sqrt(Math.max(0, a[c]![y * w + x]!)) - Math.sqrt(Math.max(0, b[c]![y * w + x]!));
        sum += d * d;
        n++;
      }
    }
  }
  return -10 * Math.log10(sum / n);
}

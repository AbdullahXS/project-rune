import type { EmitterPoints } from "@rune/motion";
import { hash } from "@rune/motion";

/** Most points kept of one source. More than its pixels, so particles seldom share a place. */
const MOST = 65536;
const PER_PIXEL = 4;

export interface EmitterPicture {
  /** Premultiplied red, green, blue, opacity; row 0 is the top. */
  pixels: Float32Array;
  width: number;
  height: number;
  /** Where the first pixel's corner lies in the particle layer, and layer pixels per pixel. */
  x: number;
  y: number;
  step: number;
}

/**
 * Points of a drawn layer that give off particles: its pixels in proportion to their opacity, or
 * the pixels on its outline. Sorted by how far along `direction` (degrees) they lie.
 */
export function emitterPoints(
  picture: EmitterPicture,
  from: "edge" | "area",
  direction: number,
): EmitterPoints {
  const { pixels, width, height, step } = picture;
  const alpha = (x: number, y: number) => Math.min(1, pixels[(y * width + x) * 4 + 3] as number);
  const weights = new Float32Array(width * height);
  let most = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) most = Math.max(most, alpha(x, y));
  }
  // Half of the strongest opacity, so a faint layer has an outline too.
  const half = most / 2;
  let total = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = alpha(x, y);
      if (a < 1 / 255) continue;
      // Beyond the buffer nothing is known: a source cut off there has no outline along the cut.
      const outline =
        from === "edge" &&
        a >= half &&
        ((x > 0 && alpha(x - 1, y) < half) ||
          (x < width - 1 && alpha(x + 1, y) < half) ||
          (y > 0 && alpha(x, y - 1) < half) ||
          (y < height - 1 && alpha(x, y + 1) < half));
      const weight = from === "area" ? a : outline ? 1 : 0;
      weights[y * width + x] = weight;
      total += weight;
    }
  }
  const count = total > 1e-3 ? Math.min(MOST, Math.max(1, Math.ceil(total * PER_PIXEL))) : 0;
  const places = new Float32Array(count * 2);
  const colors = new Float32Array(count * 4);
  const along = new Float32Array(count);
  const spread = from === "area" ? 1 : 0.7;
  const stride = total / Math.max(1, count);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < weights.length && n < count; i++) {
    sum += weights[i] as number;
    for (; n < count && (n + 0.5) * stride < sum; n++) {
      const px = (i % width) + 0.5 + (hash(n, 1) - 0.5) * spread;
      const py = Math.floor(i / width) + 0.5 + (hash(n, 2) - 0.5) * spread;
      places[n * 2] = picture.x + px * step;
      places[n * 2 + 1] = picture.y + py * step;
      const a = pixels[i * 4 + 3] as number;
      for (let c = 0; c < 3; c++) {
        colors[n * 4 + c] = Math.min(1, (pixels[i * 4 + c] as number) / a);
      }
      colors[n * 4 + 3] = Math.min(1, a);
    }
  }
  return sorted({ places, colors, along }, n, direction);
}

function sorted(points: EmitterPoints, count: number, direction: number): EmitterPoints {
  const angle = (direction * Math.PI) / 180;
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const way = new Float64Array(count);
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    way[i] = (points.places[i * 2] as number) * dx + (points.places[i * 2 + 1] as number) * dy;
    low = Math.min(low, way[i] as number);
    high = Math.max(high, way[i] as number);
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort(
    (a, b) => (way[a] as number) - (way[b] as number) || a - b,
  );
  const places = new Float32Array(count * 2);
  const colors = new Float32Array(count * 4);
  const along = new Float32Array(count);
  const extent = high - low;
  for (const [to, from] of order.entries()) {
    places.set(points.places.subarray(from * 2, from * 2 + 2), to * 2);
    colors.set(points.colors.subarray(from * 4, from * 4 + 4), to * 4);
    along[to] = extent > 1e-9 ? ((way[from] as number) - low) / extent : 0;
  }
  return { places, colors, along };
}

/**
 * RGB to planar 4:2:0 with the BT.709 matrix in limited range, done here so the file's colour tags
 * are true whatever the browser would have done. Input is display-encoded floats, rows from the top;
 * the dither is applied per plane, so gradients do not band after the conversion either.
 */
export function rgbToI420(
  rgba: Float32Array,
  width: number,
  height: number,
  out = new Uint8Array(width * height + (width * height) / 2),
): Uint8Array {
  if (width % 2 || height % 2) throw new Error("4:2:0 needs even sizes");
  const size = width * height;
  const u = size;
  const v = size + size / 4;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      let cb = 0;
      let cr = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const p = (y + dy) * width + x + dx;
          const r = clamp(rgba[p * 4] as number);
          const g = clamp(rgba[p * 4 + 1] as number);
          const b = clamp(rgba[p * 4 + 2] as number);
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          out[p] = 16 + 219 * l + noise(x + dx, y + dy);
          cb += (b - l) / 1.8556;
          cr += (r - l) / 1.5748;
        }
      }
      const c = (y / 2) * (width / 2) + x / 2;
      const n = noise(x / 2, y / 2);
      out[u + c] = 128 + (224 * cb) / 4 + n;
      out[v + c] = 128 + (224 * cr) / 4 + n;
    }
  }
  return out;
}

/** Interleaved gradient noise in 0.07–0.93: exact values stay exact when truncated. */
export function noise(x: number, y: number): number {
  const f = (v: number) => v - Math.floor(v);
  return 0.07 + 0.86 * f(52.9829189 * f(0.06711056 * x + 0.00583715 * y));
}

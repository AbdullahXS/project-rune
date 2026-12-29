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

/**
 * The same with opacity as a fourth plane. The input is multiplied by its opacity, the colours of the
 * file are not. A pixel that cannot be seen takes the colour of the last seen one beside it, so that
 * neither the halved colour planes nor the encoder draw a dark line around what is there.
 */
export function rgbaToI420A(rgba: Float32Array, width: number, height: number): Uint8Array {
  const size = width * height;
  const straight = new Float32Array(rgba.length);
  const out = new Uint8Array(size * 2.5);
  const alpha = size * 1.5;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let [r, g, b] = [0, 0, 0];
    let first = -1;
    for (let p = row; p < row + width; p++) {
      const a = Math.min(1, Math.max(0, rgba[p * 4 + 3] as number));
      out[alpha + p] = Math.round(a * 255);
      if (a > 1 / 510) {
        r = (rgba[p * 4] as number) / a;
        g = (rgba[p * 4 + 1] as number) / a;
        b = (rgba[p * 4 + 2] as number) / a;
        if (first < 0) first = p;
      }
      straight.set([r, g, b, 1], p * 4);
    }
    for (let p = row; p < first; p++) straight.copyWithin(p * 4, first * 4, first * 4 + 4);
  }
  rgbToI420(straight, width, height, out.subarray(0, alpha));
  return out;
}

/** Interleaved gradient noise in 0.07–0.93: exact values stay exact when truncated. */
export function noise(x: number, y: number): number {
  const f = (v: number) => v - Math.floor(v);
  return 0.07 + 0.86 * f(52.9829189 * f(0.06711056 * x + 0.00583715 * y));
}

/** Blurs over RGBA buffers with colour multiplied by opacity. Beyond an edge the edge repeats. */

export function premultiply(px: Float32Array): void {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] as number;
    if (a >= 1) continue;
    px[i] = (px[i] as number) * a;
    px[i + 1] = (px[i + 1] as number) * a;
    px[i + 2] = (px[i + 2] as number) * a;
  }
}
export function unpremultiply(px: Float32Array): void {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] as number;
    if (a >= 1 || a <= 1e-6) continue;
    px[i] = (px[i] as number) / a;
    px[i + 1] = (px[i + 1] as number) / a;
    px[i + 2] = (px[i + 2] as number) / a;
  }
}

/** One box pass whose width need not be a whole number, along rows or columns of `ch` channels. */
function box(
  from: Float32Array,
  to: Float32Array,
  width: number,
  height: number,
  ch: number,
  down: boolean,
  r: number,
  part: number,
) {
  const k = 1 / (2 * r + 1 + 2 * part);
  // A line is one row; for columns, all of them move together, one row at a time, which the
  // processor's cache prefers.
  const n = down ? height : width;
  const step = down ? width * ch : ch;
  const lanes = down ? width * ch : ch;
  const lines = down ? 1 : height;
  const sum = new Float64Array(lanes);
  for (let line = 0; line < lines; line++) {
    const o = line * width * ch;
    const at = (i: number) => o + (i < 0 ? 0 : i >= n ? n - 1 : i) * step;
    sum.fill(0);
    for (let i = -r; i <= r; i++) {
      const p = at(i);
      for (let c = 0; c < lanes; c++) sum[c] = (sum[c] as number) + (from[p + c] as number);
    }
    for (let i = 0; i < n; i++) {
      const here = o + i * step;
      const before = at(i - r - 1);
      const next = at(i + r + 1);
      const leave = at(i - r);
      for (let c = 0; c < lanes; c++) {
        const s = sum[c] as number;
        const come = from[next + c] as number;
        to[here + c] = (s + part * ((from[before + c] as number) + come)) * k;
        sum[c] = s + come - (from[leave + c] as number);
      }
    }
  }
}

function kernel(px: Float32Array, width: number, height: number, ch: number, sigma: number) {
  const r = Math.max(1, Math.ceil(sigma * 3.5));
  const weights = new Float64Array(r + 1);
  let total = 0;
  for (let i = 0; i <= r; i++) {
    weights[i] = Math.exp(-(i * i) / (2 * sigma * sigma));
    total += (weights[i] as number) * (i ? 2 : 1);
  }
  const other = new Float32Array(px.length);
  const run = (from: Float32Array, to: Float32Array, down: boolean) => {
    const n = down ? height : width;
    const step = (down ? width : 1) * ch;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * ch;
        const i = down ? y : x;
        for (let c = 0; c < ch; c++) {
          let s = (from[p + c] as number) * (weights[0] as number);
          for (let j = 1; j <= r; j++) {
            const back = i - j < 0 ? -i : -j;
            const on = i + j >= n ? n - 1 - i : j;
            s +=
              ((from[p + c + back * step] as number) + (from[p + c + on * step] as number)) *
              (weights[j] as number);
          }
          to[p + c] = s / total;
        }
      }
    }
  };
  run(px, other, false);
  run(other, px, true);
}

/**
 * Gaussian blur, in place. Small ones exactly; large ones as three box passes with the same spread,
 * whose cost does not grow with the radius.
 */
export function gaussian(
  px: Float32Array,
  width: number,
  height: number,
  sigma: number,
  ch = 4,
): void {
  if (sigma < 0.05) return;
  if (sigma < 1.6) {
    kernel(px, width, height, ch, sigma);
    return;
  }
  const v = (sigma * sigma) / 3;
  const r = Math.floor((Math.sqrt(12 * v + 1) - 1) / 2);
  const part = ((2 * r + 1) * (r * (r + 1) - 3 * v)) / (6 * (v - (r + 1) ** 2));
  let a: Float32Array = px;
  let b: Float32Array = new Float32Array(px.length);
  for (const down of [false, false, false, true, true, true]) {
    box(a, b, width, height, ch, down, r, part);
    [a, b] = [b, a];
  }
}

/** Average along a line, in place. */
export function motion(
  px: Float32Array,
  width: number,
  height: number,
  degrees: number,
  distance: number,
): void {
  const reach = Math.round(distance / 2);
  if (reach < 1) return;
  const angle = (degrees * Math.PI) / 180;
  const dx = Math.cos(angle);
  const dy = -Math.sin(angle);
  const across = Math.abs(dx) >= Math.abs(dy);
  const slope = across ? dy / dx : dx / dy;
  const n = across ? width : height;
  const m = across ? height : width;
  const half = Math.max(1, Math.round(reach * Math.max(Math.abs(dx), Math.abs(dy))));
  const bend = Int32Array.from({ length: n }, (_, i) => Math.round(i * slope));
  const out = new Float32Array(px.length);
  const low = Math.min(0, bend[n - 1] as number);
  const high = Math.max(0, bend[n - 1] as number);
  const at = (i: number, line: number) => {
    const a = i < 0 ? 0 : i >= n ? n - 1 : i;
    const w = line + (bend[a] as number);
    const b = w < 0 ? 0 : w >= m ? m - 1 : w;
    return (across ? b * width + a : a * width + b) * 4;
  };
  const k = 1 / (2 * half + 1);
  // Every pixel lies on exactly one of these lines, so one running sum per line is enough.
  for (let line = -high; line < m - low; line++) {
    let r = 0;
    let g = 0;
    let b = 0;
    let alpha = 0;
    for (let i = -half; i <= half; i++) {
      const p = at(i, line);
      r += px[p] as number;
      g += px[p + 1] as number;
      b += px[p + 2] as number;
      alpha += px[p + 3] as number;
    }
    for (let i = 0; i < n; i++) {
      const w = line + (bend[i] as number);
      if (w >= 0 && w < m) {
        const p = (across ? w * width + i : i * width + w) * 4;
        out[p] = r * k;
        out[p + 1] = g * k;
        out[p + 2] = b * k;
        out[p + 3] = alpha * k;
      }
      const come = at(i + half + 1, line);
      const go = at(i - half, line);
      r += (px[come] as number) - (px[go] as number);
      g += (px[come + 1] as number) - (px[go + 1] as number);
      b += (px[come + 2] as number) - (px[go + 2] as number);
      alpha += (px[come + 3] as number) - (px[go + 3] as number);
    }
  }
  px.set(out);
}

/** The round spot of an open lens. Bright points count for more, as they do on film. */
export function lens(
  px: Float32Array,
  width: number,
  height: number,
  radius: number,
  highlights: number,
): void {
  if (radius < 0.5) return;
  const r = Math.ceil(radius);
  const reach = Int32Array.from({ length: 2 * r + 1 }, (_, i) => {
    const y = i - r;
    return Math.floor(Math.sqrt(Math.max(0, (radius + 0.3) ** 2 - y * y)));
  });
  // Running sums of each row: colour, opacity and weight.
  const wide = width + 1;
  const sums = new Float64Array(wide * height * 5);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const o = (y * wide + x) * 5;
      const l = Math.max(px[p] as number, px[p + 1] as number, px[p + 2] as number);
      const t = Math.max(0, Math.min(1, (l - 0.7) / 0.3));
      const w = 1 + highlights * 12 * t * t;
      for (let c = 0; c < 4; c++)
        sums[o + 5 + c] = (sums[o + c] as number) + (px[p + c] as number) * w;
      sums[o + 9] = (sums[o + 4] as number) + w;
    }
  }
  const total = new Float64Array(5);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      total.fill(0);
      for (let i = 0; i <= 2 * r; i++) {
        const row = y + i - r;
        if (row < 0 || row >= height) continue;
        const half = reach[i] as number;
        const a = (row * wide + Math.max(0, x - half)) * 5;
        const b = (row * wide + Math.min(width, x + half + 1)) * 5;
        for (let c = 0; c < 5; c++) {
          total[c] = (total[c] as number) + (sums[b + c] as number) - (sums[a + c] as number);
        }
      }
      const p = (y * width + x) * 4;
      const w = total[4] as number;
      for (let c = 0; c < 4; c++) px[p + c] = (total[c] as number) / w;
    }
  }
}

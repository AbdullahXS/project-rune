/** Corrections computed on the pixels of a picture. Plain maths, run in a worker. */
import type { PictureAdjust } from "@rune/document";

type Rgb = [number, number, number];

export const rgbOf = (hex: string): Rgb => {
  const h = hex.slice(1);
  const full = h.length < 6 ? [...h].map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as Rgb;
};

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Exposure in stops of light; one step of 50 is one stop. Bright ends roll off softly. */
function exposureCurve(amount: number): Float32Array {
  const gain = 2 ** (amount / 50);
  return Float32Array.from({ length: 256 }, (_, i) => {
    const light = toLinear(i / 255) * gain;
    const soft = light <= 0.7 ? light : 0.7 + 0.3 * (1 - Math.exp(-(light - 0.7) / 0.3));
    return toScreen(gain > 1 ? soft : light) * 255;
  });
}

/** Makes one colour transparent, with a soft edge that loses the colour's tint. */
function cutOut(data: Uint8ClampedArray, width: number, height: number, cut: Cut): void {
  const [kr, kg, kb] = rgbOf(cut.color);
  const hard = (cut.tolerance / 100) * 0.75 + 0.004;
  const ramp = (cut.soft / 100) * 0.35 + 0.004;
  const count = width * height;
  const far = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = (data[p] as number) - kr;
    const g = (data[p + 1] as number) - kg;
    const b = (data[p + 2] as number) - kb;
    far[i] = Math.sqrt((2 * r * r + 4 * g * g + 3 * b * b) / 9) / 255;
  }
  let reached: Uint8Array | null = null;
  if (cut.edges) {
    // Only what is joined to the border goes, so the same colour inside the subject stays.
    reached = new Uint8Array(count);
    const queue = new Int32Array(count);
    let head = 0;
    let tail = 0;
    const visit = (i: number) => {
      if (reached?.[i] || (far[i] as number) >= hard + ramp) return;
      (reached as Uint8Array)[i] = 1;
      queue[tail++] = i;
    };
    for (let x = 0; x < width; x++) {
      visit(x);
      visit(count - 1 - x);
    }
    for (let y = 0; y < height; y++) {
      visit(y * width);
      visit(y * width + width - 1);
    }
    while (head < tail) {
      const i = queue[head++] as number;
      const x = i % width;
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i < count - width) visit(i + width);
    }
  }
  for (let i = 0; i < count; i++) {
    if (reached && !reached[i]) continue;
    const alpha = Math.max(0, Math.min(1, ((far[i] as number) - hard) / ramp));
    if (alpha >= 1) continue;
    const p = i * 4;
    data[p + 3] = Math.round((data[p + 3] as number) * alpha);
    if (alpha <= 0.02) continue;
    data[p] = ((data[p] as number) - (1 - alpha) * kr) / alpha;
    data[p + 1] = ((data[p + 1] as number) - (1 - alpha) * kg) / alpha;
    data[p + 2] = ((data[p + 2] as number) - (1 - alpha) * kb) / alpha;
  }
}
type Cut = NonNullable<PictureAdjust["cutout"]>;

/** Adds back what a blurred copy of the brightness lost. */
function sharpen(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const reach = Math.max(1, Math.round(Math.max(width, height) / 1400));
  const size = reach * 2 + 1;
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) {
    const p = i * 4;
    light[i] = luma(data[p] as number, data[p + 1] as number, data[p + 2] as number);
  }
  const pass = (
    from: Float32Array,
    along: number,
    across: number,
    stepA: number,
    stepB: number,
  ) => {
    const to = new Float32Array(from.length);
    for (let b = 0; b < across; b++) {
      const at = (a: number) =>
        from[b * stepB + Math.max(0, Math.min(along - 1, a)) * stepA] as number;
      let sum = 0;
      for (let a = -reach; a <= reach; a++) sum += at(a);
      for (let a = 0; a < along; a++) {
        to[b * stepB + a * stepA] = sum / size;
        sum += at(a + reach + 1) - at(a - reach);
      }
    }
    return to;
  };
  const blurred = pass(pass(light, width, height, 1, width), height, width, width, 1);
  const k = (amount / 100) * 1.8;
  for (let i = 0; i < light.length; i++) {
    const add = ((light[i] as number) - (blurred[i] as number)) * k;
    const p = i * 4;
    data[p] = (data[p] as number) + add;
    data[p + 1] = (data[p + 1] as number) + add;
    data[p + 2] = (data[p + 2] as number) + add;
  }
}

/** The same grain every time, in grains of about the same size on small and large copies. */
function noise(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295 - 0.5;
}

export function adjustPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  a: PictureAdjust,
): void {
  if (a.cutout) cutOut(data, width, height, a.cutout);
  if (a.sharpness) sharpen(data, width, height, a.sharpness);
  const curve = a.exposure ? exposureCurve(a.exposure) : null;
  const high = ((a.highlights ?? 0) / 100) * 0.95;
  const low = ((a.shadows ?? 0) / 100) * 0.95;
  const warm = ((a.temperature ?? 0) / 100) * 0.28;
  const tint = ((a.tint ?? 0) / 100) * 0.2;
  const balance: Rgb = [1 + warm + tint / 2, 1 - tint, 1 - warm + tint / 2];
  const keep = 1 / luma(...balance);
  const vibrance = (a.vibrance ?? 0) / 100;
  const vignette = (a.vignette ?? 0) / 100;
  const grain = ((a.grain ?? 0) / 100) * 90;
  const grainSize = Math.max(1, Math.max(width, height) / 1100);
  const duo = a.duotone;
  const dark = duo ? rgbOf(duo.dark) : null;
  const light = duo ? rgbOf(duo.light) : null;
  const mix = (duo?.amount ?? 0) / 100;
  const plain = !(curve || high || low || warm || tint || vibrance || vignette || grain || mix);
  if (plain) return;

  for (let y = 0; y < height; y++) {
    const dy = (y + 0.5) / height - 0.5;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (data[p + 3] === 0) continue;
      let r = data[p] as number;
      let g = data[p + 1] as number;
      let b = data[p + 2] as number;
      if (curve) {
        r = curve[r] as number;
        g = curve[g] as number;
        b = curve[b] as number;
      }
      if (warm || tint) {
        r *= balance[0] * keep;
        g *= balance[1] * keep;
        b *= balance[2] * keep;
      }
      if (high || low) {
        const l = Math.min(1, luma(r, g, b) / 255);
        const next = l + low * l * (1 - l) ** 3 * 1.6 + high * (1 - l) * l ** 3 * 1.6;
        // Black has no colour to scale, so it is lifted evenly.
        const lift = Math.max(0, low) * 14 * (1 - l) ** 6;
        const k = l > 0.001 ? next / l : 1;
        r = r * k + lift;
        g = g * k + lift;
        b = b * k + lift;
      }
      if (vibrance) {
        const top = Math.max(r, g, b);
        const saturation = top > 0 ? (top - Math.min(r, g, b)) / top : 0;
        // Pale colours move most; strong ones are already there.
        const k = 1 + vibrance * (vibrance > 0 ? (1 - saturation) * 1.3 : 0.4 + 0.6 * saturation);
        const l = luma(r, g, b);
        r = l + (r - l) * k;
        g = l + (g - l) * k;
        b = l + (b - l) * k;
      }
      if (dark && light && mix) {
        const l = Math.max(0, Math.min(1, luma(r, g, b) / 255));
        r += (dark[0] + (light[0] - dark[0]) * l - r) * mix;
        g += (dark[1] + (light[1] - dark[1]) * l - g) * mix;
        b += (dark[2] + (light[2] - dark[2]) * l - b) * mix;
      }
      if (vignette) {
        const dx = (x + 0.5) / width - 0.5;
        const t = Math.max(0, Math.min(1, (Math.sqrt(dx * dx + dy * dy) - 0.25) / 0.46));
        const fall = t * t * (3 - 2 * t) * Math.abs(vignette);
        const goal = vignette > 0 ? 0 : 255;
        r += (goal - r) * fall;
        g += (goal - g) * fall;
        b += (goal - b) * fall;
      }
      if (grain) {
        const l = Math.max(0, Math.min(1, luma(r, g, b) / 255));
        const speck =
          noise(Math.floor(x / grainSize), Math.floor(y / grainSize)) *
          grain *
          (0.35 + 2.6 * l * (1 - l));
        r += speck;
        g += speck;
        b += speck;
      }
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
    }
  }
}

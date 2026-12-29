/**
 * sRGB to four inks. Without a profile the conversion is the plain, documented one: black takes
 * the part the three colours share (K = 1 − max(R, G, B)) and the others are what is left of it,
 * so black is pure black and greys use black ink only. With an ICC output profile its own tables
 * are used (icc.ts). Both are then held to the ink limit by reducing cyan, magenta and yellow.
 */

/** Writes four values from 0 to 1. Input is 0 to 255. */
export type ToCmyk = (r: number, g: number, b: number, out: Float64Array) => void;

export function limitInk(out: Float64Array, limit: number): void {
  const [c, m, y, k] = out as unknown as [number, number, number, number];
  const colours = c + m + y;
  if (colours + k <= limit || colours === 0) return;
  const scale = Math.max(0, limit - k) / colours;
  out[0] = c * scale;
  out[1] = m * scale;
  out[2] = y * scale;
}

export const deviceCmyk: ToCmyk = (r, g, b, out) => {
  const k = 1 - Math.max(r, g, b) / 255;
  const rest = 1 - k;
  out[0] = rest > 0 ? (1 - r / 255 - k) / rest : 0;
  out[1] = rest > 0 ? (1 - g / 255 - k) / rest : 0;
  out[2] = rest > 0 ? (1 - b / 255 - k) / rest : 0;
  out[3] = k;
};

export const withInkLimit =
  (convert: ToCmyk, percent: number): ToCmyk =>
  (r, g, b, out) => {
    convert(r, g, b, out);
    limitInk(out, percent / 100);
  };

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** sRGB to CIE Lab under D50, the meeting place of profiles (Bradford-adapted matrix). */
export function toLab(r: number, g: number, b: number): [number, number, number] {
  const R = linear(r / 255);
  const G = linear(g / 255);
  const B = linear(b / 255);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const fx = f((0.4360747 * R + 0.3850649 * G + 0.1430804 * B) / 0.9642);
  const fy = f(0.2225045 * R + 0.7168786 * G + 0.0606169 * B);
  const fz = f((0.0139322 * R + 0.0971045 * G + 0.7141733 * B) / 0.8249);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

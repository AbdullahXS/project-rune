/** Colours of other programs as `#rrggbb` or `#rrggbbaa`. */
import type { Color } from "ag-psd";

const byte = (v: number) => Math.round(Math.max(0, Math.min(255, v)));
const two = (v: number) => byte(v).toString(16).padStart(2, "0");

export const hex = (r: number, g: number, b: number, a = 1): string =>
  `#${two(r)}${two(g)}${two(b)}${a < 0.999 ? two(a * 255) : ""}`.toUpperCase();

export const withOpacity = (color: string, opacity: number): string => {
  if (opacity >= 0.999 || !color.startsWith("#")) return color;
  const own = color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1;
  return `${color.slice(0, 7)}${two(own * opacity * 255)}`.toUpperCase();
};

/** The usual rough way from ink to light, for files without a profile that can be used. */
export const fromCmyk = (c: number, m: number, y: number, k: number): [number, number, number] => [
  255 * (1 - c) * (1 - k),
  255 * (1 - m) * (1 - k),
  255 * (1 - y) * (1 - k),
];

function fromLab(l: number, a: number, b: number): [number, number, number] {
  const fy = (l + 16) / 116;
  const f = (t: number) => (t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29));
  // Reference white D50, taken straight to sRGB.
  const x = 0.9642 * f(fy + a / 500);
  const y = f(fy);
  const z = 0.8249 * f(fy - b / 200);
  const gamma = (v: number) =>
    255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
  return [
    gamma(3.1339 * x - 1.6169 * y - 0.4906 * z),
    gamma(-0.9788 * x + 1.9161 * y + 0.0335 * z),
    gamma(0.0719 * x - 0.229 * y + 1.4052 * z),
  ];
}

function fromHsb(h: number, s: number, b: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * b * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [f(5), f(3), f(1)];
}

/** Photoshop's colours: 0 to 255 a channel, ink 0 to 255 of paper, grey 0 to 255. */
export function psdColour(c: Color | undefined, opacity = 1): string | null {
  if (!c) return null;
  if ("fr" in c) return hex(c.fr * 255, c.fg * 255, c.fb * 255, opacity);
  if ("r" in c) return hex(c.r, c.g, c.b, opacity);
  if ("h" in c) return hex(...fromHsb(c.h * 360, c.s, c.b), opacity);
  if ("l" in c) return hex(...fromLab(c.l * 100, c.a * 128, c.b * 128), opacity);
  if ("c" in c) return hex(...fromCmyk(c.c / 255, c.m / 255, c.y / 255, c.k / 255), opacity);
  if ("k" in c) return hex(c.k, c.k, c.k, opacity);
  return null;
}

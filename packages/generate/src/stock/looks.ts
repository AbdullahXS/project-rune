/** Colour looks written by us, as arithmetic that can be baked into a 3D LUT. */

export interface Grade {
  /** Stops. */
  exposure?: number;
  contrast?: number;
  saturation?: number;
  /** -1 cool to 1 warm. */
  temperature?: number;
  /** -1 green to 1 magenta. */
  tint?: number;
  /** Raises black. */
  fade?: number;
  gamma?: number;
  /** Colour added to the dark and light parts, as hex and strength. */
  shadows?: [string, number];
  highlights?: [string, number];
  mono?: boolean;
  /** Red, green and blue shares of grey in black and white. */
  filter?: [number, number, number];
  /** Skips the bright-bleach step: keeps silver-like contrast. */
  bleach?: number;
}

export interface Look {
  id: string;
  name: string;
  grade: Grade;
}

const look = (name: string, grade: Grade): Look => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  grade,
});

export const LOOKS: readonly Look[] = [
  look("Clean boost", { contrast: 0.12, saturation: 1.1 }),
  look("Vivid", { contrast: 0.18, saturation: 1.35 }),
  look("Muted", { saturation: 0.7, contrast: -0.05, fade: 0.04 }),
  look("Matte", { fade: 0.1, contrast: -0.08 }),
  look("Deep matte", { fade: 0.14, contrast: 0.12, saturation: 0.85 }),
  look("Warm day", { temperature: 0.35, exposure: 0.1, saturation: 1.08 }),
  look("Cool day", { temperature: -0.35, saturation: 1.02 }),
  look("Golden hour", {
    temperature: 0.5,
    tint: 0.08,
    highlights: ["#FFB347", 0.18],
    contrast: 0.08,
  }),
  look("Blue hour", { temperature: -0.45, exposure: -0.15, shadows: ["#14276B", 0.25] }),
  look("Teal and orange", {
    shadows: ["#0F6E7A", 0.28],
    highlights: ["#FF9A4D", 0.22],
    contrast: 0.14,
  }),
  look("Summer film", {
    temperature: 0.2,
    fade: 0.06,
    saturation: 1.12,
    highlights: ["#FFE7A8", 0.15],
  }),
  look("Winter film", { temperature: -0.22, fade: 0.07, saturation: 0.82 }),
  look("Faded print", { fade: 0.16, saturation: 0.72, temperature: 0.15 }),
  look("Old album", { fade: 0.12, saturation: 0.45, temperature: 0.45, tint: -0.05 }),
  look("Cross process", {
    shadows: ["#1B3A8A", 0.22],
    highlights: ["#E8E05A", 0.25],
    contrast: 0.22,
    saturation: 1.2,
  }),
  look("Bleach bypass", { bleach: 0.7, saturation: 0.65, contrast: 0.15 }),
  look("Forest", { shadows: ["#0E3B22", 0.25], saturation: 0.9, tint: -0.2, contrast: 0.08 }),
  look("Desert", { temperature: 0.4, highlights: ["#E9B27A", 0.2], saturation: 0.88 }),
  look("Ocean", { shadows: ["#003B5C", 0.25], highlights: ["#A8F0E6", 0.14], temperature: -0.15 }),
  look("Rose", { tint: 0.3, highlights: ["#FFC2D4", 0.18], fade: 0.05 }),
  look("Lavender", { shadows: ["#3A2466", 0.22], highlights: ["#E3D4FF", 0.16], saturation: 0.95 }),
  look("Neon night", {
    shadows: ["#24106B", 0.32],
    highlights: ["#FF4FD8", 0.14],
    contrast: 0.2,
    saturation: 1.3,
  }),
  look("Sodium street", { temperature: 0.55, tint: -0.12, exposure: -0.1, contrast: 0.2 }),
  look("Overcast lift", { exposure: 0.25, contrast: 0.14, temperature: 0.12, saturation: 1.1 }),
  look("Bright and airy", {
    exposure: 0.4,
    contrast: -0.1,
    fade: 0.05,
    saturation: 0.95,
    gamma: 1.1,
  }),
  look("Low key", { exposure: -0.35, contrast: 0.25, saturation: 0.9 }),
  look("High contrast", { contrast: 0.4 }),
  look("Soft contrast", { contrast: -0.2, saturation: 0.95 }),
  look("Food warm", { temperature: 0.22, saturation: 1.22, contrast: 0.1, exposure: 0.08 }),
  look("Skin soft", {
    temperature: 0.1,
    contrast: -0.08,
    fade: 0.03,
    highlights: ["#FFD9C7", 0.1],
  }),
  look("Product crisp", { contrast: 0.22, saturation: 1.06, exposure: 0.08 }),
  look("Silver", { mono: true, contrast: 0.1 }),
  look("Noir", { mono: true, contrast: 0.45, exposure: -0.15 }),
  look("Soft grey", { mono: true, contrast: -0.15, fade: 0.1 }),
  look("Red filter", { mono: true, filter: [0.8, 0.18, 0.02], contrast: 0.2 }),
  look("Green filter", { mono: true, filter: [0.15, 0.75, 0.1], contrast: 0.08 }),
  look("Blue filter", { mono: true, filter: [0.05, 0.2, 0.75] }),
  look("Sepia", { mono: true, shadows: ["#4A2C12", 0.3], highlights: ["#F5DDB0", 0.35] }),
  look("Selenium", {
    mono: true,
    shadows: ["#2B2140", 0.3],
    highlights: ["#EFE8E4", 0.15],
    contrast: 0.12,
  }),
  look("Cyanotype", { mono: true, shadows: ["#08306B", 0.65], highlights: ["#DCEBFF", 0.4] }),
  look("Two-tone punch", {
    mono: true,
    shadows: ["#2D0A4E", 0.6],
    highlights: ["#FFD166", 0.6],
    contrast: 0.25,
  }),
  look("Autumn", {
    temperature: 0.3,
    tint: 0.1,
    shadows: ["#3B1F0A", 0.2],
    saturation: 1.1,
    contrast: 0.1,
  }),
];

const unit = (v: number) => (v < 0 ? 0 : Math.min(v, 1));
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const hexUnit = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** A function that applies the grade to one colour with channels in 0..1. */
export function grader(
  grade: Grade,
): (r: number, g: number, b: number) => [number, number, number] {
  const gain = 2 ** (grade.exposure ?? 0);
  const warm = (grade.temperature ?? 0) * 0.12;
  const tint = (grade.tint ?? 0) * 0.08;
  const contrast = 1 + (grade.contrast ?? 0);
  const saturation = grade.mono ? 0 : (grade.saturation ?? 1);
  const fade = grade.fade ?? 0;
  const gamma = 1 / (grade.gamma ?? 1);
  const [fr, fg, fb] = grade.filter ?? [0.2126, 0.7152, 0.0722];
  const shadow = grade.shadows && { c: hexUnit(grade.shadows[0]), k: grade.shadows[1] };
  const light = grade.highlights && { c: hexUnit(grade.highlights[0]), k: grade.highlights[1] };
  return (r0, g0, b0) => {
    let r = unit(r0 * gain * (1 + warm + tint / 2));
    let g = unit(g0 * gain * (1 - tint));
    let b = unit(b0 * gain * (1 - warm + tint / 2));
    const grey = grade.mono ? fr * r + fg * g + fb * b : luma(r, g, b);
    r = grey + (r - grey) * saturation;
    g = grey + (g - grey) * saturation;
    b = grey + (b - grey) * saturation;
    if (grade.bleach) {
      // Overlay with its own grey.
      const over = (v: number) => (grey < 0.5 ? 2 * v * grey : 1 - 2 * (1 - v) * (1 - grey));
      r += (over(r) - r) * grade.bleach;
      g += (over(g) - g) * grade.bleach;
      b += (over(b) - b) * grade.bleach;
    }
    const curve = (v: number) => {
      // Contrast as a blend with an S curve, so black and white stay put.
      const x = unit(v) ** gamma;
      const s = x * x * (3 - 2 * x);
      return contrast >= 1 ? x + (s - x) * (contrast - 1) * 2 : 0.5 + (x - 0.5) * contrast;
    };
    r = curve(r);
    g = curve(g);
    b = curve(b);
    const level = unit(luma(r, g, b));
    for (const [tone, weight] of [
      [shadow, (1 - level) ** 2],
      [light, level ** 2],
    ] as const) {
      if (!tone) continue;
      // Soft light towards the tone's colour.
      const k = tone.k * weight * 2;
      const [tr, tg, tb] = tone.c;
      const mean = (tr + tg + tb) / 3;
      r += (tr - mean) * k;
      g += (tg - mean) * k;
      b += (tb - mean) * k;
    }
    return [unit(fade + r * (1 - fade)), unit(fade + g * (1 - fade)), unit(fade + b * (1 - fade))];
  };
}

/** The look as a .cube 3D LUT, red changing fastest. */
export function cube(entry: Look, size = 33): string {
  const apply = grader(entry.grade);
  const lines = [`TITLE "${entry.name}"`, `LUT_3D_SIZE ${size}`];
  const step = 1 / (size - 1);
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        lines.push(
          apply(r * step, g * step, b * step)
            .map((v) => v.toFixed(6))
            .join(" "),
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Grades RGBA pixels in place. `amount` from 0 to 1 mixes with the original. */
export function gradePixels(data: Uint8ClampedArray, grade: Grade, amount = 1) {
  const apply = grader(grade);
  const k = unit(amount);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const out = apply(r / 255, g / 255, b / 255);
    data[i] = r + (out[0] * 255 - r) * k;
    data[i + 1] = g + (out[1] * 255 - g) * k;
    data[i + 2] = b + (out[2] * 255 - b) * k;
  }
}

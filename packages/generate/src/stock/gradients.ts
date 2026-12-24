/** 200 gradients as recipes: 25 families of colour, each in 8 forms. */
import type { Gradient } from "@rune/document";
import { oklchToHex } from "@rune/presets";

const FAMILIES = [
  "Coral",
  "Ember",
  "Tangerine",
  "Amber",
  "Honey",
  "Citron",
  "Lime",
  "Leaf",
  "Meadow",
  "Jade",
  "Teal",
  "Lagoon",
  "Cyan",
  "Sky",
  "Azure",
  "Cobalt",
  "Indigo",
  "Iris",
  "Violet",
  "Orchid",
  "Magenta",
  "Fuchsia",
  "Rose",
  "Raspberry",
  "Scarlet",
];

/** Name, shape, and the colours as [lightness, chroma, hue turn, position]. */
const FORMS: [string, "linear" | "radial", number, [number, number, number, number][]][] = [
  [
    "dawn",
    "linear",
    135,
    [
      [0.86, 0.09, 45, 0],
      [0.7, 0.17, 0, 100],
    ],
  ],
  [
    "dusk",
    "linear",
    180,
    [
      [0.68, 0.16, 0, 0],
      [0.42, 0.15, -55, 60],
      [0.22, 0.08, -80, 100],
    ],
  ],
  [
    "mist",
    "linear",
    160,
    [
      [0.97, 0.02, 0, 0],
      [0.87, 0.06, 40, 100],
    ],
  ],
  [
    "deep",
    "linear",
    135,
    [
      [0.34, 0.12, 0, 0],
      [0.16, 0.05, 30, 100],
    ],
  ],
  [
    "glow",
    "radial",
    0,
    [
      [0.92, 0.1, 30, 0],
      [0.66, 0.18, 0, 55],
      [0.3, 0.12, -30, 100],
    ],
  ],
  [
    "neon",
    "linear",
    90,
    [
      [0.72, 0.24, -50, 0],
      [0.75, 0.22, 0, 50],
      [0.85, 0.2, 70, 100],
    ],
  ],
  [
    "tonal",
    "linear",
    45,
    [
      [0.78, 0.13, 0, 0],
      [0.54, 0.15, 0, 100],
    ],
  ],
  [
    "split",
    "linear",
    115,
    [
      [0.74, 0.15, 0, 0],
      [0.82, 0.12, 0, 49],
      [0.6, 0.15, 180, 51],
      [0.45, 0.13, 180, 100],
    ],
  ],
];

export interface StockGradient {
  id: string;
  name: string;
  gradient: Gradient;
}

export const GRADIENTS: readonly StockGradient[] = FAMILIES.flatMap((family, i) =>
  FORMS.map(([form, type, angle, stops]) => ({
    id: `${family}-${form}`.toLowerCase(),
    name: `${family} ${form}`,
    gradient: {
      type,
      ...(type === "linear" && { angle }),
      stops: stops.map(([l, c, turn, at]) => ({
        color: oklchToHex({ l, c, h: (25 + i * (360 / FAMILIES.length) + turn + 360) % 360 }),
        at,
      })),
    },
  })),
);

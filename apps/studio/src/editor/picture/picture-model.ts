/** Non-destructive picture settings: they are style values, the stored file never changes. */
import type { StyleProps } from "@rune/document";

export type Filter = NonNullable<StyleProps["filter"]>;
export type FilterKey = keyof Filter;

export const SLIDERS: {
  key: FilterKey;
  label: string;
  min: number;
  max: number;
  /** The value that changes nothing. */
  neutral: number;
  /** Shown value = stored value × scale. */
  scale: number;
  unit: string;
}[] = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, neutral: 1, scale: 100, unit: "%" },
  { key: "contrast", label: "Contrast", min: 0, max: 200, neutral: 1, scale: 100, unit: "%" },
  { key: "saturate", label: "Saturation", min: 0, max: 200, neutral: 1, scale: 100, unit: "%" },
  {
    key: "grayscale",
    label: "Black and white",
    min: 0,
    max: 100,
    neutral: 0,
    scale: 100,
    unit: "%",
  },
  { key: "hueRotate", label: "Hue shift", min: -180, max: 180, neutral: 0, scale: 1, unit: "°" },
  { key: "blur", label: "Blur", min: 0, max: 40, neutral: 0, scale: 1, unit: "px" },
];

export const LOOKS: { id: string; label: string; filter: Filter }[] = [
  { id: "original", label: "Original", filter: {} },
  { id: "vivid", label: "Vivid", filter: { saturate: 1.35, contrast: 1.1 } },
  { id: "soft", label: "Soft", filter: { contrast: 0.9, brightness: 1.08, saturate: 0.9 } },
  { id: "mono", label: "Mono", filter: { grayscale: 1, contrast: 1.1 } },
  { id: "warm", label: "Warm", filter: { hueRotate: -10, saturate: 1.15, brightness: 1.03 } },
  { id: "cool", label: "Cool", filter: { hueRotate: 12, saturate: 0.95 } },
];

/** The filter with one value changed; neutral values are left out. Undefined when nothing is left. */
export function withFilter(
  filter: Filter | undefined,
  key: FilterKey,
  value: number,
): Filter | undefined {
  const next: Filter = { ...filter, [key]: value };
  if (value === SLIDERS.find((s) => s.key === key)?.neutral) delete next[key];
  return Object.keys(next).length > 0 ? next : undefined;
}

export const sameFilter = (a: Filter | undefined, b: Filter): boolean =>
  SLIDERS.every((s) => (a?.[s.key] ?? s.neutral) === (b[s.key] ?? s.neutral));

export const filterCss = (filter: Filter): string =>
  [
    filter.brightness !== undefined && `brightness(${filter.brightness})`,
    filter.contrast !== undefined && `contrast(${filter.contrast})`,
    filter.saturate !== undefined && `saturate(${filter.saturate})`,
    filter.grayscale !== undefined && `grayscale(${filter.grayscale})`,
    filter.hueRotate !== undefined && `hue-rotate(${filter.hueRotate}deg)`,
  ]
    .filter(Boolean)
    .join(" ") || "none";

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
export const focalPoint = (x: number, y: number) => ({ x: clamp(x), y: clamp(y) });

/** Non-destructive picture settings: they are style values, the stored file never changes. */
import type { NodeProps, StyleProps } from "@rune/document";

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

export type Crop = NonNullable<NodeProps<"image">["crop"]>;
export type Flip = NonNullable<NodeProps<"image">["flip"]>;
export type Turn = NodeProps<"image">["turn"];

export const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 };
/** Smallest share of the source a crop may keep. */
const MIN = 0.05;

const within = (n: number, min: number, max: number) =>
  Math.round(Math.min(max, Math.max(min, n)) * 1e4) / 1e4;

/** Moves the crop, or the corner or edge of it, by fractions of the source; stays inside it. */
export function dragCrop(crop: Crop, handle: string, dx: number, dy: number): Crop {
  if (handle === "move") {
    return {
      ...crop,
      x: within(crop.x + dx, 0, 1 - crop.width),
      y: within(crop.y + dy, 0, 1 - crop.height),
    };
  }
  let { x, y, width, height } = crop;
  if (handle.includes("w")) {
    const next = within(x + dx, 0, x + width - MIN);
    width = within(width + x - next, MIN, 1);
    x = next;
  }
  if (handle.includes("e")) width = within(width + dx, MIN, 1 - x);
  if (handle.includes("n")) {
    const next = within(y + dy, 0, y + height - MIN);
    height = within(height + y - next, MIN, 1);
    y = next;
  }
  if (handle.includes("s")) height = within(height + dy, MIN, 1 - y);
  return { x, y, width, height };
}

/** One value typed as a percentage; the other side of that axis gives way. */
export function setCrop(crop: Crop, key: keyof Crop, percent: number): Crop {
  const value = percent / 100;
  if (key === "x") {
    const x = within(value, 0, 1 - MIN);
    return { ...crop, x, width: within(crop.width, MIN, 1 - x) };
  }
  if (key === "y") {
    const y = within(value, 0, 1 - MIN);
    return { ...crop, y, height: within(crop.height, MIN, 1 - y) };
  }
  if (key === "width") {
    const width = within(value, MIN, 1);
    return { ...crop, width, x: within(crop.x, 0, 1 - width) };
  }
  const height = within(value, MIN, 1);
  return { ...crop, height, y: within(crop.y, 0, 1 - height) };
}

export const isWhole = (crop: Crop): boolean =>
  crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;

/** Flips as seen on screen: a picture on its side swaps the stored axes. */
export function flipOnScreen(
  flip: Flip | undefined,
  turn: Turn,
  axis: "horizontal" | "vertical",
): Flip | undefined {
  const sideways = turn === 90 || turn === 270;
  const stored = sideways ? (axis === "horizontal" ? "vertical" : "horizontal") : axis;
  const next: Flip = { ...flip, [stored]: !flip?.[stored] };
  if (!next.horizontal) delete next.horizontal;
  if (!next.vertical) delete next.vertical;
  return Object.keys(next).length > 0 ? next : undefined;
}

export const turnClockwise = (turn: Turn): Turn =>
  turn === 90 ? 180 : turn === 180 ? 270 : turn === 270 ? undefined : 90;

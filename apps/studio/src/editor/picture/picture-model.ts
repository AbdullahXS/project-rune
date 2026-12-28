/** Picture settings: style values, and corrections of which the untouched file is always kept. */
import type { NodeProps, PictureAdjust, StyleProps } from "@rune/document";

export type Filter = NonNullable<StyleProps["filter"]>;
/** The filter values that are plain numbers. */
export type FilterKey = Exclude<keyof Filter, "dropShadow">;

export interface FilterSlider {
  key: FilterKey;
  label: string;
  min: number;
  max: number;
  /** The value that changes nothing. */
  neutral: number;
  /** Shown value = (stored value − neutral) × scale. */
  scale: number;
  unit: string;
  track?: string;
}
const RAINBOW =
  "linear-gradient(90deg, #00c8c8, #0040ff, #b000ff, #ff0060, #ff7000, #a0e000, #00c8c8)";
export const SLIDERS: FilterSlider[] = [
  { key: "brightness", label: "Brightness", min: -100, max: 100, neutral: 1, scale: 100, unit: "" },
  { key: "contrast", label: "Contrast", min: -100, max: 100, neutral: 1, scale: 100, unit: "" },
  {
    key: "saturate",
    label: "Saturation",
    min: -100,
    max: 100,
    neutral: 1,
    scale: 100,
    unit: "",
    track: "linear-gradient(90deg, #8a8a8a, #b06a6a, #ff2a2a)",
  },
  {
    key: "grayscale",
    label: "Black and white",
    min: 0,
    max: 100,
    neutral: 0,
    scale: 100,
    unit: "",
  },
  {
    key: "hueRotate",
    label: "Hue",
    min: -180,
    max: 180,
    neutral: 0,
    scale: 1,
    unit: "°",
    track: RAINBOW,
  },
  { key: "blur", label: "Blur", min: 0, max: 40, neutral: 0, scale: 1, unit: "px" },
];
export const sliderOf = (key: FilterKey) => SLIDERS.find((s) => s.key === key) as FilterSlider;

export type AdjustKey = Exclude<keyof PictureAdjust, "duotone" | "cutout" | "mask">;
/** Corrections made on the pixels. */
export const PIXEL_SLIDERS: { key: AdjustKey; label: string; min: number; track?: string }[] = [
  { key: "exposure", label: "Exposure", min: -100 },
  { key: "highlights", label: "Highlights", min: -100 },
  { key: "shadows", label: "Shadows", min: -100 },
  {
    key: "temperature",
    label: "Temperature",
    min: -100,
    track: "linear-gradient(90deg, #3f8cff, #d9d9d9, #ffa726)",
  },
  {
    key: "tint",
    label: "Tint",
    min: -100,
    track: "linear-gradient(90deg, #35b35a, #d9d9d9, #d95bd0)",
  },
  {
    key: "vibrance",
    label: "Vibrance",
    min: -100,
    track: "linear-gradient(90deg, #8a8a8a, #7f9fb0, #1aa7e8)",
  },
  { key: "sharpness", label: "Sharpness", min: 0 },
  { key: "grain", label: "Grain", min: 0 },
  { key: "vignette", label: "Vignette", min: -100 },
];
export const pixelSlider = (key: AdjustKey) =>
  PIXEL_SLIDERS.find((s) => s.key === key) as (typeof PIXEL_SLIDERS)[number];

/** Only what changes something is kept. */
export function tidyAdjust(adjust: PictureAdjust): PictureAdjust {
  const { duotone, cutout, mask, ...numbers } = adjust;
  return {
    ...Object.fromEntries(Object.entries(numbers).filter(([, v]) => v)),
    ...(duotone && duotone.amount > 0 && { duotone }),
    ...(cutout && { cutout }),
    ...(mask && { mask }),
  };
}

export interface Look {
  id: string;
  label: string;
  filter: Filter;
  adjust?: PictureAdjust;
}
export const LOOKS: Look[] = [
  { id: "original", label: "Original", filter: {} },
  { id: "vivid", label: "Vivid", filter: { saturate: 1.35, contrast: 1.1 } },
  { id: "soft", label: "Soft", filter: { contrast: 0.9, brightness: 1.08, saturate: 0.9 } },
  { id: "mono", label: "Mono", filter: { grayscale: 1, contrast: 1.1 } },
  { id: "warm", label: "Warm", filter: {}, adjust: { temperature: 45, vibrance: 15 } },
  { id: "cool", label: "Cool", filter: {}, adjust: { temperature: -45, tint: -6 } },
  {
    id: "film",
    label: "Film",
    filter: { contrast: 0.92 },
    adjust: { shadows: 45, highlights: -30, temperature: 14, grain: 30, vignette: 20 },
  },
  {
    id: "golden",
    label: "Golden",
    filter: { brightness: 1.04 },
    adjust: { temperature: 60, tint: 12, shadows: 25, highlights: -25, vignette: 25 },
  },
  {
    id: "noir",
    label: "Noir",
    filter: { grayscale: 1, contrast: 1.35 },
    adjust: { shadows: -35, vignette: 55, grain: 22 },
  },
  {
    id: "crisp",
    label: "Crisp",
    filter: { contrast: 1.08 },
    adjust: { sharpness: 55, vibrance: 25, shadows: 20 },
  },
];

const brightness = (hex: string) => {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
};
/** Two-colour looks made from the project's own colours. */
export function brandLooks(colours: Record<string, { value: string; role?: string }>): Look[] {
  const all = Object.values(colours);
  const accent = (all.find((c) => c.role === "accent") ?? all[0])?.value.slice(0, 7);
  const sorted = all.map((c) => c.value.slice(0, 7)).sort((a, b) => brightness(a) - brightness(b));
  const [dark, light] = [sorted[0], sorted.at(-1)];
  if (!accent || !dark || !light || dark === light) return [];
  return [
    {
      id: "brand",
      label: "Brand",
      filter: {},
      adjust: { duotone: { dark: accent, light, amount: 100 } },
    },
    {
      id: "night",
      label: "Night",
      filter: {},
      adjust: { duotone: { dark, light: accent, amount: 100 } },
    },
  ];
}

export interface Treatment {
  filter: Filter | undefined;
  adjust: PictureAdjust;
}
/** What belongs to a look; blur, shadow and the removed background are the person's own. */
const LOOK_FILTERS = ["brightness", "contrast", "saturate", "grayscale", "hueRotate"] as const;

export function applyLook(now: Treatment, look: Look, strength: number): Treatment {
  const filter: Filter = {};
  if (now.filter?.blur) filter.blur = now.filter.blur;
  if (now.filter?.dropShadow) filter.dropShadow = now.filter.dropShadow;
  for (const key of LOOK_FILTERS) {
    const goal = look.filter[key];
    if (goal === undefined) continue;
    const { neutral } = sliderOf(key);
    filter[key] = Math.round((neutral + (goal - neutral) * strength) * 1000) / 1000;
  }
  const { duotone, cutout: _, mask: __, ...numbers } = look.adjust ?? {};
  const adjust: PictureAdjust = {
    ...Object.fromEntries(
      Object.entries(numbers).map(([k, v]) => [k, Math.round(v * strength * 10) / 10]),
    ),
    ...(duotone && {
      duotone: { ...duotone, amount: Math.round(duotone.amount * strength * 10) / 10 },
    }),
    ...(now.adjust.cutout && { cutout: now.adjust.cutout }),
    ...(now.adjust.mask && { mask: now.adjust.mask }),
  };
  return {
    filter: Object.keys(filter).length > 0 ? filter : undefined,
    adjust: tidyAdjust(adjust),
  };
}

/** How strongly a look is applied, read back from the values; null when it is another look. */
export function lookStrength(now: Treatment, look: Look): number | null {
  const lead = LOOK_FILTERS.find((key) => look.filter[key] !== undefined);
  const { duotone, cutout: _, mask: __, ...numbers } = look.adjust ?? {};
  const [first] = Object.keys(numbers) as AdjustKey[];
  let strength = 1;
  if (duotone) strength = (now.adjust.duotone?.amount ?? 0) / duotone.amount;
  else if (first) strength = (now.adjust[first] ?? 0) / (numbers[first] as number);
  else if (lead) {
    const { neutral } = sliderOf(lead);
    strength =
      ((now.filter?.[lead] ?? neutral) - neutral) / ((look.filter[lead] as number) - neutral);
  }
  if (strength <= 0 || strength > 1.001) return null;
  const goal = applyLook(now, look, strength);
  const close = (a = 0, b = 0) => Math.abs(a - b) < 0.6;
  const same =
    LOOK_FILTERS.every((key) => {
      const { neutral } = sliderOf(key);
      return Math.abs((now.filter?.[key] ?? neutral) - (goal.filter?.[key] ?? neutral)) < 0.006;
    }) &&
    PIXEL_SLIDERS.every(({ key }) => close(now.adjust[key], goal.adjust[key])) &&
    now.adjust.duotone?.dark === goal.adjust.duotone?.dark &&
    now.adjust.duotone?.light === goal.adjust.duotone?.light &&
    close(now.adjust.duotone?.amount, goal.adjust.duotone?.amount);
  return same ? strength : null;
}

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
    filter.blur !== undefined && `blur(${filter.blur}px)`,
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

/**
 * The same drag with the shape of the frame held. `ratio` is width by height in shares of the
 * source, so a square of a wide picture is less than 1.
 */
export function dragRatio(crop: Crop, handle: string, dx: number, dy: number, ratio: number): Crop {
  if (handle === "move") return dragCrop(crop, handle, dx, dy);
  const free = dragCrop(crop, handle, dx, dy);
  const upright = handle === "n" || handle === "s";
  const west = handle.includes("w");
  const north = handle.includes("n");
  const middleX = handle === "n" || handle === "s";
  const middleY = handle === "w" || handle === "e";
  // The point that stays where it is, and the room it leaves on each axis.
  const ax = middleX ? crop.x + crop.width / 2 : west ? crop.x + crop.width : crop.x;
  const ay = middleY ? crop.y + crop.height / 2 : north ? crop.y + crop.height : crop.y;
  const roomX = middleX ? 2 * Math.min(ax, 1 - ax) : west ? ax : 1 - ax;
  const roomY = middleY ? 2 * Math.min(ay, 1 - ay) : north ? ay : 1 - ay;
  const wanted = upright ? free.height * ratio : free.width;
  const width = Math.max(MIN, MIN * ratio, Math.min(wanted, roomX, roomY * ratio));
  return placed(
    ax,
    ay,
    width,
    width / ratio,
    middleX ? 0.5 : west ? 1 : 0,
    middleY ? 0.5 : north ? 1 : 0,
  );
}
const placed = (ax: number, ay: number, w: number, h: number, sx: number, sy: number): Crop => {
  const width = within(w, MIN, 1);
  const height = within(h, MIN, 1);
  return {
    x: within(ax - width * sx, 0, 1 - width),
    y: within(ay - height * sy, 0, 1 - height),
    width,
    height,
  };
};
/** The largest frame of that shape around the middle of the present one. */
export function cropTo(crop: Crop, ratio: number): Crop {
  const width = Math.min(1, ratio);
  return placed(crop.x + crop.width / 2, crop.y + crop.height / 2, width, width / ratio, 0.5, 0.5);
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

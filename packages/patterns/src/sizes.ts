/** Artboard and device sizes, in CSS pixels. Physical sizes are converted at 96 px per inch. */
export interface Size {
  width: number;
  height: number;
}

export interface SizePreset extends Size {
  id: string;
  label: string;
}

export const MIN_SIDE = 16;
export const MAX_SIDE = 10_000;

export type DeviceFamily = "phone" | "tablet" | "computer" | "watch";
export interface Device extends SizePreset {
  family: DeviceFamily;
}

export const DEVICES: readonly Device[] = [
  { id: "iphone", label: "iPhone", width: 393, height: 852, family: "phone" },
  { id: "android", label: "Android phone", width: 412, height: 915, family: "phone" },
  { id: "compact", label: "Compact phone", width: 375, height: 812, family: "phone" },
  { id: "tablet", label: "Tablet", width: 834, height: 1194, family: "tablet" },
  { id: "tablet-wide", label: "Tablet, landscape", width: 1194, height: 834, family: "tablet" },
  { id: "laptop", label: "Laptop", width: 1440, height: 900, family: "computer" },
  { id: "desktop", label: "Desktop", width: 1920, height: 1080, family: "computer" },
  { id: "watch", label: "Watch", width: 198, height: 242, family: "watch" },
];

export type SizeGroupId = "social" | "presentation" | "print" | "ads";

export interface SizeGroup {
  id: SizeGroupId;
  label: string;
  note?: string;
  presets: readonly SizePreset[];
}

const size = (id: string, label: string, width: number, height: number): SizePreset => ({
  id,
  label,
  width,
  height,
});

export const SIZE_GROUPS: readonly SizeGroup[] = [
  {
    id: "social",
    label: "Social media",
    presets: [
      size("social", "Instagram post", 1080, 1080),
      size("ig-portrait", "Instagram portrait", 1080, 1350),
      size("story", "Story", 1080, 1920),
      size("facebook", "Facebook post", 1200, 630),
      size("linkedin", "LinkedIn post", 1200, 627),
      size("x-post", "X post", 1600, 900),
      size("youtube", "YouTube thumbnail", 1280, 720),
      size("pinterest", "Pinterest pin", 1000, 1500),
    ],
  },
  {
    id: "presentation",
    label: "Presentation",
    presets: [size("slide", "Slide 16:9", 1920, 1080), size("slide-43", "Slide 4:3", 1024, 768)],
  },
  {
    id: "print",
    label: "Print",
    note: "Print sizes are in pixels at 96 per inch. Export at 3x for about 300 dpi.",
    presets: [
      size("a3", "A3", 1123, 1587),
      size("a4", "A4", 794, 1123),
      size("a5", "A5 flyer", 559, 794),
      size("letter", "US Letter", 816, 1056),
      size("card", "Business card", 336, 192),
      size("poster", "Poster 18 × 24 in", 1728, 2304),
    ],
  },
  {
    id: "ads",
    label: "Ads",
    presets: [
      size("ad-mrec", "Medium rectangle", 300, 250),
      size("ad-half", "Half page", 300, 600),
      size("ad-leaderboard", "Leaderboard", 728, 90),
      size("ad-billboard", "Billboard", 970, 250),
      size("ad-skyscraper", "Wide skyscraper", 160, 600),
      size("ad-mobile", "Large mobile banner", 320, 100),
      size("ad-social", "Social ad", 1200, 628),
    ],
  },
];

export const SIZE_PRESETS: readonly SizePreset[] = SIZE_GROUPS.flatMap((g) => g.presets);
export const getSize = (id: string): SizePreset | undefined =>
  SIZE_PRESETS.find((p) => p.id === id);
export const getDevice = (id: string): Device | undefined => DEVICES.find((d) => d.id === id);

export const UNITS = ["px", "mm", "cm", "in"] as const;
export type Unit = (typeof UNITS)[number];
const PX_PER: Record<Unit, number> = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };

/** A typed length in pixels, or NaN when it is not a usable side. */
export function toPx(value: number, unit: Unit): number {
  if (!Number.isFinite(value) || value <= 0) return Number.NaN;
  const px = Math.round(value * PX_PER[unit]);
  return px >= MIN_SIDE && px <= MAX_SIDE ? px : Number.NaN;
}

export type Orientation = "portrait" | "landscape";
export const orientationOf = (s: Size): Orientation =>
  s.width > s.height ? "landscape" : "portrait";

/** The same sheet, turned to the wanted orientation. */
export function orient<T extends Size>(s: T, orientation: Orientation): T {
  if (s.width === s.height || orientationOf(s) === orientation) return s;
  return { ...s, width: s.height, height: s.width };
}

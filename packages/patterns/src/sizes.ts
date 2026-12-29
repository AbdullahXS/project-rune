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

export type SizeGroupId =
  | "social"
  | "presentation"
  | "print"
  | "ads"
  | "email"
  | "logo"
  | "photo"
  | "illustration"
  | "video"
  | "pattern"
  | "packaging";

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
      size("store-phone", "App store, phone", 1290, 2796),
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
  {
    id: "email",
    label: "Email",
    presets: [
      size("email", "Email, 600 wide", 600, 1400),
      size("email-wide", "Email, 700 wide", 700, 1500),
      size("email-phone", "Email on a phone", 375, 1240),
      size("email-header", "Email header", 600, 200),
    ],
  },
  {
    id: "logo",
    label: "Logo and brand",
    presets: [
      size("logo", "Logo", 1200, 900),
      size("logo-square", "Square logo", 1000, 1000),
      size("brand-sheet", "Brand sheet", 1920, 1200),
      size("app-icon", "App icon", 1024, 1024),
      size("avatar", "Profile picture", 400, 400),
    ],
  },
  {
    id: "photo",
    label: "Photo",
    presets: [
      size("photo-32", "Photo 3:2", 2400, 1600),
      size("photo-43", "Photo 4:3", 2400, 1800),
      size("photo-45", "Photo 4:5", 1600, 2000),
      size("photo-square", "Photo 1:1", 2000, 2000),
      size("photo-pano", "Panorama 3:1", 3000, 1000),
    ],
  },
  {
    id: "illustration",
    label: "Illustration",
    presets: [
      size("canvas", "Canvas 4:3", 1600, 1200),
      size("canvas-tall", "Canvas 3:4", 1200, 1600),
      size("canvas-square", "Square canvas", 1600, 1600),
      size("wallpaper", "Wallpaper", 2560, 1440),
    ],
  },
  {
    id: "video",
    label: "Video and motion",
    presets: [
      size("hd", "Full HD 16:9", 1920, 1080),
      size("reel", "Vertical 9:16", 1080, 1920),
      size("video-square", "Square 1:1", 1080, 1080),
      size("video-portrait", "Portrait 4:5", 1080, 1350),
      size("uhd", "4K 16:9", 3840, 2160),
      size("cinema", "Cinema 2.39:1", 2048, 858),
    ],
  },
  {
    id: "pattern",
    label: "Pattern and texture",
    presets: [
      size("tile", "Tile", 1024, 1024),
      size("tile-small", "Small tile", 512, 512),
      size("tile-large", "Large tile", 2048, 2048),
      size("backdrop", "Backdrop 16:9", 1920, 1080),
    ],
  },
  {
    id: "packaging",
    label: "Packaging",
    note: "Print sizes are in pixels at 96 per inch. Export at 3x for about 300 dpi.",
    presets: [
      size("label-jar", "Jar label 210 × 70 mm", 794, 265),
      size("label-bottle", "Bottle label 90 × 120 mm", 340, 454),
      size("label-can", "Can wrap 211 × 92 mm", 797, 348),
      size("label-round", "Lid label 70 mm", 265, 265),
      size("box-front", "Box front 100 × 150 mm", 378, 567),
      size("box-tall", "Tall box 60 × 160 mm", 227, 605),
      size("sticker", "Sticker 100 × 50 mm", 378, 189),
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

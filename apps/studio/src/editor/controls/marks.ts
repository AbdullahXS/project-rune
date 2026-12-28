/** The icon and the hue of each inspector section, the same in its title and in the strip above. */
import {
  Blend,
  Crop,
  Image,
  LayoutGrid,
  ListOrdered,
  type LucideIcon,
  MousePointerClick,
  Move,
  PaintBucket,
  Palette,
  Play,
  Repeat,
  Scissors,
  Shapes,
  Sparkles,
  Spline,
  Square,
  SunMedium,
  Table2,
  TextCursorInput,
  Type,
  WrapText,
} from "lucide-react";

export type Hue = "arrange" | "text" | "paint" | "draw" | "media" | "motion" | "parts";

export const MARKS: Record<string, { icon: LucideIcon; hue: Hue }> = {
  arrange: { icon: Move, hue: "arrange" },
  layout: { icon: LayoutGrid, hue: "arrange" },
  typography: { icon: Type, hue: "text" },
  fill: { icon: PaintBucket, hue: "paint" },
  stroke: { icon: Square, hue: "paint" },
  effects: { icon: Blend, hue: "paint" },
  shape: { icon: Shapes, hue: "draw" },
  "shape-colour": { icon: PaintBucket, hue: "draw" },
  "shape-line": { icon: Spline, hue: "draw" },
  "shape-repeat": { icon: Repeat, hue: "draw" },
  picture: { icon: Image, hue: "media" },
  "picture-looks": { icon: Image, hue: "media" },
  "picture-feel": { icon: SunMedium, hue: "media" },
  states: { icon: MousePointerClick, hue: "motion" },
  motion: { icon: Play, hue: "motion" },
  "picture-shape": { icon: Crop, hue: "media" },
  "picture-cutout": { icon: Scissors, hue: "media" },
  "picture-light": { icon: SunMedium, hue: "media" },
  "picture-colour": { icon: Palette, hue: "media" },
  "picture-detail": { icon: Sparkles, hue: "media" },
  story: { icon: WrapText, hue: "text" },
  contents: { icon: ListOrdered, hue: "text" },
  table: { icon: Table2, hue: "parts" },
  content: { icon: TextCursorInput, hue: "parts" },
};

/** "picture-shape-exact" looks like "picture-shape", and any other part like its whole. */
export function markOf(id: string): { icon: LucideIcon; hue: Hue } | undefined {
  return MARKS[id] ?? (id.includes("-") ? markOf(id.slice(0, id.lastIndexOf("-"))) : undefined);
}

/** Sections the strip offers; parts of one stay out, so it fits. */
export const inStrip = (id: string) => id in MARKS && !id.includes("-");

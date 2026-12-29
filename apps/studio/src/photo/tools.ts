/** The tools of the photo editor: names, keys and what each one remembers. */
import {
  BRUSHES,
  type Brush,
  BrushSchema,
  type Combine,
  type GradientShape,
  type GradientStop,
} from "@rune/raster/settings";
import {
  Bandage,
  Blend,
  Brush as BrushIcon,
  CircleDashed,
  Crop,
  Droplet,
  Eraser,
  Eye,
  Hand,
  Lasso,
  LassoSelect,
  type LucideIcon,
  Magnet,
  Moon,
  Move,
  PaintBucket,
  Pipette,
  Scaling,
  Sparkles,
  SquareDashed,
  Stamp,
  Sun,
  SwatchBook,
  Type,
  WandSparkles,
  ZoomIn,
} from "lucide-react";

export type ToolId =
  | "move"
  | "transform"
  | "text"
  | "crop"
  | "rectangle"
  | "ellipse"
  | "lasso"
  | "polygon"
  | "magnetic"
  | "wand"
  | "range"
  | "brush"
  | "eraser"
  | "clone"
  | "heal"
  | "spot"
  | "redeye"
  | "dodge"
  | "burn"
  | "smudge"
  | "gradient"
  | "bucket"
  | "picker"
  | "hand"
  | "zoom";

export interface ToolInfo {
  id: ToolId;
  label: string;
  icon: LucideIcon;
  /** The same key again goes on to the next tool that has it. */
  key: string;
  hue: "arrange" | "draw" | "paint" | "media" | "parts";
}
export const TOOLS: readonly (readonly ToolInfo[])[] = [
  [
    { id: "move", label: "Move", icon: Move, key: "v", hue: "arrange" },
    { id: "transform", label: "Transform", icon: Scaling, key: "t", hue: "arrange" },
    { id: "crop", label: "Crop", icon: Crop, key: "c", hue: "arrange" },
    { id: "text", label: "Text", icon: Type, key: "y", hue: "draw" },
  ],
  [
    { id: "rectangle", label: "Rectangle", icon: SquareDashed, key: "m", hue: "parts" },
    { id: "ellipse", label: "Ellipse", icon: CircleDashed, key: "m", hue: "parts" },
    { id: "lasso", label: "Lasso", icon: Lasso, key: "l", hue: "parts" },
    { id: "polygon", label: "Polygon lasso", icon: LassoSelect, key: "l", hue: "parts" },
    { id: "magnetic", label: "Magnetic lasso", icon: Magnet, key: "l", hue: "parts" },
    { id: "wand", label: "Magic wand", icon: WandSparkles, key: "w", hue: "parts" },
    { id: "range", label: "Colour range", icon: SwatchBook, key: "w", hue: "parts" },
  ],
  [
    { id: "brush", label: "Brush", icon: BrushIcon, key: "b", hue: "paint" },
    { id: "eraser", label: "Eraser", icon: Eraser, key: "e", hue: "paint" },
    { id: "gradient", label: "Gradient", icon: Blend, key: "g", hue: "paint" },
    { id: "bucket", label: "Bucket", icon: PaintBucket, key: "g", hue: "paint" },
    { id: "picker", label: "Pick colour", icon: Pipette, key: "i", hue: "paint" },
  ],
  [
    { id: "clone", label: "Clone stamp", icon: Stamp, key: "s", hue: "media" },
    { id: "heal", label: "Healing brush", icon: Bandage, key: "j", hue: "media" },
    { id: "spot", label: "Spot heal", icon: Sparkles, key: "j", hue: "media" },
    { id: "redeye", label: "Red eye", icon: Eye, key: "j", hue: "media" },
    { id: "dodge", label: "Dodge", icon: Sun, key: "o", hue: "media" },
    { id: "burn", label: "Burn", icon: Moon, key: "o", hue: "media" },
    { id: "smudge", label: "Smudge", icon: Droplet, key: "r", hue: "media" },
  ],
  [
    { id: "hand", label: "Pan", icon: Hand, key: "h", hue: "arrange" },
    { id: "zoom", label: "Zoom", icon: ZoomIn, key: "z", hue: "arrange" },
  ],
];
export const ALL_TOOLS = TOOLS.flat();
export const toolInfo = (id: ToolId) => ALL_TOOLS.find((t) => t.id === id) as ToolInfo;
export const toolForKey = (key: string, now: ToolId): ToolId | null => {
  const same = ALL_TOOLS.filter((t) => t.key === key);
  const at = same.findIndex((t) => t.id === now);
  return same[(at + 1) % same.length]?.id ?? null;
};

export const BRUSH_TOOLS = [
  "brush",
  "eraser",
  "clone",
  "heal",
  "spot",
  "dodge",
  "burn",
  "smudge",
] as const;
export type BrushTool = (typeof BRUSH_TOOLS)[number];
export const isBrushTool = (t: ToolId): t is BrushTool =>
  (BRUSH_TOOLS as readonly string[]).includes(t);
export const SELECT_TOOLS: readonly ToolId[] = [
  "rectangle",
  "ellipse",
  "lasso",
  "polygon",
  "magnetic",
  "wand",
  "range",
];

const [soft, hard] = BRUSHES as [Brush, Brush];
export const START_BRUSHES: Record<BrushTool, Brush> = {
  brush: soft,
  eraser: { ...hard, size: 40 },
  clone: { ...soft, size: 60, hardness: 0.5 },
  heal: { ...hard, size: 40, hardness: 0.7 },
  spot: { ...hard, size: 30, hardness: 0.8 },
  dodge: { ...soft, size: 100 },
  burn: { ...soft, size: 100 },
  smudge: { ...hard, size: 40, hardness: 0.5, spacing: 0.05 },
};

export interface Options {
  how: Combine;
  feather: number;
  tolerance: number;
  contiguous: boolean;
  /** Look at every layer, not only the one in hand. */
  all: boolean;
  exposure: number;
  range: "shadows" | "midtones" | "highlights";
  strength: number;
  /** The place cloned from follows from stroke to stroke. */
  aligned: boolean;
  lockAlpha: boolean;
  shape: GradientShape;
  gradient: "two" | "clear" | "own";
  stops: GradientStop[];
  opacity: number;
  redSize: number;
  darken: number;
  /** Width by height; null: any. */
  ratio: number | null;
  drop: boolean;
}
export const START_OPTIONS: Options = {
  how: "replace",
  feather: 0,
  tolerance: 32,
  contiguous: true,
  all: false,
  exposure: 0.3,
  range: "midtones",
  strength: 0.5,
  aligned: true,
  lockAlpha: false,
  shape: "linear",
  gradient: "two",
  stops: [
    { at: 0, color: "#000000", alpha: 1 },
    { at: 1, color: "#ffffff", alpha: 1 },
  ],
  opacity: 1,
  redSize: 40,
  darken: 0.6,
  ratio: null,
  drop: false,
};

// ── brushes the person saved ─────────────────────────────────────────────────
const KEY = "rune.photo.brushes";
export function savedBrushes(): Brush[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.slice(0, 100).flatMap((b) => {
      const r = BrushSchema.safeParse(b);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}
export function saveBrushes(list: readonly Brush[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

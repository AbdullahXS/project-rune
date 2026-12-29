/** The nine kinds of asset, as people sort them, and what every list says about one. */
import { type Asset, assetFiles } from "@rune/document";
import {
  AudioLines,
  Box,
  FileText,
  Film,
  Grid2x2,
  Image,
  type LucideIcon,
  PenTool,
  Sun,
  SwatchBook,
  Type,
} from "lucide-react";

export type AssetKind = Asset["kind"];
/** `document` belongs to no project: a contract, a brief, a licence. Only My assets holds them. */
export type Shelf =
  | "picture"
  | "drawing"
  | "film"
  | "sound"
  | "model"
  | "texture"
  | "light"
  | "look"
  | "font"
  | "document";

export const SHELF_NAMES: Record<Shelf, string> = {
  picture: "Pictures",
  drawing: "Drawings",
  film: "Films",
  sound: "Sounds",
  model: "3D models",
  texture: "Textures",
  light: "Light",
  look: "Colour looks",
  font: "Fonts",
  document: "Documents",
};
export const SHELVES = Object.keys(SHELF_NAMES) as Shelf[];

export const SHELF_ICONS: Record<Shelf, LucideIcon> = {
  picture: Image,
  drawing: PenTool,
  film: Film,
  sound: AudioLines,
  model: Box,
  texture: Grid2x2,
  light: Sun,
  look: SwatchBook,
  font: Type,
  document: FileText,
};

const BY_KIND: Record<AssetKind, Shelf> = {
  image: "picture",
  vector: "drawing",
  video: "film",
  audio: "sound",
  model: "model",
  mesh: "model",
  environment: "light",
  look: "look",
  font: "font",
};
export const shelfOf = (kind: AssetKind): Shelf => BY_KIND[kind];

/** One of them, in a sentence. */
export const KIND_NAMES: Record<AssetKind, string> = {
  image: "picture",
  vector: "drawing",
  font: "font",
  video: "film",
  audio: "sound",
  model: "3D model",
  mesh: "3D model",
  environment: "light",
  look: "colour look",
};

/** A day as `2027-01-31`, written as people do where they are. */
export const dayText = (day: string): string => {
  const date = new Date(`${day}T00:00`);
  return Number.isNaN(date.getTime()) ? day : date.toLocaleDateString();
};

/** One of them, as a word of its own. */
export const kindName = (kind: AssetKind): string =>
  KIND_NAMES[kind].charAt(0).toUpperCase() + KIND_NAMES[kind].slice(1);

/** Everything it takes on this device: a photo with layers is more than what it shows. */
export const bytesOf = (asset: Asset): number =>
  [...new Map(assetFiles(asset).map((f) => [f.sha256, f.bytes])).values()].reduce(
    (sum, n) => sum + n,
    0,
  );

export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = -1;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 9.95 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}

/** 1:05, or 1:02:05 from an hour on. */
export function lengthText(seconds: number): string {
  const whole = Math.max(seconds > 0 ? 1 : 0, Math.round(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** What it measures: pixels, seconds, faces. */
export function measureText(asset: Asset): string {
  switch (asset.kind) {
    case "image":
      return `${asset.storage.width} × ${asset.storage.height}`;
    case "vector":
      return `${Math.round(asset.viewBox[2])} × ${Math.round(asset.viewBox[3])}`;
    case "video":
      return `${asset.storage.width} × ${asset.storage.height}, ${lengthText(asset.storage.duration)}`;
    case "audio":
      return lengthText(asset.storage.duration);
    case "model":
      return `${asset.stats.triangles.toLocaleString()} triangles`;
    case "mesh":
      return `${asset.stats.faces.toLocaleString()} faces`;
    default:
      return "";
  }
}

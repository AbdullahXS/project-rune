import type { OutputSpace, Paper, Settings } from "@rune/raw";

export type SaveFormat = "jpeg" | "png" | "webp" | "tiff";

/** What a RAW file says about itself. */
export interface RawFacts {
  camera: string;
  /** "24 mm · f/2.8 · 1/250 s · ISO 400", as far as known. */
  shot: string;
  width: number;
  height: number;
  /** The light as the camera measured it. */
  kelvin: number;
  tint: number;
  noise: number;
  colourNoise: number;
  /** Whether the file has data to correct them. */
  distortion: boolean;
  shading: boolean;
  notes: string[];
}

/** How the picture would look printed. */
export interface Proof {
  paper: Paper;
  /** Shows the paper's own white and its weaker black. */
  asPaper: boolean;
  /** Marks colours that cannot be printed. */
  mark: boolean;
}

export type ToRaw =
  | { id: number; kind: "open"; file: Blob }
  /** The whole picture, small. */
  | {
      id: number;
      kind: "preview";
      settings: Settings;
      side: number;
      space: OutputSpace;
      proof: Proof | null;
    }
  /** A part at full size. */
  | {
      id: number;
      kind: "part";
      settings: Settings;
      space: OutputSpace;
      proof: Proof | null;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | { id: number; kind: "auto" }
  /** The light for which this place is grey, 0 to 1 both ways. */
  | { id: number; kind: "grey"; u: number; v: number }
  | {
      id: number;
      kind: "save";
      settings: Settings;
      space: OutputSpace;
      format: SaveFormat;
      quality: number;
      /** Longest side, or half of the full size (quick). */
      size: number | "half" | "full";
    }
  | { kind: "stop"; id: number };

export interface RawPixels {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
}
export interface SavedFile {
  blob: Blob;
  width: number;
  height: number;
}
export type FromRaw =
  { id: number; done: unknown } | { id: number; progress: number } | { id: number; error: string };
